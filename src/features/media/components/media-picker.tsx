'use client';
import { useRef, useState, useTransition } from 'react';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useHydrated } from '@/hooks/use-hydrated';
import { searchMedia, updateMediaDetails } from '../actions';
import type { MediaItem } from '../queries';
import { AltText } from '../schema';
import { MediaFilters } from './media-filters';
import { MediaGrid } from './media-grid';
import { UploadQueue } from './upload-queue';
import { useMediaBrowser } from './use-media-browser';
import { useMediaUpload } from './use-media-upload';

export interface PickedMedia {
  id: string;
  url: string;
  alt: string;
  kind: 'image' | 'document';
  filename: string;
  width: number | null;
  height: number | null;
}

/**
 * Choose a photo (or PDF) from the library, or upload one, without leaving the editor. A photo
 * without a description can't be placed until one is written here (MP §5.9).
 */
export function MediaPicker({
  open,
  onOpenChange,
  kind = 'image',
  canUpload,
  canDescribe,
  title = 'Choose a photo',
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind?: 'image' | 'document';
  canUpload: boolean;
  canDescribe: boolean;
  title?: string;
  onPick: (media: PickedMedia) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel="Close" className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {kind === 'image'
              ? 'Pick a photo from the media library or upload a new one.'
              : 'Pick a PDF from the media library or upload a new one.'}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <PickerBody kind={kind} canUpload={canUpload} canDescribe={canDescribe} onPick={onPick} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PickerBody({
  kind,
  canUpload,
  canDescribe,
  onPick,
}: {
  kind: 'image' | 'document';
  canUpload: boolean;
  canDescribe: boolean;
  onPick: (media: PickedMedia) => void;
}) {
  const hydrated = useHydrated();
  const browser = useMediaBrowser({ q: '', kind, missingAlt: false, page: 1 }, null);
  const { items: uploads, upload, clearFinished } = useMediaUpload();
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [alt, setAlt] = useState('');
  const [altError, setAltError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  const needsAlt = selected?.kind === 'image' && !selected.alt.trim();

  const choose = () => {
    if (!selected) return;
    if (!needsAlt) {
      onPick(selected);
      return;
    }
    const parsed = AltText.min(3, 'Describe the photo in a few words.').safeParse(alt);
    if (!parsed.success) {
      setAltError(parsed.error.issues[0]?.message ?? 'Describe the photo.');
      return;
    }
    start(async () => {
      const result = await updateMediaDetails({
        id: selected.id,
        version: selected.version,
        altText: parsed.data,
        caption: selected.caption,
      });
      if (result.ok) onPick({ ...selected, alt: parsed.data });
      else setAltError(result.error.message);
    });
  };

  return (
    <div className="space-y-4">
      {canUpload ? (
        <div>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={kind === 'image' ? 'image/*,.heic,.heif' : 'application/pdf'}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const files = e.target.files ? Array.from(e.target.files) : [];
              e.target.value = '';
              void upload(files).then(async (ids) => {
                browser.update({ page: 1, q: '' });
                const first = ids[0];
                if (!first) return;
                const result = await searchMedia({ page: 1 });
                const fresh = result.ok ? result.data.items.find((i) => i.id === first) : undefined;
                if (fresh) setSelected(fresh);
              });
            }}
          />
          <Button variant="outline" disabled={!hydrated} onClick={() => fileInput.current?.click()}>
            <Upload aria-hidden="true" />
            Upload new
          </Button>
        </div>
      ) : null}
      <UploadQueue items={uploads} onClear={clearFinished} />
      <MediaFilters
        filters={browser.filters}
        onChange={browser.update}
        showKinds={false}
        idPrefix="picker"
      />
      <div aria-busy={browser.loading}>
        {browser.state?.items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Nothing here yet. Upload a file to start.
          </p>
        ) : browser.state ? (
          <MediaGrid
            items={browser.state.items}
            selectedId={selected?.id ?? null}
            onOpen={(item) => {
              setSelected(browser.state?.items.find((i) => i.id === item.id) ?? null);
              setAlt('');
              setAltError(null);
            }}
          />
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
        )}
      </div>
      {browser.state && browser.state.pages > 1 ? (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={browser.filters.page <= 1}
            onClick={() => browser.update({ page: browser.filters.page - 1 })}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {browser.filters.page} of {browser.state.pages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={browser.filters.page >= browser.state.pages}
            onClick={() => browser.update({ page: browser.filters.page + 1 })}
          >
            Next
          </Button>
        </div>
      ) : null}

      {needsAlt ? (
        <div className="space-y-1.5 rounded-lg border border-warning bg-card p-3">
          <Label htmlFor="picker-alt">This photo needs a description before it can be used</Label>
          {canDescribe ? (
            <>
              <Textarea
                id="picker-alt"
                rows={2}
                value={alt}
                onChange={(e) => setAlt(e.target.value)}
                aria-invalid={altError ? true : undefined}
                aria-describedby={altError ? 'picker-alt-help picker-alt-error' : 'picker-alt-help'}
              />
              <p id="picker-alt-help" className="text-xs text-muted-foreground">
                Say what it shows, e.g. “The school choir performing at the end-of-term concert”.
              </p>
              {altError ? (
                <p id="picker-alt-error" className="text-sm font-medium text-destructive">
                  {altError}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Ask someone who can edit the media library to describe it, or choose another photo.
            </p>
          )}
        </div>
      ) : null}

      <DialogFooter>
        <Button
          disabled={!hydrated || !selected || pending || (needsAlt && !canDescribe)}
          onClick={choose}
        >
          {pending ? 'Saving…' : needsAlt ? 'Save description and use' : 'Use this file'}
        </Button>
      </DialogFooter>
    </div>
  );
}
