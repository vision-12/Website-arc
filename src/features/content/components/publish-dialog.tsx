'use client';
import { useState } from 'react';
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
import { formatDateTime, utcToZonedLocal, zonedLocalToUtc } from '@/lib/dates/zoned';

/**
 * "Publish to website": now, or at a time in the school's time zone (stored as UTC; spec §4.1
 * publish with publishAt). The cron publishes scheduled items within five minutes of the time.
 */
export function PublishDialog({
  open,
  onOpenChange,
  timezone,
  title,
  busy,
  onPublish,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  timezone: string;
  title: string;
  busy: boolean;
  onPublish: (publishAt?: string) => void;
}) {
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [local, setLocal] = useState(() =>
    utcToZonedLocal(new Date(Date.now() + 24 * 3600_000), timezone),
  );
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (when === 'now') {
      onPublish();
      return;
    }
    const utc = zonedLocalToUtc(local, timezone);
    if (!utc) {
      setError('Choose a date and time.');
      return;
    }
    if (utc.getTime() < Date.now() + 60_000) {
      setError('Choose a time in the future, or publish now.');
      return;
    }
    setError(null);
    onPublish(utc.toISOString());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel="Close">
        <DialogHeader>
          <DialogTitle>Publish “{title}” to the website</DialogTitle>
          <DialogDescription>Visitors will see it as soon as it’s published.</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-3">
          <legend className="sr-only">When to publish</legend>
          <label className="flex min-h-10 items-center gap-3">
            <input
              type="radio"
              name="publish-when"
              className="size-5 accent-[var(--primary)]"
              checked={when === 'now'}
              onChange={() => setWhen('now')}
            />
            Now
          </label>
          <label className="flex min-h-10 items-center gap-3">
            <input
              type="radio"
              name="publish-when"
              className="size-5 accent-[var(--primary)]"
              checked={when === 'later'}
              onChange={() => setWhen('later')}
            />
            At a date and time
          </label>
          {when === 'later' ? (
            <div className="space-y-1.5 pl-8">
              <Label htmlFor="publish-at">Date and time ({timezone.replace('_', ' ')})</Label>
              <Input
                id="publish-at"
                type="datetime-local"
                value={local}
                onChange={(e) => setLocal(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'publish-at-help publish-at-error' : 'publish-at-help'}
              />
              <p id="publish-at-help" className="text-xs text-muted-foreground">
                {zonedLocalToUtc(local, timezone)
                  ? `It will appear on ${formatDateTime(zonedLocalToUtc(local, timezone) ?? new Date(), timezone)}, within five minutes.`
                  : 'Pick a date and a time.'}
              </p>
              {error ? (
                <p id="publish-at-error" className="text-sm font-medium text-destructive">
                  {error}
                </p>
              ) : null}
            </div>
          ) : null}
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={confirm}>
            {busy ? 'Publishing…' : when === 'now' ? 'Publish now' : 'Schedule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
