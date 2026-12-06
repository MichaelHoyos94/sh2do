import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** `<select>` nativo con el mismo aspecto que `Input`: se acompaña siempre de su `Label`. */
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'min-h-11 w-full rounded-lg border border-input bg-card px-3 text-base text-foreground aria-[invalid=true]:border-destructive aria-[invalid=true]:border-2',
        className,
      )}
      {...props}
    />
  );
}
