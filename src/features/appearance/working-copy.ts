import 'server-only';
import type { TypedClient } from '@/lib/supabase/server';
import { SiteSettings } from '@/features/cms/settings/schema';
import { AppearanceDraft, APPEARANCE_SECTIONS } from './schema';

/** content_drafts identifies the settings row with this fixed id (migration 20261212000100). */
export const APPEARANCE_ENTITY_ID = '00000000-0000-4000-8000-000000000001';

export interface AppearanceCopy {
  data: AppearanceDraft;
  baseVersion: number;
  updatedAt: string;
}

/** The signed-in person's own appearance working copy, or null (RLS returns only your own). */
export async function readAppearanceCopy(
  supabase: TypedClient,
  userId: string,
): Promise<AppearanceCopy | null> {
  const { data, error } = await supabase
    .from('content_drafts')
    .select('data, base_version, updated_at')
    .eq('entity_type', 'appearance')
    .eq('entity_id', APPEARANCE_ENTITY_ID)
    .eq('updated_by', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const parsed = AppearanceDraft.safeParse(data.data);
  if (!parsed.success) return null;
  return { data: parsed.data, baseVersion: data.base_version, updatedAt: data.updated_at };
}

/** The live settings, read fresh (not from the cache) with their version, for the editors. */
export async function readLiveSettings(
  supabase: TypedClient,
): Promise<{ settings: SiteSettings; version: number } | null> {
  const { data, error } = await supabase
    .from('site_settings')
    .select('data, version')
    .eq('id', 1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const parsed = SiteSettings.safeParse(data.data);
  return parsed.success ? { settings: parsed.data, version: data.version } : null;
}

/**
 * Saved settings with a working copy laid over them, section by section. A section in the copy
 * that no longer matches the settings shape is ignored rather than breaking the preview.
 */
export function mergeCopy(settings: SiteSettings, copy: AppearanceDraft | null): SiteSettings {
  if (!copy) return settings;
  const merged: Record<string, unknown> = { ...settings };
  for (const key of APPEARANCE_SECTIONS) {
    const value = copy[key];
    if (value === undefined) continue;
    merged[key] =
      key === 'identity' && typeof value === 'object' && value !== null
        ? Object.assign({}, settings.identity, value)
        : value;
  }
  const parsed = SiteSettings.safeParse(merged);
  if (parsed.success) return parsed.data;
  // Fall back one section at a time so one unfinished section doesn't hide the rest.
  let result = settings;
  for (const key of APPEARANCE_SECTIONS) {
    if (copy[key] === undefined) continue;
    const candidate = SiteSettings.safeParse({ ...result, [key]: merged[key] });
    if (candidate.success) result = candidate.data;
  }
  return result;
}
