'use client';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatDateTime } from '@/lib/dates/zoned';

/**
 * Optimistic-concurrency conflict (spec D3, ADR-005): someone saved a newer version while this
 * editor had changes to the same fields. Plain choices, named consequences (MP §11).
 */
export function ConflictDialog({
  open,
  noun,
  byName,
  at,
  fields,
  timezone,
  busy,
  onUseTheirs,
  onKeepMine,
  onCancel,
}: {
  open: boolean;
  noun: string;
  byName: string | null;
  at: string | null;
  fields: string[];
  timezone: string;
  busy: boolean;
  onUseTheirs: () => void;
  onKeepMine: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Someone else changed this {noun}</DialogTitle>
          <DialogDescription>
            {byName ?? 'Another person'} saved a newer version
            {at ? ` at ${formatDateTime(at, timezone)}` : ''}. You both changed:{' '}
            <strong>{fields.join(', ')}</strong>.
          </DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            <strong className="text-foreground">Use their version</strong> shows what they saved.
            Your unsaved changes are dropped.
          </li>
          <li>
            <strong className="text-foreground">Keep mine</strong> saves your version over theirs.
          </li>
        </ul>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onUseTheirs}>
            Use their version
          </Button>
          <Button disabled={busy} onClick={onKeepMine}>
            Keep mine
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
