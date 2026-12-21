'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { ArrowLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ClassroomMedia } from '@/features/classroom-media/classroom-media';
import { DeviceCheck } from '@/features/classroom-media/device-check';
import { classroomErrorMessage } from '@/features/classroom/classroom-api';
import { TutorFeedback } from '@/features/classroom/tutor-feedback';
import {
  TutorStudentPresence,
  TutorTaskProgress,
} from '@/features/classroom/tutor-classroom-status';
import { TutorRevealQueue } from '@/features/classroom/tutor-reveal-queue';
import { ClassroomRecovery, RestoredContent } from '@/features/classroom/classroom-recovery';
import { lessonErrorMessage } from './api';
import { SessionLoading } from '@/features/schedule/session-loading';
import { useSessionLifecycle } from './useSessionLifecycle';

export function SessionPreparation({ id }: { id: string }) {
  const { classroom, transition, cleanupPending: pendingMediaCleanup } = useSessionLifecycle(id);
  const { session, error, loading, recovering, online, refresh, sync } = classroom;
  const [confirmingEnd, setConfirmingEnd] = useState(false);

  if (loading)
    return (
      <div className="mx-auto max-w-4xl">
        <SessionLoading showHeading />
      </div>
    );
  if (!session)
    return (
      <div className="space-y-3">
        <p role="alert" className="text-destructive">
          {classroomErrorMessage(error)}
        </p>
        <Button variant="outline" onClick={refresh}>
          Try again
        </Button>
      </div>
    );

  const { state, version } = session;
  const controlsPaused = recovering;
  const scheduled = state === 'scheduled';
  const active = state === 'active';
  const showConfirmation = active && confirmingEnd;
  const cleanupPending = state === 'ended' && pendingMediaCleanup;
  const title = {
    scheduled: 'Classroom preparation',
    active: 'Active classroom',
    ended: 'Session record',
    cancelled: 'Session cancelled',
  }[state];

  const summary = (
    <>
      <h2 className="text-lg font-semibold">
        {scheduled
          ? 'Lesson ready'
          : state === 'cancelled'
            ? 'Booking cancelled'
            : 'Preserved lesson'}
      </h2>
      {active && (
        <TutorStudentPresence
          key={id}
          name={session.participantName}
          presence={recovering ? undefined : session.studentPresence}
        />
      )}
      {version ? (
        <>
          <p className="wrap-anywhere">{version.title}</p>
          <p className="text-sm text-muted-foreground" role="status">
            {scheduled ? 'Latest prepared lesson' : 'Locked lesson'} v{version.number}
            {' · '}
            {version.activityCount ?? 0} {version.activityCount === 1 ? 'activity' : 'activities'}
          </p>
        </>
      ) : (
        scheduled && <p>Save a lesson version before starting the session.</p>
      )}
      {scheduled && (
        <p className="text-sm text-muted-foreground">
          Starting preserves this session’s lesson version.
        </p>
      )}
      {state === 'ended' && (
        <p className="text-sm text-muted-foreground">Completed session content is read-only.</p>
      )}
      {transition.error && (scheduled || cleanupPending) && (
        <p role="alert" className="text-sm text-destructive">
          {lessonErrorMessage(transition.error)}
        </p>
      )}
      {cleanupPending && (
        <div className="space-y-3">
          <p role="status" className="text-sm">
            The lesson ended, but the call could not be closed. Retry to disconnect it.
          </p>
          <Button
            variant="outline"
            className="min-h-11 phone:w-full"
            disabled={controlsPaused || transition.isPending}
            onClick={() => transition.mutate('end')}
          >
            {transition.isPending ? 'Closing call…' : 'Retry closing call'}
          </Button>
        </div>
      )}
      {scheduled && (
        <Button
          className="min-h-11 phone:w-full"
          disabled={!version || controlsPaused || transition.isPending}
          onClick={() => transition.mutate('start')}
        >
          {transition.isPending ? 'Starting…' : 'Start lesson'}
        </Button>
      )}
    </>
  );
  function changeEndConfirmation(open: boolean) {
    if (transition.isPending) return;
    transition.reset();
    setConfirmingEnd(open);
  }

  const endLesson = (
    <AlertDialog open={showConfirmation} onOpenChange={changeEndConfirmation}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" className="min-h-11" disabled={controlsPaused}>
          End lesson
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>End this lesson?</AlertDialogTitle>
          <AlertDialogDescription>
            Both participants will leave the live classroom. Confirmed work is preserved.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-sm text-muted-foreground">Changes that are still saving may be lost.</p>
        {transition.error && (
          <p role="alert" className="text-sm text-destructive">
            {lessonErrorMessage(transition.error)}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={transition.isPending} className="min-h-11">
            Keep teaching
          </AlertDialogCancel>
          <Button
            variant="destructive"
            className="min-h-11"
            disabled={controlsPaused || transition.isPending}
            onClick={() => transition.mutate('end')}
          >
            {transition.isPending ? 'Ending…' : 'End lesson'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const activity = (
    <>
      {active && session.queue && (
        <TutorRevealQueue
          session={session}
          blocked={controlsPaused || showConfirmation}
          sync={sync}
        />
      )}
      <RestoredContent
        session={session}
        renderProgress={(item) =>
          active && session.taskProgress?.itemId === item.id ? (
            <TutorTaskProgress progress={session.taskProgress} stale={recovering} />
          ) : null
        }
        renderTutorFeedback={(item) => (
          <TutorFeedback
            key={`${item.id}:${session.activationRevision}`}
            sessionId={id}
            item={item}
            activationRevision={session.activationRevision}
            blocked={controlsPaused || showConfirmation}
            sync={sync}
          />
        )}
      />
    </>
  );

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <Button asChild variant="link" className="min-h-11 px-0">
        <Link href="/tutor">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to dashboard
        </Link>
      </Button>
      <h1 className="text-3xl font-semibold tracking-tight phone:text-2xl">{title}</h1>
      {recovering && <ClassroomRecovery online={online} refresh={refresh} />}
      <div className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
        {active ? (
          <ClassroomMedia
            id={id}
            blocked={controlsPaused}
            onReconnect={refresh}
            actions={endLesson}
            activity={activity}
          >
            {summary}
          </ClassroomMedia>
        ) : (
          summary
        )}
      </div>
      {scheduled && <DeviceCheck />}
      {!active && activity}
    </section>
  );
}
