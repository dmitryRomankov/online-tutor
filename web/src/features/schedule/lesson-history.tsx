'use client';

import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/auth-provider';
import { readClassroom } from '@/features/classroom/classroom-api';
import { RestoredContent } from '@/features/classroom/classroom-recovery';
import { scheduleApi } from './api';
import { historyKey, useScheduleAuth } from './schedule-queries';
import { ArrowLeft } from 'lucide-react';

function dateTime(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function HistoryStatus({ state }: { state: 'ended' | 'cancelled' }) {
  return (
    <Badge variant={state === 'ended' ? 'secondary' : 'outline'}>
      {state === 'ended' ? 'Completed' : 'Cancelled'}
    </Badge>
  );
}

function LoadingHistory() {
  return (
    <div role="status" aria-label="Loading lesson history">
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

function HistoryError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p>Lesson history could not be loaded.</p>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

export function LessonHistory({ base }: { base: string }) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: historyKey(user?.id),
    queryFn: ({ signal }) => scheduleApi.history(signal),
    enabled: Boolean(user),
    retry: false,
  });
  useScheduleAuth(query.error);
  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5">
      <h1 className="text-3xl font-semibold tracking-tight phone:text-2xl">Lesson history</h1>
      {query.isPending && (
        <div role="status">
          <span className="sr-only">Loading lesson history...</span>
          <div aria-hidden="true" className="flex flex-col gap-3">
            {[1, 2].map((row) => (
              <div
                key={row}
                className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4"
              >
                <div className="flex w-full flex-wrap items-start justify-between gap-2">
                  <Skeleton className="h-6 w-40 max-w-full" />
                  <Skeleton className="h-5 w-20" />
                </div>
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-5 w-36" />
              </div>
            ))}
          </div>
        </div>
      )}
      {query.isError && <HistoryError retry={() => void query.refetch()} />}
      {query.isSuccess && query.data.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No past lessons yet.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      {query.data && query.data.length > 0 && (
        <ul className="flex flex-col gap-3">
          {query.data.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4"
            >
              <div className="flex w-full flex-wrap items-start justify-between gap-2">
                <Link
                  className="min-w-0 wrap-anywhere font-semibold underline"
                  href={`${base}/${entry.id}`}
                >
                  {entry.title}
                </Link>
                <HistoryStatus state={entry.state} />
              </div>
              <p className="wrap-anywhere text-sm text-muted-foreground">{entry.participantName}</p>
              <time className="text-sm text-muted-foreground" dateTime={entry.scheduledStart}>
                {dateTime(entry.scheduledStart)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SessionRecord({ id, base }: { id: string; base: string }) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [...historyKey(user?.id), id],
    queryFn: ({ signal }) => readClassroom(id, signal),
    enabled: Boolean(user),
    retry: false,
  });
  useScheduleAuth(query.data?.accessError ?? query.error);
  const session = query.data?.snapshot;
  const terminal =
    session?.state === 'ended' || session?.state === 'cancelled' ? session : undefined;
  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5">
      <Button asChild variant="link" className="self-start px-0">
        <Link href={base}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to history
        </Link>
      </Button>
      <h1 className="text-3xl font-semibold tracking-tight phone:text-2xl">Session record</h1>
      {query.isPending && <LoadingHistory />}
      {query.isError && <HistoryError retry={() => void query.refetch()} />}
      {query.data && !terminal && <p role="status">Past session unavailable.</p>}
      {terminal && (
        <>
          <div className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4">
            <h2 className="wrap-anywhere text-xl font-semibold">{terminal.title}</h2>
            <HistoryStatus state={terminal.state === 'ended' ? 'ended' : 'cancelled'} />
            <p className="wrap-anywhere">{terminal.participantName}</p>
            <time dateTime={terminal.scheduledStart}>{dateTime(terminal.scheduledStart)}</time>
          </div>
          {terminal.state === 'ended' &&
            (terminal.items.length ? (
              <RestoredContent session={terminal} />
            ) : (
              <p>No activities were shared in this lesson.</p>
            ))}
        </>
      )}
    </section>
  );
}
