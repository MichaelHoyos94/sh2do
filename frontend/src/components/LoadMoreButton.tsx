import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';

type Pageable = Pick<
  UseInfiniteQueryResult,
  'hasNextPage' | 'isFetchingNextPage' | 'fetchNextPage'
>;

/** "Ver más" de una lista paginada por cursor; no se muestra si no hay otra página. */
export function LoadMoreButton({ query }: { query: Pageable }) {
  if (!query.hasNextPage) return null;
  return (
    <Button
      type="button"
      variant="outline"
      // aria-disabled y no disabled: así el botón conserva el foco mientras carga (WCAG 2.4.3).
      aria-disabled={query.isFetchingNextPage}
      onClick={() => {
        if (!query.isFetchingNextPage) void query.fetchNextPage();
      }}
    >
      Ver más
    </Button>
  );
}
