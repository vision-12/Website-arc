'use client';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TiptapDoc } from '@/lib/rich-text/schema';
import { RichTextEditor } from '@/features/content/components/rich-text-editor';
import { ICON_KEYS } from '@/features/templates/shared/section-settings';
import {
  ImageField,
  LinkField,
  NumberField,
  SelectField,
  SwitchField,
  TextAreaField,
  TextField,
  useEditorEnv,
  type LinkValue,
} from './fields';
import { SECTION_META } from './section-meta';
import type { AppearanceValues } from './values';

type Section = AppearanceValues['homepage'][number];
type Settings = Record<string, unknown>;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
const arr = (v: unknown): Settings[] => (Array.isArray(v) ? (v as Settings[]) : []);
const doc = (v: unknown): TiptapDoc =>
  (v && typeof v === 'object' ? v : { type: 'doc', content: [] }) as TiptapDoc;

/** A small list inside a section (slides, facts, quotes): add, remove and move items. */
function ListEditor({
  items,
  onChange,
  min = 0,
  max,
  noun,
  make,
  render,
}: {
  items: Settings[];
  onChange: (next: Settings[]) => void;
  min?: number;
  max: number;
  noun: string;
  make: () => Settings;
  render: (item: Settings, update: (patch: Settings) => void, index: number) => ReactNode;
}) {
  const { editable } = useEditorEnv();
  const move = (i: number, d: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    if (x) next.splice(i + d, 0, x);
    onChange(next);
  };
  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {items.map((item, i) => (
          <li key={i} className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {noun[0]?.toUpperCase()}
                {noun.slice(1)} {i + 1}
              </p>
              <span className="flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Move ${noun} ${i + 1} up`}
                  disabled={!editable || i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Move ${noun} ${i + 1} down`}
                  disabled={!editable || i === items.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove ${noun} ${i + 1}`}
                  disabled={!editable || items.length <= min}
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </span>
            </div>
            {render(
              item,
              (patch) => onChange(items.map((x, j) => (j === i ? { ...x, ...patch } : x))),
              i,
            )}
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!editable || items.length >= max}
        onClick={() => onChange([...items, make()])}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add {noun}
        <span className="text-muted-foreground">
          ({items.length} of {max})
        </span>
      </Button>
    </div>
  );
}

/** An optional button: a label and where it goes. */
function CtaField({
  value,
  onChange,
  path,
}: {
  value: unknown;
  onChange: (v: Settings | undefined) => void;
  path: string;
}) {
  const cta = value && typeof value === 'object' ? (value as Settings) : undefined;
  const target: LinkValue =
    cta && 'pageId' in cta ? { pageId: str(cta.pageId) } : { href: str(cta?.href) || '/' };
  return (
    <div className="space-y-3 rounded-lg bg-muted/50 p-3">
      <SwitchField
        label="Show a button"
        checked={!!cta}
        onChange={(on) => onChange(on ? { label: 'Find out more', href: '/' } : undefined)}
      />
      {cta ? (
        <>
          <TextField
            label="Button text"
            value={str(cta.label)}
            maxLength={40}
            path={`${path}.label`}
            onChange={(label) => onChange({ label, ...target })}
          />
          <LinkField
            label="Button goes to"
            value={target}
            path={path}
            onChange={(t) => onChange({ label: str(cta.label), ...t })}
          />
        </>
      ) : null}
    </div>
  );
}

function RichText({
  label,
  value,
  onChange,
}: {
  label: string;
  value: unknown;
  onChange: (d: TiptapDoc) => void;
}) {
  const env = useEditorEnv();
  return (
    <RichTextEditor
      label={label}
      value={doc(value)}
      onChange={onChange}
      media={env.media}
      onMediaAdded={env.addMedia}
      editable={env.editable}
      canUpload={env.canUpload}
      canDescribe={env.canDescribe}
    />
  );
}

const ICON_LABELS: Record<(typeof ICON_KEYS)[number], string> = {
  'graduation-cap': 'Graduation cap',
  school: 'School',
  'book-open': 'Open book',
  users: 'People',
  calendar: 'Calendar',
  clock: 'Clock',
  'map-pin': 'Map pin',
  phone: 'Phone',
  trophy: 'Trophy',
  award: 'Award',
  globe: 'Globe',
  heart: 'Heart',
  music: 'Music',
  flask: 'Science flask',
  bus: 'Bus',
  home: 'Home',
};

/** The side panel's form for one homepage section, built from its type (spec §6.3). */
export function SectionForm({
  section,
  index,
  onChange,
}: {
  section: Section;
  index: number;
  onChange: (settings: Settings) => void;
}) {
  const s = section.settings;
  const set = (patch: Settings) => onChange({ ...s, ...patch });
  const p = (field: string) => `homepage.${index}.settings.${field}`;
  const meta = SECTION_META[section.type];

  const awaiting = meta.awaiting ? (
    <p className="rounded-lg bg-muted p-3 text-sm">
      Nothing shows here yet: this section fills itself from the {meta.awaiting} section of the
      admin area, which arrives in a later update. You can set it up now.
    </p>
  ) : null;

  switch (section.type) {
    case 'hero':
      return (
        <div className="space-y-4">
          <ListEditor
            items={arr(s.slides)}
            onChange={(slides) => set({ slides })}
            min={0}
            max={5}
            noun="slide"
            make={() => ({ heading: '' })}
            render={(slide, update, i) => (
              <>
                <ImageField
                  label="Photo"
                  value={str(slide.mediaId) || null}
                  path={`${p(`slides.${i}`)}.mediaId`}
                  hint="A wide photo, at least 1,600 pixels across."
                  onChange={(mediaId) => update({ mediaId: mediaId ?? undefined })}
                />
                <TextField
                  label="Heading"
                  value={str(slide.heading)}
                  maxLength={80}
                  path={`${p(`slides.${i}`)}.heading`}
                  onChange={(heading) => update({ heading })}
                />
                <TextField
                  label="Smaller text (optional)"
                  value={str(slide.subheading)}
                  maxLength={160}
                  onChange={(v) => update({ subheading: v || undefined })}
                />
                <CtaField
                  value={slide.cta}
                  path={`${p(`slides.${i}`)}.cta`}
                  onChange={(cta) => update({ cta })}
                />
              </>
            )}
          />
          <SelectField
            label="Change slide every"
            value={s.autoplaySeconds === null ? 'off' : String(num(s.autoplaySeconds, 7))}
            onChange={(v) => set({ autoplaySeconds: v === 'off' ? null : Number(v) })}
            hint="Visitors can always pause the slideshow."
            options={[
              { value: 'off', label: 'Don’t change by itself' },
              ...[5, 7, 10, 15].map((n) => ({ value: String(n), label: `${n} seconds` })),
            ]}
          />
        </div>
      );
    case 'introduction':
      return (
        <div className="space-y-4">
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={100}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
          <RichText label="Text" value={s.body} onChange={(body) => set({ body })} />
          <ImageField
            label="Photo"
            value={str(s.imageMediaId) || null}
            path={p('imageMediaId')}
            onChange={(imageMediaId) => set({ imageMediaId })}
          />
          <CtaField value={s.cta} path={p('cta')} onChange={(cta) => set({ cta })} />
        </div>
      );
    case 'quickInfo':
      return (
        <div className="space-y-4">
          <TextField
            label="Heading (optional)"
            value={str(s.heading)}
            maxLength={80}
            onChange={(v) => set({ heading: v || undefined })}
          />
          <ListEditor
            items={arr(s.items)}
            onChange={(items) => set({ items })}
            min={1}
            max={6}
            noun="fact"
            make={() => ({ icon: 'calendar', label: '', value: '' })}
            render={(item, update, i) => (
              <>
                <SelectField
                  label="Icon"
                  value={str(item.icon) || 'calendar'}
                  onChange={(icon) => update({ icon })}
                  options={ICON_KEYS.map((k) => ({ value: k, label: ICON_LABELS[k] }))}
                />
                <TextField
                  label="Label"
                  value={str(item.label)}
                  maxLength={40}
                  path={`${p(`items.${i}`)}.label`}
                  placeholder="Term one begins"
                  onChange={(label) => update({ label })}
                />
                <TextField
                  label="Value"
                  value={str(item.value)}
                  maxLength={60}
                  path={`${p(`items.${i}`)}.value`}
                  placeholder="2 February"
                  onChange={(value) => update({ value })}
                />
              </>
            )}
          />
        </div>
      );
    case 'latestNews':
    case 'upcomingEvents':
      return (
        <div className="space-y-4">
          {awaiting}
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={80}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
          <NumberField
            label="How many to show"
            value={num(s.count, 3)}
            min={2}
            max={6}
            onChange={(count) => set({ count })}
          />
        </div>
      );
    case 'academicOverview':
      return (
        <div className="space-y-4">
          {awaiting}
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={80}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
          <TextAreaField
            label="Introduction (optional)"
            value={str(s.intro)}
            maxLength={300}
            onChange={(v) => set({ intro: v || undefined })}
          />
        </div>
      );
    case 'galleryPreview':
      return (
        <div className="space-y-4">
          {awaiting}
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={80}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
        </div>
      );
    case 'admissionsCta':
      return (
        <div className="space-y-4">
          <p className="rounded-lg bg-muted p-3 text-sm">
            This shows only while admissions are open (Settings).
          </p>
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={80}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
          <TextAreaField
            label="Text"
            value={str(s.body)}
            maxLength={300}
            path={p('body')}
            onChange={(body) => set({ body })}
          />
          <TextField
            label="Button text"
            value={str(s.ctaLabel)}
            maxLength={30}
            path={p('ctaLabel')}
            onChange={(ctaLabel) => set({ ctaLabel })}
          />
        </div>
      );
    case 'leadershipMessage':
      return (
        <div className="space-y-4">
          {awaiting}
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={80}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
          <RichText label="Message" value={s.message} onChange={(message) => set({ message })} />
        </div>
      );
    case 'statistics':
      return (
        <div className="space-y-4">
          <TextField
            label="Heading (optional)"
            value={str(s.heading)}
            maxLength={80}
            onChange={(v) => set({ heading: v || undefined })}
          />
          <ListEditor
            items={arr(s.items)}
            onChange={(items) => set({ items })}
            min={2}
            max={6}
            noun="number"
            make={() => ({ value: '', label: '' })}
            render={(item, update, i) => (
              <>
                <TextField
                  label="Number"
                  value={str(item.value)}
                  maxLength={20}
                  placeholder="1,150"
                  path={`${p(`items.${i}`)}.value`}
                  onChange={(value) => update({ value })}
                />
                <TextField
                  label="What it counts"
                  value={str(item.label)}
                  maxLength={60}
                  placeholder="Students"
                  path={`${p(`items.${i}`)}.label`}
                  onChange={(label) => update({ label })}
                />
              </>
            )}
          />
        </div>
      );
    case 'testimonials':
      return (
        <div className="space-y-4">
          <TextField
            label="Heading"
            value={str(s.heading)}
            maxLength={80}
            path={p('heading')}
            onChange={(heading) => set({ heading })}
          />
          <ListEditor
            items={arr(s.items)}
            onChange={(items) => set({ items })}
            min={1}
            max={6}
            noun="quote"
            make={() => ({ quote: '', name: '' })}
            render={(item, update, i) => (
              <>
                <TextAreaField
                  label="Quote"
                  value={str(item.quote)}
                  maxLength={400}
                  path={`${p(`items.${i}`)}.quote`}
                  onChange={(quote) => update({ quote })}
                />
                <TextField
                  label="Name"
                  value={str(item.name)}
                  maxLength={80}
                  path={`${p(`items.${i}`)}.name`}
                  onChange={(name) => update({ name })}
                />
                <TextField
                  label="Who they are (optional)"
                  value={str(item.role)}
                  maxLength={80}
                  placeholder="Parent of a senior three student"
                  onChange={(v) => update({ role: v || undefined })}
                />
                <ImageField
                  label="Photo (optional)"
                  value={str(item.imageMediaId) || null}
                  onChange={(id) => update({ imageMediaId: id ?? undefined })}
                />
              </>
            )}
          />
        </div>
      );
    case 'customRichText':
      return (
        <div className="space-y-4">
          <TextField
            label="Heading (optional)"
            value={str(s.heading)}
            maxLength={100}
            onChange={(v) => set({ heading: v || undefined })}
          />
          <RichText label="Text" value={s.body} onChange={(body) => set({ body })} />
          <SelectField
            label="Width"
            value={s.layout === 'wide' ? 'wide' : 'narrow'}
            onChange={(layout) => set({ layout })}
            options={[
              { value: 'narrow', label: 'Narrow (easier to read)' },
              { value: 'wide', label: 'Wide' },
            ]}
          />
        </div>
      );
  }
}
