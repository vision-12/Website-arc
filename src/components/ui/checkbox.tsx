import { cn } from '@/lib/utils';

/** A native checkbox with a 24 px target (WCAG 2.5.8). Pair it with a <label>. */
export function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      data-slot="checkbox"
      className={cn(
        'size-5 shrink-0 rounded border-input accent-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
}
