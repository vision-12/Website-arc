import { describe, expect, it } from 'vitest';
import { contrastRatio, WHITE } from '@/lib/colour/contrast';
import { SiteSettings } from '@/features/cms/settings/schema';
import { FALLBACK_SETTINGS } from '@/features/cms/settings/fallback';
import { contrastIssues } from '../contrast';
import { PublishableAppearance, StrictHomepage, type AppearanceDraft } from '../schema';
import { mergeCopy } from '../working-copy';

const doc = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
};
const settings = SiteSettings.parse(FALLBACK_SETTINGS);
/** Settings objects as plain JSON, the way a working copy stores them. */
const json = (v: unknown): AppearanceDraft['theme'] =>
  JSON.parse(JSON.stringify(v)) as AppearanceDraft['theme'];

describe('contrastIssues (P5-E)', () => {
  it('accepts readable colours', () => {
    expect(contrastIssues({ primary: '#1f3a5f', secondary: '#7a1f2b', accent: '#b07a1f' })).toEqual(
      [],
    );
  });

  it('refuses a pale primary and suggests a same-hue shade that passes', () => {
    const [issue] = contrastIssues({ primary: '#7cc4ff', secondary: '#1f3a5f' });
    expect(issue?.field).toBe('primary');
    expect(issue?.message).toMatch(/hard to read on a white background/);
    expect(issue?.suggestion).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(issue?.suggestion ?? '', WHITE)).toBeGreaterThanOrEqual(4.5);
  });

  it('refuses a mid-tone secondary that neither white nor black text reads on', () => {
    expect(
      contrastIssues({ primary: '#1f3a5f', secondary: '#7d7d7d' }).map((i) => i.field),
    ).toEqual(['secondary']);
  });

  it('holds the accent to the 3:1 non-text rule', () => {
    expect(
      contrastIssues({ primary: '#1f3a5f', secondary: '#1f3a5f', accent: '#f5f5a0' })[0]?.field,
    ).toBe('accent');
  });
});

describe('PublishableAppearance', () => {
  it('needs at least one section', () => {
    expect(PublishableAppearance.safeParse({}).success).toBe(false);
  });

  it('refuses an unreadable theme with the message on the colour field', () => {
    const r = PublishableAppearance.safeParse({ theme: { ...settings.theme, primary: '#ffee88' } });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['theme', 'primary']);
  });
});

describe('StrictHomepage', () => {
  const intro = (id: string) => ({
    id,
    type: 'introduction' as const,
    visible: true,
    settings: { heading: 'Welcome', body: doc },
  });

  it('checks each section against its own settings schema', () => {
    const hero = { id: 'h', type: 'hero', visible: true, settings: { slides: [] } };
    expect(StrictHomepage.safeParse([hero]).success).toBe(false);
    expect(StrictHomepage.safeParse([intro('a')]).success).toBe(true);
  });

  it('allows one introduction and no duplicate ids', () => {
    expect(StrictHomepage.safeParse([intro('a'), intro('b')]).success).toBe(false);
    const text = (id: string) => ({
      id,
      type: 'customRichText',
      visible: true,
      settings: { body: doc },
    });
    expect(StrictHomepage.safeParse([text('a'), text('a')]).success).toBe(false);
    expect(StrictHomepage.safeParse([text('a'), text('b')]).success).toBe(true);
  });
});

describe('mergeCopy', () => {
  it('lays the working copy over the saved settings and keeps the school name', () => {
    const merged = mergeCopy(settings, {
      theme: json({ ...settings.theme, template: 'heritage-prestige' }),
      identity: { logoMediaId: '6f1c0a52-3f3b-4d7a-9c55-0b8f0e7f2a11' },
    });
    expect(merged.theme.template).toBe('heritage-prestige');
    expect(merged.identity.logoMediaId).toBe('6f1c0a52-3f3b-4d7a-9c55-0b8f0e7f2a11');
    expect(merged.identity.name).toBe(settings.identity.name);
  });

  it('ignores an unfinished section instead of dropping the others', () => {
    const merged = mergeCopy(settings, {
      theme: { template: 'not-a-template' },
      seo: json({ ...settings.seo, defaultDescription: 'Updated' }),
    });
    expect(merged.theme).toEqual(settings.theme);
    expect(merged.seo.defaultDescription).toBe('Updated');
  });
});
