'use client';
import { useEffect, useRef, useState } from 'react';
import { ImageIcon, Upload } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useHydrated } from '@/hooks/use-hydrated';
import { useSearchParam } from '@/hooks/use-search-param';
import type { MediaItem } from '../queries';
import { MediaDetails, type MediaPermissions } from './media-details';
import { MediaFilters } from './media-filters';
import { MediaGrid } from './media-grid';
import { UploadQueue } from './upload-queue';
import { useMediaBrowser, type BrowserState } from './use-media-browser';
import { useMediaUpload } from './use-media-upload';

const ACCEPT = 'image/*,.heic,.heif,application/pdf';

/** The media library screen (spec §5.4 /admin/media): browse, upload, describe, replace, remove. */
export function MediaLibrary({
  initial,
  missingAltCount,
  can,
}: {
  initial: BrowserState;
  missingAltCount: number;
  can: MediaPermissions;
}) {
  const hydrated = useHydrated();
  const startMissing = useSearchParam('missing') === '1';
  const browser = useMediaBrowser({ q: '', kind: 'all', missingAlt: false, page: 1 }, initial);
  const { items: uploads, upload, clearFinished } = useMediaUpload();
  const [open, setOpen] = useState<MediaItem | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // "Photos without a description" links from the overview arrive with ?missing=1.
  const { update } = browser;
  useEffect(() => {
    if (startMissing) update({ missingAlt: true });
  }, [startMissing, update]);

  const send = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 50);
    if (list.length === 0) return;
    const ids = await upload(list);
    if (ids.length) browser.update({ page: 1, q: '', kind: 'all', missingAlt: false });
  };

  const { state } = browser;
  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        if (!can.create) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!can.create) return;
        e.preventDefault();
        setDragging(false);
        void send(e.dataTransfer.files);
      }}
    >
      {can.create ? (
        <div
          className={
            dragging
              ? 'rounded-xl border-2 border-dashed border-primary bg-accent p-6 text-center'
              : 'rounded-xl border-2 border-dashed p-6 text-center'
          }
        >
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const files = e.target.files;
              if (files) void send(files);
              e.target.value = '';
            }}
          />
          <Button disabled={!hydrated} onClick={() => fileInput.current?.click()}>
            <Upload aria-hidden="true" />
            Upload photos or PDFs
          </Button>
          <p className="mt-2 text-sm text-muted-foreground">
            Or drag files here. Up to 50 at a time, 20 MB each. Large photos are made smaller
            automatically.
          </p>
        </div>
      ) : null}

      <UploadQueue items={uploads} onClear={clearFinished} />

      <MediaFilters
        filters={browser.filters}
        onChange={browser.update}
        missingAltCount={missingAltCount}
        idPrefix="library"
      />

      <div aria-busy={browser.loading} aria-live="polite">
        {browser.error ? (
          <p className="text-sm text-destructive">{browser.error}</p>
        ) : state && state.items.length === 0 ? (
          <EmptyState
            icon={ImageIcon}
            title={
              browser.filters.q || browser.filters.missingAlt ? 'Nothing matches' : 'No files yet'
            }
            description={
              browser.filters.q || browser.filters.missingAlt
                ? 'Try a different search, or clear the filters.'
                : 'Photos and PDFs you upload appear here, ready to use on any page.'
            }
          />
        ) : state ? (
          <>
            <p className="mb-3 text-sm text-muted-foreground">
              {state.total} {state.total === 1 ? 'file' : 'files'}
            </p>
            <MediaGrid
              items={state.items}
              onOpen={(item) => setOpen(state.items.find((i) => i.id === item.id) ?? null)}
            />
          </>
        ) : null}
      </div>

      {state && state.pages > 1 ? (
        <nav aria-label="Pages of files" className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            disabled={browser.filters.page <= 1}
            onClick={() => browser.update({ page: browser.filters.page - 1 })}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {browser.filters.page} of {state.pages}
          </span>
          <Button
            variant="outline"
            disabled={browser.filters.page >= state.pages}
            onClick={() => browser.update({ page: browser.filters.page + 1 })}
          >
            Next
          </Button>
        </nav>
      ) : null}

      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent
          side="right"
          closeLabel="Close details"
          className="w-full overflow-y-auto sm:max-w-md"
        >
          {open ? (
            <>
              <SheetTitle className="pr-10 text-lg font-semibold break-words">
                {open.filename}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Details, description and use of this file
              </SheetDescription>
              <div className="mt-4">
                <MediaDetails
                  key={`${open.id}-${open.version}`}
                  item={open}
                  can={can}
                  onChanged={(item) => {
                    setOpen(item);
                    browser.replaceItem(item);
                  }}
                  onRemoved={(id) => {
                    setOpen(null);
                    browser.removeItem(id);
                  }}
                />
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
