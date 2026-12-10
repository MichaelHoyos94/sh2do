import type { ReactNode } from 'react';

export const Empty = ({ children }: { children: string }) => (
  <span className="text-muted-foreground">{children}</span>
);

/** Par término/descripción para un `dl`. */
export function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-sm font-medium text-muted-foreground">{term}</dt>
      <dd className="whitespace-pre-wrap break-words">{children}</dd>
    </>
  );
}
