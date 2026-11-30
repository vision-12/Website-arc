'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/toast';
import { useHydrated } from '@/hooks/use-hydrated';
import { formatDateTime } from '@/lib/dates/zoned';
import { purgeMedia, restoreMedia } from '@/features/media/actions';
import { purgePage, restorePage } from '@/features/pages/actions';
import type { TrashItem } from '../queries';

/** Trash (spec §5.4): restore anything; Super Administrators may delete permanently. */
export function TrashList({
  items,
  days,
  canPurge,
  timezone,
}: {
  items: TrashItem[];
  days: number;
  canPurge: boolean;
  timezone: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [purging, setPurging] = useState<TrashItem | null>(null);

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Trash2}
        title="Trash is empty"
        description={`Pages and files you remove stay here for ${days} days, so you can bring them back.`}
      />
    );
  }

  const restore = (item: TrashItem) =>
    start(async () => {
      let note: string | undefined;
      if (item.kind === 'page') {
        const result = await restorePage({ id: item.id, version: item.version });
        if (!result.ok) {
          toast.error(result.error.message);
          return;
        }
        if (result.data.addressChanged && result.data.path)
          note = `Its old address was taken, so it is now at ${result.data.path}.`;
      } else {
        const result = await restoreMedia({ id: item.id, version: item.version });
        if (!result.ok) {
          toast.error(result.error.message);
          return;
        }
      }
      toast.success('Restored', note);
      router.refresh();
    });

  return (
    <>
      <ul className="divide-y rounded-lg border bg-card" aria-busy={pending}>
        {items.map((item) => (
          <li
            key={`${item.kind}-${item.id}`}
            className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium break-words">{item.title}</p>
              <p className="text-sm text-muted-foreground">
                {item.detail} · removed {formatDateTime(item.deletedAt, timezone)}
                {item.deletedByName ? ` by ${item.deletedByName}` : ''}
              </p>
              <p className="text-xs text-muted-foreground">
                {item.daysLeft > 0
                  ? `Deleted for good in ${item.daysLeft} ${item.daysLeft === 1 ? 'day' : 'days'}`
                  : 'Deleted for good at the next clean-up'}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={!hydrated || pending}
                onClick={() => restore(item)}
              >
                Restore
              </Button>
              {canPurge ? (
                <Button
                  variant="ghost"
                  className="text-destructive"
                  disabled={!hydrated || pending}
                  onClick={() => setPurging(item)}
                >
                  Delete permanently
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <PurgeDialog
        item={purging}
        onClose={() => setPurging(null)}
        onDone={() => {
          setPurging(null);
          router.refresh();
        }}
      />
    </>
  );
}

function PurgeDialog({
  item,
  onClose,
  onDone,
}: {
  item: TrashItem | null;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel="Close">
        {item ? <PurgeForm item={item} onCancel={onClose} onDone={onDone} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PurgeForm({
  item,
  onCancel,
  onDone,
}: {
  item: TrashItem;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result =
            item.kind === 'page'
              ? await purgePage({ id: item.id, confirmTitle: typed.trim() })
              : await purgeMedia({ id: item.id, confirmTitle: typed.trim() });
          if (result.ok) {
            toast.success('Deleted permanently');
            onDone();
          } else {
            setError(result.error.fieldErrors?.confirmTitle?.[0] ?? result.error.message);
          }
        });
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle>Delete “{item.title}” permanently?</DialogTitle>
        <DialogDescription>
          This can’t be undone.{' '}
          {item.kind === 'media' ? 'The file is removed from storage too.' : ''}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="purge-confirm">Type the name to confirm: {item.title}</Label>
        <Input
          id="purge-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          {...(error ? { 'aria-describedby': 'purge-error' } : {})}
        />
        {error ? (
          <p id="purge-error" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="destructive"
          disabled={pending || typed.trim() !== item.title.trim()}
        >
          Delete permanently
        </Button>
      </DialogFooter>
    </form>
  );
}
