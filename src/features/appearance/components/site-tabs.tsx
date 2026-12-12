'use client';
import { useState } from 'react';
import { Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { HOME_SECTION_TYPES } from '@/features/cms/settings/schema';
import { SECTION_MAX, type HomeSectionType } from '@/features/templates/shared/section-settings';
import {
  FieldError,
  ImageField,
  LinkField,
  SwitchField,
  TextAreaField,
  TextField,
  useEditorEnv,
  type LinkValue,
} from './fields';
import { SectionForm } from './section-forms';
import { SECTION_META } from './section-meta';
import { SortableList } from './sortable-list';
import { newId, type AppearanceValues } from './values';

type Homepage = AppearanceValues['homepage'];
type Section = Homepage[number];

const sectionTitle = (s: Section) => {
  const heading = typeof s.settings.heading === 'string' ? s.settings.heading : '';
  const label = SECTION_META[s.type].label;
  return heading && heading !== label ? `${label}: ${heading}` : label;
};

/** Homepage tab: the builder (MP §3.4). Drag or move sections, hide them, edit each in a panel. */
export function HomepageTab({
  value,
  onChange,
}: {
  value: Homepage;
  onChange: (v: Homepage) => void;
}) {
  const { editable, errors } = useEditorEnv();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<HomeSectionType | ''>('');
  const current = value.find((s) => s.id === editing);
  const currentIndex = value.findIndex((s) => s.id === editing);
  const count = (t: HomeSectionType) => value.filter((s) => s.type === t).length;
  const hasError = (i: number) => Object.keys(errors).some((k) => k.startsWith(`homepage.${i}.`));

  const add = () => {
    if (!adding) return;
    const section: Section = {
      id: newId(adding),
      type: adding,
      visible: true,
      settings: structuredClone(SECTION_META[adding].defaults),
    };
    onChange([...value, section]);
    setAdding('');
    setEditing(section.id);
  };

  return (
    <div className="space-y-4">
      <p className="max-w-prose text-sm text-muted-foreground">
        Sections appear on the homepage in this order. Drag them with the handle, or use the arrows.
        Hidden sections keep their content but don’t show on the website.
      </p>
      {value.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          The homepage has no sections yet. Add the first one below — a hero banner is a good start.
        </p>
      ) : (
        <SortableList
          items={value}
          onReorder={onChange}
          disabled={!editable}
          itemLabel={sectionTitle}
          renderItem={(section, i, handle) => (
            <div className="flex flex-wrap items-center gap-2 p-2">
              {handle}
              <div className="min-w-0 flex-1">
                <p
                  className={
                    section.visible
                      ? 'font-medium'
                      : 'font-medium text-muted-foreground line-through'
                  }
                >
                  {sectionTitle(section)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {!section.visible
                    ? 'Hidden from the website'
                    : SECTION_META[section.type].awaiting
                      ? `Shows once ${SECTION_META[section.type].awaiting} is set up`
                      : SECTION_META[section.type].description}
                </p>
                {hasError(i) ? (
                  <p className="text-xs font-medium text-destructive">
                    Needs attention before publishing
                  </p>
                ) : null}
              </div>
              <span className="flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={!editable}
                  aria-label={
                    section.visible
                      ? `Hide ${sectionTitle(section)}`
                      : `Show ${sectionTitle(section)}`
                  }
                  aria-pressed={!section.visible}
                  onClick={() =>
                    onChange(
                      value.map((s) => (s.id === section.id ? { ...s, visible: !s.visible } : s)),
                    )
                  }
                >
                  {section.visible ? (
                    <Eye className="size-4" aria-hidden="true" />
                  ) : (
                    <EyeOff className="size-4" aria-hidden="true" />
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(section.id)}
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  {editable ? 'Edit' : 'View'}
                  <span className="sr-only"> {sectionTitle(section)}</span>
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={!editable}
                  aria-label={`Remove ${sectionTitle(section)}`}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Remove “${sectionTitle(section)}” from the homepage? You can undo this with Discard changes until you publish.`,
                      )
                    )
                      onChange(value.filter((s) => s.id !== section.id));
                  }}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </span>
            </div>
          )}
        />
      )}

      {editable ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <label htmlFor="add-section" className="text-sm font-medium">
              Add a section
            </label>
            <NativeSelect
              id="add-section"
              value={adding}
              onChange={(e) => setAdding(e.target.value as HomeSectionType | '')}
            >
              <option value="">Choose a section…</option>
              {HOME_SECTION_TYPES.map((t) => {
                const full = count(t) >= SECTION_MAX[t];
                const locked = SECTION_META[t].locked;
                return (
                  <option key={t} value={t} disabled={full || !!locked}>
                    {SECTION_META[t].label}
                    {full ? ' (already added)' : locked ? ' (coming soon)' : ''}
                  </option>
                );
              })}
            </NativeSelect>
          </div>
          <Button type="button" onClick={add} disabled={!adding || value.length >= 20}>
            <Plus className="size-4" aria-hidden="true" />
            Add
          </Button>
        </div>
      ) : null}
      <FieldError path="homepage" />

      <Sheet open={!!current} onOpenChange={(o) => !o && setEditing(null)}>
        <SheetContent
          side="right"
          className="w-full max-w-xl overflow-y-auto bg-background p-6 sm:w-[36rem]"
        >
          {current ? (
            <div className="space-y-4">
              <div className="space-y-1 pr-10">
                <SheetTitle>{SECTION_META[current.type].label}</SheetTitle>
                <SheetDescription className="text-muted-foreground">
                  {SECTION_META[current.type].description} Changes save as you type and show in the
                  preview.
                </SheetDescription>
              </div>
              <SectionForm
                section={current}
                index={currentIndex}
                onChange={(settings) =>
                  onChange(value.map((s) => (s.id === current.id ? { ...s, settings } : s)))
                }
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

type Nav = AppearanceValues['navigation'];
type NavItem = Nav[number];
type NavLeaf = NavItem['children'][number];

const targetOf = (item: LinkValue): LinkValue =>
  'pageId' in item ? { pageId: item.pageId } : { href: item.href };
const withTarget = <T extends { id: string; label: string; visible: boolean }>(
  item: T,
  t: LinkValue,
) => {
  const base: Record<string, unknown> = { ...item };
  delete base.href;
  delete base.pageId;
  return { ...base, ...t } as T & LinkValue;
};

function MenuEntry({
  item,
  onChange,
  pathPrefix,
}: {
  item: NavLeaf;
  onChange: (v: NavLeaf) => void;
  pathPrefix: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        label="Text in the menu"
        value={item.label}
        maxLength={40}
        path={`${pathPrefix}.label`}
        onChange={(label) => onChange({ ...item, label })}
      />
      <SwitchField
        label="Show in the menu"
        checked={item.visible}
        onChange={(visible) => onChange({ ...item, visible })}
      />
      <div className="sm:col-span-2">
        <LinkField
          label="Goes to"
          value={targetOf(item)}
          path={pathPrefix}
          onChange={(t) => onChange(withTarget(item, t))}
        />
      </div>
    </div>
  );
}

/** Menu tab: the main menu, with one level of sub-items. */
export function MenuTab({ value, onChange }: { value: Nav; onChange: (v: Nav) => void }) {
  const { editable } = useEditorEnv();
  const [open, setOpen] = useState<string | null>(null);
  const update = (id: string, patch: Partial<NavItem>) =>
    onChange(value.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-sm text-muted-foreground">
        The menu at the top of every page. Up to ten items; each can have sub-items that open below
        it.
      </p>
      <SortableList
        items={value}
        onReorder={onChange}
        disabled={!editable}
        itemLabel={(n) => n.label || 'Menu item'}
        renderItem={(item, i, handle) => (
          <div className="p-2">
            <div className="flex flex-wrap items-center gap-2">
              {handle}
              <p
                className={
                  item.visible
                    ? 'min-w-0 flex-1 font-medium'
                    : 'min-w-0 flex-1 font-medium text-muted-foreground line-through'
                }
              >
                {item.label || 'Untitled item'}
                {item.children.length ? (
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    · {item.children.length} sub-items
                  </span>
                ) : null}
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-expanded={open === item.id}
                onClick={() => setOpen(open === item.id ? null : item.id)}
              >
                {open === item.id ? 'Close' : 'Edit'}
                <span className="sr-only"> {item.label}</span>
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={!editable}
                aria-label={`Remove ${item.label || 'menu item'}`}
                onClick={() => onChange(value.filter((n) => n.id !== item.id))}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </div>
            {open === item.id ? (
              <div className="mt-3 space-y-4 border-t pt-4">
                <MenuEntry
                  item={item}
                  pathPrefix={`navigation.${i}`}
                  onChange={(v) => update(item.id, v)}
                />
                <div className="space-y-2">
                  <p className="text-sm font-semibold">Sub-items</p>
                  <SortableList
                    items={item.children}
                    disabled={!editable}
                    onReorder={(children) => update(item.id, { children })}
                    itemLabel={(c) => c.label || 'Sub-item'}
                    renderItem={(child, j, childHandle) => (
                      <div className="flex flex-wrap items-start gap-2 p-2">
                        {childHandle}
                        <div className="min-w-0 flex-1">
                          <MenuEntry
                            item={child}
                            pathPrefix={`navigation.${i}.children.${j}`}
                            onChange={(v) =>
                              update(item.id, {
                                children: item.children.map((c) => (c.id === child.id ? v : c)),
                              })
                            }
                          />
                        </div>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={!editable}
                          aria-label={`Remove ${child.label || 'sub-item'}`}
                          onClick={() =>
                            update(item.id, {
                              children: item.children.filter((c) => c.id !== child.id),
                            })
                          }
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!editable || item.children.length >= 12}
                    onClick={() =>
                      update(item.id, {
                        children: [
                          ...item.children,
                          { id: newId('nav'), label: 'New sub-item', visible: true, href: '/' },
                        ],
                      })
                    }
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    Add a sub-item
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      />
      <Button
        type="button"
        variant="outline"
        disabled={!editable || value.length >= 10}
        onClick={() => {
          const id = newId('nav');
          onChange([...value, { id, label: 'New item', visible: true, href: '/', children: [] }]);
          setOpen(id);
        }}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add a menu item ({value.length} of 10)
      </Button>
    </div>
  );
}

type Footer = AppearanceValues['footer'];

/** Footer tab: a short "about us", link columns and the copyright name. */
export function FooterTab({ value, onChange }: { value: Footer; onChange: (v: Footer) => void }) {
  const { editable } = useEditorEnv();
  const setColumn = (i: number, col: Footer['columns'][number]) =>
    onChange({ ...value, columns: value.columns.map((c, j) => (j === i ? col : c)) });
  return (
    <div className="space-y-6">
      <TextAreaField
        label="About the school (short)"
        value={value.blurb ?? ''}
        maxLength={400}
        hint="One or two sentences shown at the bottom of every page."
        onChange={(v) => onChange({ ...value, ...(v ? { blurb: v } : { blurb: undefined }) })}
      />
      <TextField
        label="Name in the copyright line"
        value={value.copyrightName ?? ''}
        maxLength={120}
        hint="Leave empty to use the school’s name."
        onChange={(v) => onChange({ ...value, copyrightName: v || undefined })}
      />
      <div className="space-y-3">
        <p className="text-sm font-semibold">Link columns</p>
        {value.columns.map((col, i) => (
          <fieldset key={i} className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Column {i + 1}</legend>
            <TextField
              label="Column heading"
              value={col.heading}
              maxLength={40}
              onChange={(heading) => setColumn(i, { ...col, heading })}
            />
            <SortableList
              items={col.links}
              disabled={!editable}
              onReorder={(links) => setColumn(i, { ...col, links })}
              itemLabel={(l) => l.label || 'Link'}
              renderItem={(link, j, handle) => (
                <div className="flex flex-wrap items-start gap-2 p-2">
                  {handle}
                  <div className="min-w-0 flex-1">
                    <MenuEntry
                      item={link}
                      pathPrefix={`footer.columns.${i}.links.${j}`}
                      onChange={(v) =>
                        setColumn(i, {
                          ...col,
                          links: col.links.map((l) => (l.id === link.id ? v : l)),
                        })
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={!editable}
                    aria-label={`Remove ${link.label || 'link'}`}
                    onClick={() =>
                      setColumn(i, { ...col, links: col.links.filter((l) => l.id !== link.id) })
                    }
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              )}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!editable || col.links.length >= 10}
                onClick={() =>
                  setColumn(i, {
                    ...col,
                    links: [
                      ...col.links,
                      { id: newId('foot'), label: 'New link', visible: true, href: '/' },
                    ],
                  })
                }
              >
                <Plus className="size-4" aria-hidden="true" />
                Add a link
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!editable}
                onClick={() =>
                  onChange({ ...value, columns: value.columns.filter((_, j) => j !== i) })
                }
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Remove this column
              </Button>
            </div>
          </fieldset>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={!editable || value.columns.length >= 4}
          onClick={() =>
            onChange({ ...value, columns: [...value.columns, { heading: 'Links', links: [] }] })
          }
        >
          <Plus className="size-4" aria-hidden="true" />
          Add a column ({value.columns.length} of 4)
        </Button>
      </div>
    </div>
  );
}

type Social = AppearanceValues['social'];
const NETWORKS: Array<{ network: Social[number]['network']; label: string; example: string }> = [
  { network: 'facebook', label: 'Facebook', example: 'https://www.facebook.com/yourschool' },
  { network: 'instagram', label: 'Instagram', example: 'https://www.instagram.com/yourschool' },
  { network: 'x', label: 'X (Twitter)', example: 'https://x.com/yourschool' },
  { network: 'youtube', label: 'YouTube', example: 'https://www.youtube.com/@yourschool' },
  { network: 'linkedin', label: 'LinkedIn', example: 'https://www.linkedin.com/school/yourschool' },
  { network: 'tiktok', label: 'TikTok', example: 'https://www.tiktok.com/@yourschool' },
  { network: 'whatsapp', label: 'WhatsApp', example: 'https://wa.me/ followed by the number' },
];

/** Social tab: one address per network; empty ones are not shown. */
export function SocialTab({ value, onChange }: { value: Social; onChange: (v: Social) => void }) {
  const { editable } = useEditorEnv();
  const urlOf = (n: string) => value.find((s) => s.network === n)?.url ?? '';
  const set = (network: Social[number]['network'], url: string) => {
    const others = value.filter((s) => s.network !== network);
    onChange(
      url
        ? NETWORKS.flatMap((n) =>
            n.network === network
              ? [{ network, url }]
              : others.filter((o) => o.network === n.network),
          )
        : others,
    );
  };
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-sm text-muted-foreground">
        Links to the school’s pages on social media, shown in the footer. Leave a box empty to hide
        that network. Addresses start with https://.
      </p>
      {NETWORKS.map((n, i) => (
        <div key={n.network} className="space-y-1.5">
          <label htmlFor={`social-${n.network}`} className="text-sm font-medium">
            {n.label}
          </label>
          <Input
            id={`social-${n.network}`}
            type="url"
            inputMode="url"
            value={urlOf(n.network)}
            placeholder={n.example}
            disabled={!editable}
            onChange={(e) => set(n.network, e.target.value.trim())}
          />
          <FieldError path={`social.${i}.url`} />
        </div>
      ))}
    </div>
  );
}

type Seo = AppearanceValues['seo'];

/** Google tab: how the website appears in search results and when shared. */
export function GoogleTab({ value, onChange }: { value: Seo; onChange: (v: Seo) => void }) {
  return (
    <div className="space-y-5">
      <TextField
        label="Page title pattern"
        value={value.defaultTitleTemplate}
        maxLength={80}
        path="seo.defaultTitleTemplate"
        hint="%s is replaced by each page’s title, e.g. “%s | St Mary’s College”."
        onChange={(defaultTitleTemplate) => onChange({ ...value, defaultTitleTemplate })}
      />
      <TextAreaField
        label="Description"
        value={value.defaultDescription}
        maxLength={160}
        path="seo.defaultDescription"
        hint="Shown under the school’s name in Google results."
        onChange={(defaultDescription) => onChange({ ...value, defaultDescription })}
      />
      <ImageField
        label="Picture when shared"
        value={value.ogImageMediaId}
        path="seo.ogImageMediaId"
        hint="Shown when someone shares the website on WhatsApp or Facebook. A wide photo works best."
        onChange={(ogImageMediaId) => onChange({ ...value, ogImageMediaId })}
      />
      <SwitchField
        label="Show this website on Google"
        checked={value.indexable}
        hint="Leave this off until the website is ready to launch. Turning it on lets Google list the site."
        onChange={(indexable) => onChange({ ...value, indexable })}
      />
    </div>
  );
}
