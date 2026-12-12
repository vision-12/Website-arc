import type { SiteSettings } from '@/features/cms/settings/schema';
import type { AppearanceDraft } from '../schema';

/** Everything the Appearance screen edits (ADR-019): what a working copy holds, fully shaped. */
export interface AppearanceValues {
  identity: { logoMediaId: string | null; faviconMediaId: string | null };
  theme: SiteSettings['theme'];
  navigation: SiteSettings['navigation'];
  homepage: SiteSettings['homepage'];
  footer: SiteSettings['footer'];
  social: SiteSettings['social'];
  seo: SiteSettings['seo'];
}

export const fromSettings = (s: SiteSettings): AppearanceValues => ({
  identity: { logoMediaId: s.identity.logoMediaId, faviconMediaId: s.identity.faviconMediaId },
  theme: s.theme,
  navigation: s.navigation,
  homepage: s.homepage,
  footer: s.footer,
  social: s.social,
  seo: s.seo,
});

/** A working copy as plain JSON (undefined fields dropped), the way the database stores it. */
export const toDraft = (v: AppearanceValues): AppearanceDraft =>
  JSON.parse(JSON.stringify(v)) as AppearanceDraft;

/** The sections that differ from the live settings: only these are published. */
export function changedSections(
  values: AppearanceValues,
  live: AppearanceValues,
): Partial<AppearanceValues> {
  const out: Partial<Record<keyof AppearanceValues, unknown>> = {};
  for (const key of Object.keys(values) as Array<keyof AppearanceValues>) {
    if (JSON.stringify(values[key]) !== JSON.stringify(live[key])) out[key] = values[key];
  }
  return out as Partial<AppearanceValues>;
}

/** Short ids for new sections and menu items (unique within the settings). */
export const newId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
