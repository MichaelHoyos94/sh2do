import * as SwitchPrimitive from '@radix-ui/react-switch';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    // La pista mide 44 px de alto y 56 de ancho para un área táctil adecuada.
    <SwitchPrimitive.Root
      className={cn(
        'inline-flex h-11 w-14 shrink-0 cursor-pointer items-center rounded-full border border-input bg-muted p-1 transition-colors data-[state=checked]:border-primary data-[state=checked]:bg-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-8 rounded-full bg-card shadow-sm ring-1 ring-input transition-transform data-[state=checked]:translate-x-3.5" />
    </SwitchPrimitive.Root>
  );
}
