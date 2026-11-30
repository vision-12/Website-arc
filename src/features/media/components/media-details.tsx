'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { Copy, FileText, RefreshCw, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useHydrated } from '@/hooks/use-hydrated';
import { listMediaUsages, trashMedia, updateMediaDetails } from '../actions';
import type { MediaItem, MediaUsage } from '../queries';
import { AltText, Caption } from '../schema';
import { replaceMediaFile } from './use-media-upload';

const SIZE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const formatBytes = (n: number) =>
  n >= 1024 * 1024 ? `${SIZE.format(n / 1024 / 1024)} MB` : `${SIZE.format(n / 1024)} KB`;

export interface MediaPermissions {
  create: boolean;
  edit: boolean;
  delete: boolean;
}

/** Everything about one file: description, caption, where it's used, replace and remove. */
export function MediaDetails({
  item,
  can,
  onChanged,
  onRemoved,
}: {
  item: MediaItem;
  can: MediaPermissions;
  onChanged: (item: MediaItem) => void;
  onRemoved: (id: string) => void;
}) {
  const [alt, setAlt] = useState(item.alt);
  const [caption, setCaption] = useState(item.caption);
  const [errors, setErrors] = useState<{ alt?: string; caption?: string }>({});
  const [usages, setUsages] = useState<MediaUsage[] | null>(null);
  const [pending, start] = useTransition();
  const [replacing, setReplacing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  const dirty = alt !== item.alt || caption !== item.caption;

  useEffect(() => {
    let live = true;
    void listMediaUsages({ id: item.id }).then((r) => {
      if (live) setUsages(r.ok ? r.data : []);
    });
    return () => {
      live = false;
    };
  }, [item.id, item.version]);

  const save = () => {
    const a = AltText.safeParse(alt);
    const c = Caption.safeParse(caption);
    if (!a.success || !c.success) {
      setErrors({
        ...(a.success ? {} : { alt: a.error.issues[0]?.message ?? '' }),
        ...(c.success ? {} : { caption: c.error.issues[0]?.message ?? '' }),
      });
      return;
    }
    if (item.kind === 'image' && usages?.length && !a.data) {
      setErrors({ alt: 'This photo is used on the website, so it needs a description.' });
      return;
    }
    setErrors({});
    start(async () => {
      const result = await updateMediaDetails({
        id: item.id,
        version: item.version,
        altText: a.data,
        caption: c.data,
      });
      if (result.ok) {
        toast.success('Saved');
        onChanged({ ...item, alt: a.data, caption: c.data, version: result.data.version });
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-lg border bg-muted">
        {item.kind === 'image' ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin preview of a processed file
          <img src={item.url} alt="" className="max-h-72 w-full object-contain" />
        ) : (
          <div className="flex h-40 items-center justify-center">
            <FileText className="size-12 text-muted-foreground" aria-hidden="true" />
          </div>
        )}
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">File</dt>
        <dd className="truncate">{item.filename}</dd>
        <dt className="text-muted-foreground">Size</dt>
        <dd>
          {formatBytes(item.sizeBytes)}
          {item.width && item.height ? ` · ${item.width} × ${item.height} px` : ''}
        </dd>
      </dl>

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {item.kind === 'image' ? (
          <div className="space-y-1.5">
            <Label htmlFor={`alt-${item.id}`}>Description for people who can’t see the photo</Label>
            <Textarea
              id={`alt-${item.id}`}
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              rows={3}
              disabled={!can.edit}
              aria-invalid={errors.alt ? true : undefined}
              aria-describedby={`alt-help-${item.id}${errors.alt ? ` alt-error-${item.id}` : ''}`}
            />
            <p id={`alt-help-${item.id}`} className="text-xs text-muted-foreground">
              Say what the photo shows, e.g. “Pupils planting trees by the main gate”. Screen
              readers read this aloud.
            </p>
            {errors.alt ? (
              <p id={`alt-error-${item.id}`} className="text-sm font-medium text-destructive">
                {errors.alt}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor={`caption-${item.id}`}>Caption (optional, shown under the photo)</Label>
          <Input
            id={`caption-${item.id}`}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            disabled={!can.edit}
            aria-invalid={errors.caption ? true : undefined}
            {...(errors.caption ? { 'aria-describedby': `caption-error-${item.id}` } : {})}
          />
          {errors.caption ? (
            <p id={`caption-error-${item.id}`} className="text-sm font-medium text-destructive">
              {errors.caption}
            </p>
          ) : null}
        </div>
        {can.edit ? (
          <Button type="submit" disabled={!hydrated || pending || !dirty}>
            {pending ? 'Saving…' : 'Save description'}
          </Button>
        ) : null}
      </form>

      <section aria-labelledby={`usages-${item.id}`} className="space-y-2">
        <h3 id={`usages-${item.id}`} className="text-sm font-semibold">
          Used on
        </h3>
        {usages === null ? (
          <p className="text-sm text-muted-foreground">Checking…</p>
        ) : usages.length === 0 ? (
          <p className="text-sm text-muted-foreground">Not used on the website yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {usages.map((u) => (
              <li key={`${u.entityId}-${u.field}`}>
                {u.href ? (
                  <Link href={u.href} className="font-medium underline underline-offset-4">
                    {u.title}
                  </Link>
                ) : (
                  u.title
                )}{' '}
                <span className="text-muted-foreground">
                  ({u.field}
                  {u.inTrash ? ', in Trash' : ''})
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(item.url).then(() => toast.success('Link copied'));
          }}
        >
          <Copy aria-hidden="true" />
          Copy link
        </Button>
        {can.edit ? (
          <>
            <input
              ref={fileInput}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              accept={item.kind === 'image' ? 'image/*,.heic,.heif' : 'application/pdf'}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setReplacing(true);
                void replaceMediaFile(item.id, item.version, file).then((r) => {
                  setReplacing(false);
                  if (r.ok) {
                    toast.success('File replaced', 'Every page using it now shows the new file.');
                    onChanged({ ...item, version: r.version, url: r.url });
                  } else {
                    toast.error(r.error);
                  }
                });
              }}
            />
            <Button
              variant="outline"
              disabled={!hydrated || replacing}
              onClick={() => fileInput.current?.click()}
            >
              <RefreshCw aria-hidden="true" />
              {replacing ? 'Replacing…' : 'Replace file'}
            </Button>
          </>
        ) : null}
        {can.delete ? (
          <ConfirmDialog
            trigger={
              <Button variant="outline" className="text-destructive">
                <Trash2 aria-hidden="true" />
                Move to Trash
              </Button>
            }
            title={`Move “${item.filename}” to Trash?`}
            description="It stays in Trash for 30 days, so you can restore it. Files used on the website can’t be removed."
            confirmLabel="Move to Trash"
            destructive
            onConfirm={async () => {
              const r = await trashMedia({ id: item.id, version: item.version });
              if (r.ok) {
                toast.success('Moved to Trash');
                onRemoved(item.id);
              } else if (r.error.code === 'MEDIA_IN_USE') {
                toast.error(
                  r.error.message,
                  'Remove it from the pages listed under “Used on” first.',
                );
              } else {
                toast.error(r.error.message);
              }
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
