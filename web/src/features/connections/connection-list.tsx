import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { Connection } from './api';
import { connectionError } from './api';

export function ConnectionList({
  rows,
  loading,
  error,
  retry,
  tutor,
}: {
  rows: Connection[] | undefined;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  tutor: boolean;
}) {
  if (loading)
    return (
      <div role="status">
        <span className="sr-only">Loading connections…</span>
        <div aria-hidden="true" className="flex items-center justify-between gap-3 py-4">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
    );
  if (error)
    return (
      <div role="alert" className="space-y-3 text-sm text-destructive">
        <p>{connectionError(error)}</p>
        <Button variant="outline" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  if (!rows?.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{tutor ? 'No students connected yet.' : 'No tutor connected yet.'}</EmptyTitle>
          <EmptyDescription>
            {tutor
              ? 'Share an invitation to get started.'
              : 'Ask your tutor for an invitation link.'}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ul
      className="divide-y divide-border"
      aria-label={tutor ? 'Connected students' : 'Connected tutor'}
    >
      {rows.map((row) => (
        <li key={row.id} className="flex min-w-0 items-center justify-between gap-3 py-4">
          <span className="break-words font-medium">
            {row.person.name} {row.person.lastname}
          </span>
          <span className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-800">
            Connected
          </span>
        </li>
      ))}
    </ul>
  );
}
