'use client';
import Image, { type StaticImageData } from 'next/image';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NEAR_BLACK } from '@/lib/colour/contrast';
import { FONT_KEYS, FONT_LABELS, fontVar, type FontKey } from '@/lib/fonts/keys';
import { cn } from '@/lib/utils';
import contemporaryCommunity from '@/features/templates/contemporary-community/preview.png';
import heritagePrestige from '@/features/templates/heritage-prestige/preview.png';
import institutionalClassic from '@/features/templates/institutional-classic/preview.png';
import modernAcademic from '@/features/templates/modern-academic/preview.png';
import { contrastIssues } from '../contrast';
import { FieldError, ImageField, SelectField, useEditorEnv } from './fields';
import type { AppearanceValues } from './values';

type Theme = AppearanceValues['theme'];
type TemplateKey = Theme['template'];

const PICTURES: Record<TemplateKey, StaticImageData> = {
  'institutional-classic': institutionalClassic,
  'modern-academic': modernAcademic,
  'heritage-prestige': heritagePrestige,
  'contemporary-community': contemporaryCommunity,
};

export interface TemplateCard {
  key: TemplateKey;
  label: string;
  description: string;
}

/** Template tab: four looks. Switching keeps every page, photo and setting (PRD §8.3). */
export function TemplateTab({
  templates,
  value,
  onChange,
}: {
  templates: TemplateCard[];
  value: TemplateKey;
  onChange: (key: TemplateKey) => void;
}) {
  const { editable } = useEditorEnv();
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-sm text-muted-foreground">
        The template changes how the website looks: layout, headings and decoration. Your pages,
        photos, colours and settings all stay the same, and you can switch back at any time.
      </p>
      <fieldset>
        <legend className="sr-only">Website template</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {templates.map((t) => {
            const selected = t.key === value;
            return (
              <label
                key={t.key}
                className={cn(
                  'relative flex cursor-pointer flex-col overflow-hidden rounded-xl border-2 bg-card focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-ring',
                  selected ? 'border-primary' : 'border-border hover:border-muted-foreground',
                  !editable && 'cursor-not-allowed opacity-70',
                )}
              >
                <input
                  type="radio"
                  name="template"
                  value={t.key}
                  checked={selected}
                  disabled={!editable}
                  onChange={() => onChange(t.key)}
                  className="sr-only"
                />
                <Image
                  src={PICTURES[t.key]}
                  alt=""
                  className="aspect-[16/10] w-full border-b object-cover object-top"
                  sizes="(min-width: 640px) 360px, 100vw"
                />
                <span className="space-y-1 p-4">
                  <span className="flex items-center gap-2 font-semibold">
                    {t.label}
                    {selected ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
                        <Check className="size-3" aria-hidden="true" />
                        Selected
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-sm text-muted-foreground">{t.description}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function ColourField({
  label,
  hint,
  value,
  onChange,
  optional = false,
  field,
  issue,
}: {
  label: string;
  hint: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  optional?: boolean;
  field: string;
  issue: { message: string; suggestion: string | null } | undefined;
}) {
  const { editable } = useEditorEnv();
  const id = `colour-${field}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          aria-label={`${label}: colour picker`}
          value={value && HEX.test(value) ? value : NEAR_BLACK}
          disabled={!editable}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-14 cursor-pointer rounded-md border bg-background p-1 disabled:cursor-not-allowed"
        />
        <Input
          id={id}
          value={value ?? ''}
          disabled={!editable}
          placeholder={optional ? 'None' : '#rrggbb'}
          className="w-32 font-mono"
          aria-describedby={`${id}-hint${issue ? ` ${id}-issue` : ''}`}
          aria-invalid={issue ? true : undefined}
          onChange={(e) => onChange(e.target.value === '' && optional ? undefined : e.target.value)}
        />
        {optional && value ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!editable}
            onClick={() => onChange(undefined)}
          >
            No accent colour
          </Button>
        ) : null}
      </div>
      {issue ? (
        <div
          id={`${id}-issue`}
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-destructive"
        >
          <span>{issue.message}</span>
          {issue.suggestion ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!editable}
              onClick={() => onChange(issue.suggestion ?? undefined)}
            >
              <span
                aria-hidden="true"
                className="size-4 rounded-sm border"
                style={{ backgroundColor: issue.suggestion }}
              />
              Use this shade
            </Button>
          ) : null}
        </div>
      ) : null}
      <FieldError path={`theme.${field}`} />
    </div>
  );
}

const fontOptions = FONT_KEYS.map((k) => ({ value: k, label: FONT_LABELS[k] }));

/** Brand tab: logo, icon, colours (refused when hard to read, P5-E), fonts, corners, spacing. */
export function BrandTab({
  identity,
  theme,
  onIdentity,
  onTheme,
}: {
  identity: AppearanceValues['identity'];
  theme: Theme;
  onIdentity: (v: AppearanceValues['identity']) => void;
  onTheme: (v: Theme) => void;
}) {
  const valid =
    HEX.test(theme.primary) &&
    HEX.test(theme.secondary) &&
    (!theme.accent || HEX.test(theme.accent));
  const issues = valid ? contrastIssues(theme) : [];
  const issueFor = (f: 'primary' | 'secondary' | 'accent') => issues.find((i) => i.field === f);
  const set = <K extends keyof Theme>(key: K, v: Theme[K]) => onTheme({ ...theme, [key]: v });

  return (
    <div className="space-y-8">
      <section className="grid gap-6 sm:grid-cols-2" aria-labelledby="brand-logos">
        <h2 id="brand-logos" className="sr-only">
          Logo and icon
        </h2>
        <ImageField
          label="Logo"
          logo
          hint="Shown in the header. A PNG or SVG with a see-through background works best."
          value={identity.logoMediaId}
          onChange={(id) => onIdentity({ ...identity, logoMediaId: id })}
          path="identity.logoMediaId"
        />
        <ImageField
          label="Browser icon"
          logo
          hint="The small square picture in the browser tab. Use a simple version of the crest."
          value={identity.faviconMediaId}
          onChange={(id) => onIdentity({ ...identity, faviconMediaId: id })}
          path="identity.faviconMediaId"
        />
      </section>

      <section className="space-y-5" aria-labelledby="brand-colours">
        <h2 id="brand-colours" className="text-base font-semibold">
          Colours
        </h2>
        <ColourField
          label="Main colour"
          field="primary"
          hint="Used for links, headings and buttons. It must be easy to read on white."
          value={theme.primary}
          onChange={(v) => set('primary', v ?? theme.primary)}
          issue={issueFor('primary')}
        />
        <ColourField
          label="Second colour"
          field="secondary"
          hint="Used for the header, footer and coloured bands."
          value={theme.secondary}
          onChange={(v) => set('secondary', v ?? theme.secondary)}
          issue={issueFor('secondary')}
        />
        <ColourField
          label="Accent colour (optional)"
          field="accent"
          optional
          hint="A small touch of colour for lines and icons."
          value={theme.accent}
          onChange={(v) => onTheme(v ? { ...theme, accent: v } : omitAccent(theme))}
          issue={issueFor('accent')}
        />
      </section>

      <section className="grid gap-5 sm:grid-cols-2" aria-labelledby="brand-type">
        <h2 id="brand-type" className="text-base font-semibold sm:col-span-2">
          Text and shapes
        </h2>
        <FontField
          label="Headings font"
          value={theme.fontHeading}
          onChange={(v) => set('fontHeading', v)}
        />
        <FontField label="Text font" value={theme.fontBody} onChange={(v) => set('fontBody', v)} />
        <SelectField
          label="Corners"
          value={theme.radius}
          onChange={(v) => set('radius', v)}
          options={[
            { value: 'none', label: 'Square' },
            { value: 'sm', label: 'Slightly rounded' },
            { value: 'md', label: 'Rounded' },
            { value: 'lg', label: 'Very rounded' },
          ]}
        />
        <SelectField
          label="Spacing"
          value={theme.density}
          onChange={(v) => set('density', v)}
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </section>
    </div>
  );
}

function omitAccent(theme: Theme): Theme {
  const rest = { ...theme };
  delete rest.accent;
  return rest;
}

function FontField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: FontKey;
  onChange: (v: FontKey) => void;
}) {
  return (
    <div className="space-y-2">
      <SelectField label={label} value={value} onChange={onChange} options={fontOptions} />
      <p className="text-lg" style={{ fontFamily: `var(${fontVar(value)})` }}>
        The quick brown fox jumps over the lazy dog
      </p>
    </div>
  );
}
