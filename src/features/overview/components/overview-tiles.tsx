import Link from 'next/link';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { formatDateTime } from '@/lib/dates/zoned';
import { cn } from '@/lib/utils';
import type { ActivityEntry, Tile } from '../tiles';

const TONE: Record<Tile['tone'], string> = {
  attention: 'border-l-4 border-l-primary',
  warning: 'border-l-4 border-l-warning',
  neutral: '',
};

/** Actionable tiles first (MP §5.10), then counts, then recent activity. */
export function OverviewTiles({
  tiles,
  activity,
  timezone,
}: {
  tiles: Tile[];
  activity: ActivityEntry[] | null;
  timezone: string;
}) {
  const actionable = tiles.filter((t) => t.tone !== 'neutral' || t.items.length > 0);
  const counts = tiles.filter((t) => !actionable.includes(t));
  return (
    <div className="space-y-8">
      {actionable.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="All caught up"
          description="Nothing needs your attention right now."
        />
      ) : (
        <section aria-labelledby="needs-attention" className="space-y-3">
          <h2 id="needs-attention" className="text-lg font-semibold">
            Needs attention
          </h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {actionable.map((tile) => (
              <li key={tile.key} className={cn('rounded-lg border bg-card p-5', TONE[tile.tone])}>
                <TileBody tile={tile} timezone={timezone} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {counts.length > 0 ? (
        <section aria-labelledby="at-a-glance" className="space-y-3">
          <h2 id="at-a-glance" className="text-lg font-semibold">
            At a glance
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {counts.map((tile) => (
              <li key={tile.key} className="rounded-lg border bg-card p-5">
                <TileBody tile={tile} timezone={timezone} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activity ? (
        <section aria-labelledby="recent-activity" className="space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="recent-activity" className="text-lg font-semibold">
              Recent changes
            </h2>
            <Link
              href="/admin/activity"
              className="text-sm font-medium underline underline-offset-4"
            >
              Full activity log
            </Link>
          </div>
          {activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has changed yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {activity.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:gap-4">
                  <span className="text-sm text-muted-foreground sm:w-44 sm:shrink-0">
                    {formatDateTime(entry.at, timezone)}
                  </span>
                  <span className="text-sm">
                    <span className="font-medium">{entry.who}</span> · {entry.summary}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

function TileBody({ tile, timezone }: { tile: Tile; timezone: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{tile.title}</h3>
        {tile.tone === 'warning' ? (
          <AlertTriangle className="size-5 shrink-0 text-warning" aria-hidden="true" />
        ) : null}
      </div>
      {tile.value !== null ? (
        <p className="text-3xl font-semibold tabular-nums">{tile.value}</p>
      ) : null}
      <p className="text-sm text-muted-foreground">{tile.description}</p>
      {tile.items.length > 0 ? (
        <ul className="space-y-1 pt-1 text-sm">
          {tile.items.map((item) => (
            <li key={`${item.href}-${item.meta ?? ''}`}>
              <Link href={item.href} className="font-medium underline underline-offset-4">
                {item.label}
              </Link>
              {item.meta ? (
                <span className="text-muted-foreground">
                  {' '}
                  ·{' '}
                  {/^\d{4}-\d{2}-\d{2}T/.test(item.meta)
                    ? formatDateTime(item.meta, timezone)
                    : item.meta}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {tile.href && tile.linkLabel ? (
        <Link
          href={tile.href}
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          {tile.linkLabel}
        </Link>
      ) : null}
    </div>
  );
}
