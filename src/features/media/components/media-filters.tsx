'use client';
import { Search } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { BrowserFilters } from './use-media-browser';

const KINDS: { value: BrowserFilters['kind']; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'image', label: 'Photos' },
  { value: 'document', label: 'PDFs' },
];

export function MediaFilters({
  filters,
  onChange,
  showKinds = true,
  missingAltCount,
  idPrefix,
}: {
  filters: BrowserFilters;
  onChange: (patch: Partial<BrowserFilters>) => void;
  showKinds?: boolean;
  missingAltCount?: number;
  idPrefix: string;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <div className="relative sm:w-72">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search by file name, description or caption"
          placeholder="Search files"
          value={filters.q}
          onChange={(e) => onChange({ q: e.target.value })}
          className="pl-9"
        />
      </div>
      {showKinds ? (
        <div role="group" aria-label="Show" className="flex gap-1">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              aria-pressed={filters.kind === k.value}
              onClick={() => onChange({ kind: k.value })}
              className={cn(
                'min-h-10 rounded-full border px-4 text-sm font-medium',
                filters.kind === k.value
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-card hover:bg-accent',
              )}
            >
              {k.label}
            </button>
          ))}
        </div>
      ) : null}
      <label
        htmlFor={`${idPrefix}-missing`}
        className="inline-flex min-h-10 items-center gap-2 text-sm"
      >
        <Checkbox
          id={`${idPrefix}-missing`}
          checked={filters.missingAlt}
          onChange={(e) => onChange({ missingAlt: e.target.checked })}
        />
        Photos without a description{missingAltCount !== undefined ? ` (${missingAltCount})` : ''}
      </label>
    </div>
  );
}
