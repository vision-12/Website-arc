'use client';
import { AlertTriangle, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface GridItem {
  id: string;
  kind: 'image' | 'document';
  url: string;
  alt: string;
  filename: string;
}

/**
 * Thumbnails of media items as a grid of buttons. Photos without a description are flagged
 * (MP §5.9: alt text is required before a photo can be used).
 */
export function MediaGrid({
  items,
  selectedId,
  onOpen,
  labelFor = (item) =>
    item.kind === 'image' ? `Photo: ${item.alt || item.filename}` : `PDF: ${item.filename}`,
}: {
  items: readonly GridItem[];
  selectedId?: string | null;
  onOpen: (item: GridItem) => void;
  labelFor?: (item: GridItem) => string;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
      {items.map((item) => {
        const missingAlt = item.kind === 'image' && !item.alt.trim();
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onOpen(item)}
              aria-pressed={selectedId === undefined ? undefined : selectedId === item.id}
              aria-label={`${labelFor(item)}${missingAlt ? ' (needs a description)' : ''}`}
              className={cn(
                'group relative flex w-full flex-col overflow-hidden rounded-lg border bg-card text-left transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring',
                selectedId === item.id && 'ring-2 ring-ring',
              )}
            >
              <span className="flex aspect-[4/3] w-full items-center justify-center bg-muted">
                {item.kind === 'image' ? (
                  // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of an already-processed file
                  <img
                    src={item.url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                  />
                ) : (
                  <FileText className="size-10 text-muted-foreground" aria-hidden="true" />
                )}
              </span>
              <span className="truncate px-2 py-1.5 text-xs text-muted-foreground">
                {item.filename}
              </span>
              {missingAlt ? (
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-warning px-2 py-0.5 text-xs font-medium text-white">
                  <AlertTriangle className="size-3" aria-hidden="true" />
                  Needs a description
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
