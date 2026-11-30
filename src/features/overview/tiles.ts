import 'server-only';
import type { Route } from 'next';
import { countMissingAlt } from '@/features/media/queries';
import { can, type Access } from '@/lib/auth/access';
import { createClient, type TypedClient } from '@/lib/supabase/server';

export type TileTone = 'attention' | 'warning' | 'neutral';

export interface Tile {
  key: string;
  title: string;
  value: number | null;
  description: string;
  href: Route | null;
  linkLabel: string | null;
  tone: TileTone;
  items: { label: string; href: Route; meta?: string }[];
}

interface TileDef {
  key: string;
  /** Who may see it (the server decides; the database applies RLS on top). */
  visible: (access: Access) => boolean;
  /** null = nothing to show (P4-H: no fake zeros, no empty tiles). */
  load: (supabase: TypedClient, access: Access) => Promise<Tile | null>;
}

const pageHref = (id: string) => `/admin/pages/${id}` as Route;

/**
 * The overview's tiles (MP §5.10, spec §5.4 /admin/overview), in priority order. Each later
 * module adds its own (applications waiting, new enquiries, next event, email bounces …).
 */
const TILES: TileDef[] = [
  {
    key: 'approval',
    visible: (a) => can(a, 'pages.approve'),
    load: async (supabase) => {
      const [{ data: inReview }, { data: changes }] = await Promise.all([
        supabase
          .from('pages')
          .select('id, title')
          .eq('status', 'in_review')
          .is('deleted_at', null)
          .order('updated_at')
          .limit(5),
        supabase
          .from('content_drafts')
          .select('entity_id, submitted_at')
          .eq('entity_type', 'pages')
          .not('submitted_at', 'is', null)
          .order('submitted_at')
          .limit(5),
      ]);
      const ids = (changes ?? []).map((c) => c.entity_id);
      const { data: changed } = ids.length
        ? await supabase.from('pages').select('id, title').in('id', ids)
        : { data: [] as { id: string; title: string }[] };
      const items = [
        ...(inReview ?? []).map((p) => ({
          label: p.title,
          href: pageHref(p.id),
          meta: 'New page',
        })),
        ...(changed ?? []).map((p) => ({
          label: p.title,
          href: pageHref(p.id),
          meta: 'Changes to a live page',
        })),
      ];
      if (items.length === 0) return null;
      return {
        key: 'approval',
        title: 'Waiting for your approval',
        value: items.length,
        description: 'Editors have asked for these to go on the website.',
        href: null,
        linkLabel: null,
        tone: 'attention',
        items: items.slice(0, 5),
      };
    },
  },
  {
    key: 'scheduled',
    visible: (a) => can(a, 'pages.view'),
    load: async (supabase) => {
      const soon = new Date(Date.now() + 48 * 3600_000).toISOString();
      const { data } = await supabase
        .from('pages')
        .select('id, title, publish_at')
        .eq('status', 'scheduled')
        .is('deleted_at', null)
        .lte('publish_at', soon)
        .order('publish_at')
        .limit(5);
      if (!data?.length) return null;
      return {
        key: 'scheduled',
        title: 'Going live in the next 48 hours',
        value: data.length,
        description: 'Scheduled pages publish themselves at their time.',
        href: '/admin/pages',
        linkLabel: 'See all pages',
        tone: 'neutral',
        items: data.map((p) => ({
          label: p.title,
          href: pageHref(p.id),
          meta: p.publish_at ?? '',
        })),
      };
    },
  },
  {
    key: 'missing-alt',
    visible: (a) => can(a, 'media.view'),
    load: async () => {
      const count = await countMissingAlt();
      if (count === 0) return null;
      return {
        key: 'missing-alt',
        title: 'Photos without a description',
        value: count,
        description:
          'They can’t be placed on a page until they’re described, and screen-reader users can’t see them.',
        href: '/admin/media?missing=1' as Route,
        linkLabel: 'Describe them',
        tone: 'warning',
        items: [],
      };
    },
  },
  {
    key: 'retention',
    visible: (a) => can(a, 'settings.view'),
    load: async (supabase) => {
      const { data } = await supabase
        .from('site_settings_private')
        .select('data')
        .eq('id', 1)
        .maybeSingle();
      const retention = (data?.data as { retention?: Record<string, unknown> } | null)?.retention;
      const set = (key: string) => typeof retention?.[key] === 'number';
      if (set('unsuccessfulApplicationsMonths') && set('enquiriesMonths')) return null;
      return {
        key: 'retention',
        title: 'How long personal data is kept isn’t set',
        value: null,
        description:
          'Until it is, nothing personal is deleted automatically (Data Protection and Privacy Act). Set the periods in Settings.',
        href: '/admin/settings',
        linkLabel: 'Open Settings',
        tone: 'warning',
        items: [],
      };
    },
  },
  {
    key: 'pages',
    visible: (a) => can(a, 'pages.view'),
    load: async (supabase) => {
      const [{ count: live }, { count: drafts }] = await Promise.all([
        supabase
          .from('pages')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'published')
          .is('deleted_at', null),
        supabase
          .from('pages')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'draft')
          .is('deleted_at', null),
      ]);
      return {
        key: 'pages',
        title: 'Pages on the website',
        value: live ?? 0,
        description: drafts
          ? `${drafts} ${drafts === 1 ? 'draft' : 'drafts'} not published yet.`
          : 'No drafts waiting.',
        href: '/admin/pages',
        linkLabel: 'Manage pages',
        tone: 'neutral',
        items: [],
      };
    },
  },
];

export interface ActivityEntry {
  id: number;
  at: string;
  who: string;
  summary: string;
}

export async function loadOverview(
  access: Access,
): Promise<{ tiles: Tile[]; activity: ActivityEntry[] | null }> {
  const supabase = await createClient();
  const results = await Promise.all(
    TILES.filter((tile) => tile.visible(access)).map((tile) =>
      tile.load(supabase, access).catch(() => null),
    ),
  );
  let activity: ActivityEntry[] | null = null;
  if (can(access, 'activity.view')) {
    const { data } = await supabase
      .from('activity_logs')
      .select('id, occurred_at, actor_label, source, summary')
      .order('occurred_at', { ascending: false })
      .limit(8);
    activity = (data ?? []).map((row) => ({
      id: row.id,
      at: row.occurred_at,
      who: row.actor_label ?? (row.source === 'cron' ? 'Scheduled job' : 'System'),
      summary: row.summary ?? '',
    }));
  }
  return { tiles: results.filter((t): t is Tile => t !== null), activity };
}
