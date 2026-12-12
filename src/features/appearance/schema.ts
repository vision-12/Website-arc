import { z } from '@/lib/zod';
import {
  FooterConfig,
  HomeSection,
  NavItem,
  SiteSettings,
  SocialLink,
  Theme,
} from '@/features/cms/settings/schema';
import {
  SECTION_MAX,
  SECTION_SETTINGS,
  type HomeSectionType,
} from '@/features/templates/shared/section-settings';
import { contrastIssues } from './contrast';

/** The four template keys (spec §6.1). */
export const TemplateKey = Theme.shape.template;

/** The settings sections the Appearance screen edits and publishes together (ADR-019). */
export const APPEARANCE_SECTIONS = [
  'identity',
  'theme',
  'navigation',
  'homepage',
  'footer',
  'social',
  'seo',
] as const;
export type AppearanceSection = (typeof APPEARANCE_SECTIONS)[number];

/** The Appearance screen changes only the pictures in `identity`; names live on the Settings screen. */
export const AppearanceIdentity = SiteSettings.shape.identity.pick({
  logoMediaId: true,
  faviconMediaId: true,
});
export const Seo = SiteSettings.shape.seo;

/** A homepage section whose settings pass its type's schema (spec §6.3). */
export const StrictHomeSection = HomeSection.superRefine((section, ctx) => {
  const result = SECTION_SETTINGS[section.type].safeParse(section.settings);
  if (!result.success) {
    for (const issue of result.error.issues) {
      ctx.addIssue({ code: 'custom', path: ['settings', ...issue.path], message: issue.message });
    }
  }
});

export const StrictHomepage = z
  .array(StrictHomeSection)
  .max(20)
  .superRefine((sections, ctx) => {
    const ids = new Set<string>();
    const counts: Partial<Record<HomeSectionType, number>> = {};
    sections.forEach((s, i) => {
      if (ids.has(s.id))
        ctx.addIssue({ code: 'custom', path: [i, 'id'], message: 'Duplicate section.' });
      ids.add(s.id);
      counts[s.type] = (counts[s.type] ?? 0) + 1;
      if ((counts[s.type] ?? 0) > SECTION_MAX[s.type]) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'type'],
          message: 'The homepage already has the most sections of this kind.',
        });
      }
    });
  });

/** A theme whose colours are readable (P5-E): anything below WCAG AA is refused, with a suggestion. */
export const ReadableTheme = Theme.superRefine((theme, ctx) => {
  for (const issue of contrastIssues(theme)) {
    ctx.addIssue({ code: 'custom', path: [issue.field], message: issue.message });
  }
});

/** What "Publish changes" sends: any non-empty subset of the appearance sections, fully checked. */
export const PublishableAppearance = z
  .object({
    identity: AppearanceIdentity,
    theme: ReadableTheme,
    navigation: z.array(NavItem).max(10),
    homepage: StrictHomepage,
    footer: FooterConfig,
    social: z.array(SocialLink).max(8),
    seo: Seo,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'There are no changes to publish.');
export type PublishableAppearance = z.infer<typeof PublishableAppearance>;

/**
 * A working copy is saved while someone is still editing, so it is only shape-checked: a half-built
 * hero slide or an unreadable colour may sit in it until the person fixes it before publishing.
 */
export const AppearanceDraft = z
  .object({
    identity: z.json().optional(),
    theme: z.json().optional(),
    navigation: z.json().optional(),
    homepage: z.json().optional(),
    footer: z.json().optional(),
    social: z.json().optional(),
    seo: z.json().optional(),
  })
  .strict();
export type AppearanceDraft = z.infer<typeof AppearanceDraft>;

export const AutosaveAppearanceInput = z.object({
  baseVersion: z.number().int().positive(),
  data: AppearanceDraft,
  force: z.boolean().optional(),
});

export const PublishAppearanceInput = z.object({
  version: z.number().int().positive(),
  sections: PublishableAppearance,
});

/**
 * Unsaved changes a preview may show (spec §6.4), carried in the signed link: theme values and a
 * homepage. `draft` instead asks the preview to merge the viewer's own working copy (ADR-019).
 */
export const PreviewOverrides = z
  .object({
    theme: Theme.omit({ template: true }).partial().optional(),
    homepage: z.array(HomeSection).max(20).optional(),
  })
  .strict();
export type PreviewOverrides = z.infer<typeof PreviewOverrides>;

export const CreatePreviewInput = z.object({
  template: TemplateKey,
  overrides: PreviewOverrides.optional(),
  draft: z.boolean().optional(),
});
