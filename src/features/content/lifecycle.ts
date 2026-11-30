import 'server-only';
import { updateTag } from 'next/cache';
import { z } from 'zod';
import type { ActionConfig } from '@/lib/actions/define';
import { logActivity } from '@/lib/audit/log';
import { createClient, type TypedClient } from '@/lib/supabase/server';
import type { Json } from '@/types/database';
import {
  Id,
  PublishAt,
  SaveResult,
  Version,
  type ContentStatus,
  type LatestVersion,
} from './types';

/** Registered content tables (private.content_entities). Phases 6–11 add theirs. */
export type ContentTable = 'pages';

/**
 * A publishable module, described once (spec §4.1 "createContentActions(module, table, schema)").
 * `fields` uses database column names, so form data, working copies and patches share one shape.
 */
export interface ContentModule<F extends z.ZodObject> {
  table: ContentTable;
  /** Permission module and content_drafts.entity_type. */
  module: string;
  /** "page", for audit summaries. */
  noun: string;
  fields: F;
  /** Validated form data → database patch (normalise rich text, derive columns). Throws on bad data. */
  toPatch: (data: Partial<z.infer<F>>) => Record<string, unknown>;
  /** Cache tags to refresh when items at these public paths change. */
  tags: (paths: readonly (string | null)[]) => string[];
}

interface RowSummary {
  id: string;
  title: string;
  status: ContentStatus;
  version: number;
  deleted_at: string | null;
}

function config<S extends z.ZodType, T>(c: ActionConfig<S, T>): ActionConfig<S, T> {
  return c;
}

async function current(
  supabase: TypedClient,
  table: ContentTable,
  id: string,
): Promise<RowSummary> {
  const { data, error } = await supabase
    .from(table)
    .select('id, title, status, version, deleted_at')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
  return data;
}

async function apply(
  supabase: TypedClient,
  table: ContentTable,
  args: {
    id: string;
    version: number;
    op: 'save' | 'publish' | 'unpublish' | 'archive' | 'submit' | 'send_back' | 'trash' | 'restore';
    patch?: Record<string, unknown> | null;
    publishAt?: string | undefined;
  },
): Promise<SaveResult> {
  const { data, error } = await supabase.rpc('save_content', {
    p_table: table,
    p_id: args.id,
    p_version: args.version,
    p_op: args.op,
    ...(args.patch ? { p_patch: args.patch as Json } : {}),
    ...(args.publishAt ? { p_publish_at: args.publishAt } : {}),
  });
  if (error) throw error;
  return SaveResult.parse(data);
}

/** Expire public caches when something visitors can see changed (read-your-writes, spec §4.0). */
function refresh<F extends z.ZodObject>(
  mod: ContentModule<F>,
  before: { status: ContentStatus; deleted_at: string | null },
  after: SaveResult,
): void {
  const wasLive = before.status === 'published' && !before.deleted_at;
  const isLive = after.status === 'published' && !after.deletedAt;
  if (!wasLive && !isLive) return;
  for (const tag of mod.tags([after.path, after.oldPath])) updateTag(tag);
}

/** Field names whose values changed: the audit diff shows what, never long text (spec §4.0). */
export function changedFields(
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
): string[] {
  return Object.keys(patch).filter(
    (key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(patch[key] ?? null),
  );
}

const SHORT_FIELDS = new Set([
  'title',
  'slug',
  'layout',
  'show_in_nav',
  'cover_media_id',
  'excerpt',
]);

function auditDiff(
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
  keys: string[],
) {
  const pick = (source: Record<string, unknown>) =>
    Object.fromEntries(
      keys.map((k) => [k, SHORT_FIELDS.has(k) ? (source[k] ?? null) : '(changed)']),
    );
  return { before: pick(before), after: pick(patch) };
}

async function names(supabase: TypedClient, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((v): v is string => !!v))];
  if (unique.length === 0) return new Map<string, string>();
  const { data } = await supabase.rpc('profile_names', { p_ids: unique });
  return new Map((data ?? []).map((row) => [row.id, row.full_name]));
}

/**
 * The generic lifecycle actions for a module (spec §4.1). Each entry is a defineAction config, so a
 * module's actions.ts exports `defineAction(pageActions.save)` and the pipeline (Zod → permission →
 * write as the user → audit → updateTag → Result) stays in one place.
 */
export function contentActions<F extends z.ZodObject>(mod: ContentModule<F>) {
  const m = mod.module;
  const publishers = [`${m}.publish`, `${m}.approve`] as const;
  const Data = mod.fields;
  const PartialData = mod.fields.partial();
  const label = (row: { title: string }) => `${mod.noun} “${row.title}”`;
  const titleOf = (patch: Record<string, unknown> | null, fallback: string) =>
    typeof patch?.title === 'string' ? patch.title : fallback;

  return {
    /** Working copy only: no audit, no revalidation (spec §4.1); throttled in the database. */
    autosave: config({
      input: z.object({ id: Id, baseVersion: Version, data: PartialData }),
      permission: `${m}.edit`,
      handler: async ({ id, baseVersion, data }) => {
        const supabase = await createClient();
        const { data: result, error } = await supabase.rpc('autosave_content', {
          p_table: mod.table,
          p_id: id,
          p_base_version: baseVersion,
          p_data: data as Json,
        });
        if (error) throw error;
        const parsed = z
          .object({ written: z.boolean(), otherEditor: z.uuid().nullable() })
          .parse(result);
        const who = parsed.otherEditor
          ? (await names(supabase, [parsed.otherEditor])).get(parsed.otherEditor)
          : null;
        return {
          written: parsed.written,
          otherEditor: who ?? null,
          savedAt: new Date().toISOString(),
        };
      },
    }),

    discardChanges: config({
      input: z.object({ id: Id }),
      permission: `${m}.edit`,
      handler: async ({ id }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        const { error } = await supabase
          .from('content_drafts')
          .delete()
          .eq('entity_type', m)
          .eq('entity_id', id);
        if (error) throw error;
        await logActivity(supabase, {
          action: `${m}.discard_changes`,
          entityType: mod.table,
          entityId: id,
          summary: `Discarded unpublished changes to ${label(row)}`,
        });
        return { discarded: true };
      },
    }),

    save: config({
      input: z.object({ id: Id, version: Version, data: Data }),
      permission: `${m}.edit`,
      handler: async (input) => {
        const { id, version } = input;
        // The generic F hides `data` from TypeScript here; the schema above has validated it.
        const data = (input as unknown as { data: Partial<z.infer<F>> }).data;
        const supabase = await createClient();
        const patch = mod.toPatch(data);
        const { data: before, error } = await supabase
          .from(mod.table)
          .select('*')
          .eq('id', id)
          .maybeSingle();
        if (error) throw error;
        if (!before)
          throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
        const result = await apply(supabase, mod.table, { id, version, op: 'save', patch });
        const keys = changedFields(before, patch);
        await logActivity(supabase, {
          action: `${m}.update`,
          entityType: mod.table,
          entityId: id,
          summary: `Saved ${label({ title: titleOf(patch, before.title) })}`,
          ...(keys.length ? auditDiff(before, patch, keys) : {}),
          metadata: { version: result.version, fields: keys },
        });
        refresh(mod, before, result);
        return result;
      },
    }),

    /** Publish now, schedule, or publish an editor's changes (applying the working copy). */
    publish: config({
      input: z.object({
        id: Id,
        version: Version,
        data: Data.optional(),
        publishAt: PublishAt.optional(),
      }),
      permission: publishers,
      handler: async ({ id, version, data, publishAt }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        const patch = data ? mod.toPatch(data) : null;
        const result = await apply(supabase, mod.table, {
          id,
          version,
          op: 'publish',
          patch,
          publishAt,
        });
        await logActivity(supabase, {
          action: `${m}.publish`,
          entityType: mod.table,
          entityId: id,
          summary:
            result.status === 'scheduled'
              ? `Scheduled ${label({ title: titleOf(patch, row.title) })}`
              : `Published ${label({ title: titleOf(patch, row.title) })}`,
          metadata: { version: result.version, publishAt: result.publishAt, withChanges: !!patch },
        });
        refresh(mod, row, result);
        return result;
      },
    }),

    unpublish: config({
      input: z.object({ id: Id, version: Version }),
      permission: publishers,
      handler: async ({ id, version }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        const result = await apply(supabase, mod.table, { id, version, op: 'unpublish' });
        await logActivity(supabase, {
          action: `${m}.unpublish`,
          entityType: mod.table,
          entityId: id,
          summary: `Hid ${label(row)} from the website`,
        });
        refresh(mod, row, result);
        return result;
      },
    }),

    archive: config({
      input: z.object({ id: Id, version: Version }),
      permission: publishers,
      handler: async ({ id, version }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        const result = await apply(supabase, mod.table, { id, version, op: 'archive' });
        await logActivity(supabase, {
          action: `${m}.archive`,
          entityType: mod.table,
          entityId: id,
          summary: `Archived ${label(row)}`,
        });
        refresh(mod, row, result);
        return result;
      },
    }),

    /**
     * Approval workflow (ADR-004): a draft goes to "Waiting for approval" with the latest text
     * applied; changes to a live item stay in its working copy, stamped for review.
     */
    submit: config({
      input: z.object({ id: Id, version: Version, data: Data.optional() }),
      permission: `${m}.edit`,
      handler: async ({ id, version, data }, { access }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        let result: SaveResult | null = null;
        if (row.status === 'published' || row.status === 'scheduled') {
          if (data) {
            const { error } = await supabase.from('content_drafts').upsert({
              entity_type: m,
              entity_id: id,
              data: data as NonNullable<Json>,
              base_version: row.version,
              updated_by: access.userId,
              updated_at: new Date().toISOString(),
            });
            if (error) throw error;
          }
          const { error } = await supabase.rpc('request_review', {
            p_table: mod.table,
            p_id: id,
            p_submit: true,
          });
          if (error) throw error;
        } else {
          const patch = data ? mod.toPatch(data) : null;
          result = await apply(supabase, mod.table, { id, version, op: 'submit', patch });
        }
        await logActivity(supabase, {
          action: `${m}.submit_review`,
          entityType: mod.table,
          entityId: id,
          summary: `Submitted ${label(row)} for approval`,
        });
        return { result, changesOnly: result === null };
      },
    }),

    sendBack: config({
      input: z.object({ id: Id, version: Version, note: z.string().trim().max(500).optional() }),
      permission: `${m}.approve`,
      handler: async ({ id, version, note }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        let result: SaveResult | null = null;
        if (row.status === 'in_review') {
          result = await apply(supabase, mod.table, { id, version, op: 'send_back' });
        } else {
          const { error } = await supabase.rpc('request_review', {
            p_table: mod.table,
            p_id: id,
            p_submit: false,
          });
          if (error) throw error;
        }
        await logActivity(supabase, {
          action: `${m}.send_back`,
          entityType: mod.table,
          entityId: id,
          summary: `Sent ${label(row)} back to the editor`,
          ...(note ? { metadata: { note } } : {}),
        });
        return { result };
      },
    }),

    trash: config({
      input: z.object({ id: Id, version: Version }),
      permission: `${m}.delete`,
      handler: async ({ id, version }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        const result = await apply(supabase, mod.table, { id, version, op: 'trash' });
        await logActivity(supabase, {
          action: `${m}.trash`,
          entityType: mod.table,
          entityId: id,
          summary: `Moved ${label(row)} to Trash`,
        });
        refresh(mod, row, result);
        return result;
      },
    }),

    restore: config({
      input: z.object({ id: Id, version: Version }),
      permission: `${m}.delete`,
      handler: async ({ id, version }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        const result = await apply(supabase, mod.table, { id, version, op: 'restore' });
        await logActivity(supabase, {
          action: `${m}.restore`,
          entityType: mod.table,
          entityId: id,
          summary: `Restored ${label(row)} from Trash`,
          ...(result.path !== result.oldPath ? { metadata: { newAddress: result.path } } : {}),
        });
        refresh(mod, row, result);
        return { ...result, addressChanged: result.path !== result.oldPath };
      },
    }),

    /** Permanent delete from Trash. The title must be typed to confirm (MP §11). */
    purge: config({
      input: z.object({ id: Id, confirmTitle: z.string().trim().min(1).max(200) }),
      permission: 'trash.purge',
      handler: async ({ id, confirmTitle }) => {
        const supabase = await createClient();
        const row = await current(supabase, mod.table, id);
        if (!row.deleted_at) {
          throw Object.assign(new Error('VALIDATION'), { code: '22023', message: 'VALIDATION' });
        }
        // Throws a field error on confirmTitle when it doesn't match.
        z.object({
          confirmTitle: z.literal(row.title.trim(), {
            error: 'Type the title exactly as shown to confirm.',
          }),
        }).parse({ confirmTitle });
        const { data, error } = await supabase
          .from(mod.table)
          .delete()
          .eq('id', id)
          .not('deleted_at', 'is', null)
          .select('id');
        if (error) throw error;
        if (!data.length) throw Object.assign(new Error('FORBIDDEN'), { code: '42501' });
        await logActivity(supabase, {
          action: `${m}.purge`,
          entityType: mod.table,
          entityId: id,
          summary: `Permanently deleted ${label(row)}`,
        });
        return { purged: true };
      },
    }),

    /** The item as saved now, for the conflict dialog (ADR-005 §3). */
    latest: config({
      input: z.object({ id: Id }),
      permission: `${m}.view`,
      handler: async ({ id }): Promise<LatestVersion<z.infer<F>>> => {
        const supabase = await createClient();
        const columns = [
          ...Object.keys(Data.shape),
          'version',
          'status',
          'updated_at',
          'updated_by',
        ];
        const { data, error } = await supabase
          .from(mod.table)
          .select(columns.join(', '))
          .eq('id', id)
          .maybeSingle();
        if (error) throw error;
        if (!data)
          throw Object.assign(new Error('NOT_FOUND'), { code: 'P0002', message: 'NOT_FOUND' });
        const row = data as unknown as Record<string, unknown> & {
          version: number;
          status: ContentStatus;
          updated_at: string;
          updated_by: string | null;
        };
        const who = (await names(supabase, [row.updated_by])).get(row.updated_by ?? '') ?? null;
        const values = Object.fromEntries(Object.keys(Data.shape).map((k) => [k, row[k]]));
        return {
          version: row.version,
          status: row.status,
          data: values as z.infer<F>,
          updatedAt: row.updated_at,
          updatedByName: who,
        };
      },
    }),
  };
}
