'use server';
import 'server-only';
import type { Route } from 'next';
import { updateTag } from 'next/cache';
import { defineAction } from '@/lib/actions/define';
import { CacheTags } from '@/lib/cache/tags';
import { serverEnv } from '@/lib/env/server';
import { asJson } from '@/lib/supabase/json';
import { createClient } from '@/lib/supabase/server';
import { z } from '@/lib/zod';
import type { OtherEditor } from '@/features/content/schema';
import { signPreviewToken } from './preview-token';
import { AutosaveAppearanceInput, CreatePreviewInput, PublishAppearanceInput } from './schema';
import { APPEARANCE_ENTITY_ID, readLiveSettings } from './working-copy';

/**
 * Appearance actions (spec §4.3, ADR-019). Edits autosave into the person's own working copy; only
 * "Publish changes" touches the website, in one database call with one version check.
 */

export interface AppearanceAutosaveResult {
  savedAt: string | null;
  /** The live settings version; `stale` means someone published since this copy was started. */
  version: number;
  stale: boolean;
  editors: OtherEditor[];
}

async function otherEditors(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase.rpc('content_editors', {
    p_entity_type: 'appearance',
    p_entity_id: APPEARANCE_ENTITY_ID,
  });
  if (error) throw error;
  return data.map((e) => ({ name: e.full_name, updatedAt: e.updated_at }));
}

/** Autosave (every few seconds while editing). Never changes the website. */
export const autosaveAppearance = defineAction({
  input: AutosaveAppearanceInput,
  permission: 'appearance.manage',
  handler: async (input, { access }): Promise<AppearanceAutosaveResult> => {
    const supabase = await createClient();
    const now = new Date().toISOString();
    // `force` (Preview, Publish) skips the 5-second throttle so the preview shows what was just done.
    const save = input.force
      ? supabase
          .from('content_drafts')
          .upsert(
            {
              entity_type: 'appearance',
              entity_id: APPEARANCE_ENTITY_ID,
              updated_by: access.userId,
              data: asJson(input.data),
              base_version: input.baseVersion,
              updated_at: now,
            },
            { onConflict: 'entity_type,entity_id,updated_by' },
          )
          .then(({ error }) => ({ data: now, error }))
      : supabase.rpc('save_working_copy', {
          p_entity_type: 'appearance',
          p_entity_id: APPEARANCE_ENTITY_ID,
          p_base_version: input.baseVersion,
          p_data: asJson(input.data),
        });
    const [saved, live, editors] = await Promise.all([
      save,
      readLiveSettings(supabase),
      otherEditors(supabase),
    ]);
    if (saved.error) throw saved.error;
    const version = live?.version ?? input.baseVersion;
    return {
      // The generated type says string; the function returns null when the save was throttled.
      savedAt: saved.data,
      version,
      stale: version !== input.baseVersion,
      editors,
    };
  },
});

/** "Publish changes": every changed section goes live together, or none does (CONFLICT). */
export const publishAppearance = defineAction({
  input: PublishAppearanceInput,
  permission: 'appearance.manage',
  handler: async ({ version, sections }) => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('publish_appearance', {
      p_sections: asJson(sections),
      p_version: version,
    });
    if (error) throw error;
    updateTag(CacheTags.siteSettings);
    if (sections.seo) updateTag(CacheTags.sitemap);
    return { version: data };
  },
});

/** "Discard changes": throws away the person's working copy. The website is unchanged. */
export const discardAppearance = defineAction({
  input: z.object({}).strict(),
  permission: 'appearance.manage',
  handler: async (_input, { access }) => {
    const supabase = await createClient();
    const { error } = await supabase
      .from('content_drafts')
      .delete()
      .eq('entity_type', 'appearance')
      .eq('entity_id', APPEARANCE_ENTITY_ID)
      .eq('updated_by', access.userId);
    if (error) throw error;
    return {};
  },
});

/**
 * A ten-minute link that shows the real homepage in a candidate template (spec §4.3, §6.4). It
 * carries small overrides itself, or asks the preview to merge the viewer's working copy
 * (`draft`), so nothing is ever written. The link works only for the user who asked for it.
 */
export const createPreviewToken = defineAction({
  input: CreatePreviewInput,
  permission: 'appearance.manage',
  handler: ({ template, overrides, draft }, { access }) => {
    const token = signPreviewToken(
      {
        userId: access.userId,
        template,
        ...(overrides ? { overrides } : {}),
        ...(draft ? { draft: true } : {}),
      },
      serverEnv().PREVIEW_TOKEN_SECRET,
    );
    return Promise.resolve({
      url: `/preview/template/${template}?t=${encodeURIComponent(token)}` as Route,
    });
  },
});
