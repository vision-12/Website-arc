import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getMediaByIds } from '@/features/media/queries';
import { listPages } from '@/features/pages/queries';
import { templateRegistry } from '@/features/templates/registry';
import type { TemplateCard } from './components/brand-tabs';
import { fromSettings, type AppearanceValues } from './components/values';
import {
  APPEARANCE_ENTITY_ID,
  mergeCopy,
  readAppearanceCopy,
  readLiveSettings,
} from './working-copy';

const MEDIA_KEY = /"(?:mediaId|[a-zA-Z]+MediaId)":"([0-9a-f-]{36})"/g;

/** Every media id in a JSON value (logo, photos, images inside text), for the thumbnails. */
function mediaIdsIn(value: unknown): string[] {
  return [...JSON.stringify(value).matchAll(MEDIA_KEY)].flatMap((m) => (m[1] ? [m[1]] : []));
}

/** Everything the Appearance screen needs, read fresh (spec §5.4, ADR-019). */
export async function loadAppearanceEditor(userId: string) {
  const supabase = await createClient();
  const [live, copy, editorsResult, pages] = await Promise.all([
    readLiveSettings(supabase),
    readAppearanceCopy(supabase, userId),
    supabase.rpc('content_editors', {
      p_entity_type: 'appearance',
      p_entity_id: APPEARANCE_ENTITY_ID,
    }),
    listPages(),
  ]);
  if (!live) return null;

  const liveValues = fromSettings(live.settings);
  const copyValues = copy ? fromSettings(mergeCopy(live.settings, copy.data)) : null;
  const stale = copy !== null && copy.baseVersion !== live.version;
  const initial: AppearanceValues = copyValues && !stale ? copyValues : liveValues;
  const media = await getMediaByIds([...mediaIdsIn(liveValues), ...mediaIdsIn(copyValues)]);

  const templates: TemplateCard[] = Object.values(templateRegistry).map((t) => ({
    key: t.key,
    label: t.label,
    description: t.description,
  }));

  return {
    version: live.version,
    live: liveValues,
    initial,
    staleCopy: stale && copyValues ? { savedAt: copy.updatedAt, values: copyValues } : null,
    hasCopy: copy !== null,
    editors: (editorsResult.data ?? []).map((e) => ({
      name: e.full_name,
      updatedAt: e.updated_at,
    })),
    media,
    pages: pages
      .filter((p) => p.status !== 'archived')
      .map((p) => ({ id: p.id, title: p.title, path: p.path })),
    templates,
  };
}
