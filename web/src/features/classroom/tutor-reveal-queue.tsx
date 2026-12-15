'use client';

import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useScheduleAuth } from '@/features/schedule/schedule-queries';
import { ScheduleApiError } from '@/features/schedule/api';
import { classroomErrorMessage, selectClassroomItem } from './classroom-api';
import type { ClassroomSnapshot } from './classroom-api';

type Props = {
  session: ClassroomSnapshot;
  blocked: boolean;
  sync: () => Promise<unknown>;
};

export function TutorRevealQueue({ session, blocked, sync }: Props) {
  const selection = useMutation({
    mutationFn: async (itemId: string) => {
      await selectClassroomItem(session.id, itemId, session.activationRevision);
    },
    onSuccess: () => sync(),
    onError: (error) => {
      if (error instanceof ScheduleApiError && error.status === 409) return sync();
    },
    retry: false,
  });

  useScheduleAuth(selection.error);

  return (
    <section
      aria-labelledby="lesson-items-heading"
      className="space-y-3 rounded-2xl border border-input bg-card p-4 sm:p-6"
    >
      <h2 id="lesson-items-heading" className="text-lg font-semibold">
        Lesson items
      </h2>
      {selection.error && (
        <p role="alert" className="text-sm text-destructive">
          {classroomErrorMessage(selection.error)}
        </p>
      )}
      {session.queue?.some((item) => item.active && item.kind === 'task') && (
        <p className="text-sm text-muted-foreground">
          Switching activities closes the current answer fields. Changes still saving may be left as
          drafts.
        </p>
      )}
      <ol className="space-y-2">
        {session.queue?.map((item) => (
          <li
            key={item.id}
            aria-current={item.active ? 'true' : undefined}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 phone:items-stretch ${item.active ? 'border-info bg-info-surface' : 'border-input'}`}
          >
            <div className="min-w-0 flex-1 phone:basis-full">
              <p className="wrap-anywhere font-medium">{item.title}</p>
              <p className="text-sm capitalize text-muted-foreground">{item.kind}</p>
            </div>
            {item.active ? (
              <span className="text-sm font-semibold text-info">Active</span>
            ) : (
              <Button
                type="button"
                variant={item.revealed ? 'outline' : 'default'}
                className="min-h-11 phone:w-full"
                disabled={blocked || selection.isPending}
                onClick={() => selection.mutate(item.id)}
              >
                {selection.isPending && selection.variables === item.id
                  ? 'Switching...'
                  : item.revealed
                    ? 'Switch to'
                    : 'Reveal'}
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
