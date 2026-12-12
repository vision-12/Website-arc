'use client';
import { createContext, useContext, useId, useState, type ReactNode } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { MediaPicker } from '@/features/media/components/media-picker';
import { MediaThumb } from '@/features/media/components/media-thumb';
import type { MediaItem } from '@/features/media/schema';

/** What every field on the Appearance screen needs to know, without prop-drilling. */
export interface EditorEnv {
  editable: boolean;
  media: Record<string, MediaItem>;
  addMedia: (item: MediaItem) => void;
  pages: Array<{ id: string; title: string; path: string }>;
  canUpload: boolean;
  canDescribe: boolean;
  /** Plain-language problems from the last publish attempt, keyed by dotted path. */
  errors: Record<string, string>;
}
export const EditorEnvContext = createContext<EditorEnv | null>(null);
export function useEditorEnv(): EditorEnv {
  const env = useContext(EditorEnvContext);
  if (!env) throw new Error('useEditorEnv outside the Appearance editor');
  return env;
}

export function FieldError({ path }: { path: string }) {
  const message = useEditorEnv().errors[path];
  return message ? (
    <p className="text-sm font-medium text-destructive" id={`err-${path}`}>
      {message}
    </p>
  ) : null;
}

function Field({
  label,
  hint,
  path,
  children,
}: {
  label: string;
  hint?: string | undefined;
  path?: string | undefined;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const { errors } = useEditorEnv();
  const describedBy =
    [hint ? `${id}-hint` : null, path && errors[path] ? `err-${path}` : null]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {children(id, describedBy)}
      {path ? <FieldError path={path} /> : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  hint,
  path,
  maxLength,
  placeholder,
  type = 'text',
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  path?: string;
  maxLength?: number;
  placeholder?: string;
  type?: 'text' | 'url' | 'email' | 'tel';
  inputMode?: 'text' | 'url' | 'email' | 'tel' | 'numeric';
}) {
  const { editable } = useEditorEnv();
  return (
    <Field label={label} hint={hint} path={path}>
      {(id, describedBy) => (
        <Input
          id={id}
          type={type}
          value={value}
          disabled={!editable}
          maxLength={maxLength}
          placeholder={placeholder}
          inputMode={inputMode}
          aria-describedby={describedBy}
          aria-invalid={describedBy?.includes('err-') || undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  hint,
  path,
  maxLength,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  path?: string;
  maxLength?: number;
  rows?: number;
}) {
  const { editable } = useEditorEnv();
  return (
    <Field
      label={label}
      hint={
        maxLength ? `${hint ? `${hint} ` : ''}${value.length} of ${maxLength} characters.` : hint
      }
      path={path}
    >
      {(id, describedBy) => (
        <Textarea
          id={id}
          rows={rows}
          value={value}
          maxLength={maxLength}
          disabled={!editable}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function SelectField<V extends string>({
  label,
  value,
  onChange,
  options,
  hint,
  path,
}: {
  label: string;
  value: V;
  onChange: (v: V) => void;
  options: ReadonlyArray<{ value: V; label: string; disabled?: boolean }>;
  hint?: string;
  path?: string;
}) {
  const { editable } = useEditorEnv();
  return (
    <Field label={label} hint={hint} path={path}>
      {(id, describedBy) => (
        <NativeSelect
          id={id}
          value={value}
          disabled={!editable}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value as V)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      )}
    </Field>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  hint,
  path,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  hint?: string;
  path?: string;
}) {
  const options = Array.from({ length: max - min + 1 }, (_, i) => {
    const n = String(min + i);
    return { value: n, label: n };
  });
  return (
    <SelectField
      label={label}
      value={String(value)}
      onChange={(v) => onChange(Number(v))}
      options={options}
      {...(hint ? { hint } : {})}
      {...(path ? { path } : {})}
    />
  );
}

/** A photo from the library (description required), with Choose / Change and Remove. */
export function ImageField({
  label,
  value,
  onChange,
  hint,
  path,
  logo = false,
  required = false,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  hint?: string;
  path?: string;
  /** Logo or icon: SVG files are accepted and turned into PNG (P5-C). */
  logo?: boolean;
  required?: boolean;
}) {
  const env = useEditorEnv();
  const [open, setOpen] = useState(false);
  const item = value ? env.media[value] : undefined;
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        {item ? (
          <MediaThumb item={item} className="size-20 rounded-md border object-contain" />
        ) : (
          <span className="grid size-20 place-items-center rounded-md border border-dashed text-xs text-muted-foreground">
            None
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!env.editable}
            onClick={() => setOpen(true)}
          >
            <ImagePlus className="size-4" aria-hidden="true" />
            {item ? `Change ${label.toLowerCase()}` : `Choose ${label.toLowerCase()}`}
          </Button>
          {value && !required ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!env.editable}
              onClick={() => onChange(null)}
            >
              <X className="size-4" aria-hidden="true" />
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {item?.altText ? (
        <p className="text-xs text-muted-foreground">Description: {item.altText}</p>
      ) : null}
      {path ? <FieldError path={path} /> : null}
      <MediaPicker
        open={open}
        onOpenChange={setOpen}
        kind="image"
        logo={logo}
        canUpload={env.canUpload}
        canDescribe={env.canDescribe}
        onSelect={(picked) => {
          env.addMedia(picked);
          onChange(picked.id);
        }}
      />
    </div>
  );
}

export type LinkValue = { href: string } | { pageId: string };

/** Where a button or menu item points: a page on this website, or a web address. */
export function LinkField({
  label,
  value,
  onChange,
  path,
}: {
  label: string;
  value: LinkValue;
  onChange: (v: LinkValue) => void;
  path?: string;
}) {
  const { pages, editable } = useEditorEnv();
  const id = useId();
  const kind = 'pageId' in value ? 'page' : 'address';
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-4 text-sm">
        {(['page', 'address'] as const).map((k) => (
          <label key={k} className="flex min-h-10 items-center gap-2">
            <input
              type="radio"
              name={id}
              className="size-4"
              checked={kind === k}
              disabled={!editable}
              onChange={() =>
                onChange(k === 'page' ? { pageId: pages[0]?.id ?? '' } : { href: '/' })
              }
            />
            {k === 'page' ? 'A page on this website' : 'A web address'}
          </label>
        ))}
      </div>
      {'pageId' in value ? (
        <NativeSelect
          aria-label={`${label}: page`}
          value={value.pageId}
          disabled={!editable}
          onChange={(e) => onChange({ pageId: e.target.value })}
        >
          {pages.length === 0 ? <option value="">No pages yet</option> : null}
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.path})
            </option>
          ))}
        </NativeSelect>
      ) : (
        <Input
          aria-label={`${label}: web address`}
          value={value.href}
          disabled={!editable}
          placeholder="/admissions or https://example.org"
          onChange={(e) => onChange({ href: e.target.value })}
        />
      )}
      {path ? <FieldError path={path} /> : null}
    </fieldset>
  );
}

export function SwitchField({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  const { editable } = useEditorEnv();
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        className="mt-1 size-5"
        checked={checked}
        disabled={!editable}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <div>
        <Label htmlFor={id}>{label}</Label>
        {hint ? (
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
