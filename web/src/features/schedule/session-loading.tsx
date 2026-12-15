import { Skeleton } from '@/components/ui/skeleton';

export function SessionLoading({ showHeading = false }: { showHeading?: boolean }) {
  return (
    <div role="status">
      <span className="sr-only">Loading session...</span>
      <div aria-hidden="true" className="flex flex-col gap-5">
        {showHeading && <Skeleton className="h-8 w-48 max-w-full sm:h-9" />}
        <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-5 w-32 max-w-full" />
          <Skeleton className="h-5 w-48 max-w-full" />
          <Skeleton className="h-5 w-24 max-w-full" />
          <Skeleton className="h-11 w-36 max-w-full phone:w-full" />
        </div>
      </div>
    </div>
  );
}
