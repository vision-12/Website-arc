import { CheckCircle2, CircleDot, CloudOff, Loader2 } from 'lucide-react';
import { t } from '@/lib/i18n/t';
import { cn } from '@/lib/utils';

export type SaveState = 'saved' | 'pending' | 'saving' | 'unsaved';

const ICONS = {
  saved: CheckCircle2,
  pending: CircleDot,
  saving: Loader2,
  unsaved: CloudOff,
} as const;

/**
 * The save states every admin form shows (MP §11): saved, changes waiting for autosave, saving,
 * and failed. Announced politely to screen readers.
 */
export function SaveStateIndicator({ state, className }: { state: SaveState; className?: string }) {
  const Icon = ICONS[state];
  return (
    <p
      role="status"
      aria-live="polite"
      data-state={state}
      className={cn(
        'inline-flex items-center gap-1.5 text-sm',
        state === 'unsaved' ? 'font-medium text-destructive' : 'text-muted-foreground',
        className,
      )}
    >
      <Icon className={cn('size-4', state === 'saving' && 'animate-spin')} aria-hidden="true" />
      {t(`saveState.${state}`)}
    </p>
  );
}
