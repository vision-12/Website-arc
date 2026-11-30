'use client';
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { STAGE_LABEL, type UploadItem } from './use-media-upload';

/** Per-file progress, announced politely (MP §11: show save state). */
export function UploadQueue({
  items,
  onClear,
}: {
  items: readonly UploadItem[];
  onClear: () => void;
}) {
  if (items.length === 0) return null;
  const busy = items.some((i) => i.stage !== 'done' && i.stage !== 'error');
  return (
    <section aria-label="Uploads" className="rounded-lg border bg-card p-3">
      <ul className="space-y-2" role="status" aria-live="polite">
        {items.map((item) => (
          <li key={item.key} className="flex items-start gap-2 text-sm">
            {item.stage === 'done' ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            ) : item.stage === 'error' ? (
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            ) : (
              <Loader2
                className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{item.name}</span>
              <span
                className={item.stage === 'error' ? 'text-destructive' : 'text-muted-foreground'}
              >
                {item.error ?? STAGE_LABEL[item.stage]}
                {item.needsDescription ? ' — add a description before using it on a page.' : ''}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {!busy ? (
        <Button variant="ghost" size="sm" className="mt-2" onClick={onClear}>
          Clear list
        </Button>
      ) : null}
    </section>
  );
}
