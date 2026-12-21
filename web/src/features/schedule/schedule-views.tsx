'use client';

import Link from 'next/link';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ClassroomMedia } from '@/features/classroom-media/classroom-media';
import { DeviceCheck } from '@/features/classroom-media/device-check';
import { scheduleErrorMessage } from './api';
import { useClassroomState } from '@/features/classroom/useClassroomState';
import { useAuth } from '@/features/auth/auth-provider';
import { ClassroomRecovery } from '@/features/classroom/classroom-recovery';
import { StudentLiveAnswers } from '@/features/classroom/student-live-answers';
import type { Booking } from './api';
import { useBooking, useSchedule } from './schedule-queries';
import { SessionLoading } from './session-loading';
import { bookingTime, viewerZone } from './time';
import { ArrowLeft, CalendarDays, CircleCheck, CirclePlay, CircleX } from 'lucide-react';

const noSubscription = () => () => {};
const scheduleCard = 'min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6';
const scheduleGrid = 'grid gap-3 lg:grid-cols-2';

const bookingStatuses = {
  scheduled: { label: 'Scheduled', Icon: CalendarDays, variant: 'outline' },
  active: { label: 'In progress', Icon: CirclePlay, variant: 'success' },
  ended: { label: 'Completed', Icon: CircleCheck, variant: 'secondary' },
  cancelled: { label: 'Cancelled', Icon: CircleX, variant: 'destructive' },
} satisfies Record<
  Booking['state'],
  { label: string; Icon: typeof CalendarDays; variant: ComponentProps<typeof Badge>['variant'] }
>;

function BookingStatus({ state }: Pick<Booking, 'state'>) {
  const { label, Icon, variant } = bookingStatuses[state];
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}

function BookingDetails({
  booking,
}: {
  booking: Pick<Booking, 'title' | 'participantName' | 'scheduledStart' | 'durationMinutes'>;
}) {
  const zone = useSyncExternalStore(noSubscription, viewerZone, () => 'UTC');
  return (
    <>
      <p className="wrap-anywhere text-base font-medium">{booking.title}</p>
      <p className="wrap-anywhere text-sm text-muted-foreground">{booking.participantName}</p>
      <p className="text-sm">
        <time dateTime={booking.scheduledStart}>
          {bookingTime(booking.scheduledStart, booking.durationMinutes, zone)}
        </time>
      </p>
      <p className="text-sm text-muted-foreground">{zone}</p>
    </>
  );
}

function BookingError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="space-y-3">
      <p role="alert" className="text-sm text-destructive">
        {scheduleErrorMessage(error)}
      </p>
      <Button variant="outline" className="min-h-11" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

export function ScheduleDashboard({ role }: { role: 'TUTOR' | 'STUDENT' }) {
  const query = useSchedule();
  const tutor = role === 'TUTOR';
  return (
    <section aria-labelledby="schedule-title" className="my-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 phone:items-stretch phone:flex-col">
        <h2 id="schedule-title" className="text-xl font-semibold">
          Lesson schedule
        </h2>
        {tutor && (
          <Button asChild className="min-h-11">
            <Link href="/tutor/sessions/new">Schedule lesson</Link>
          </Button>
        )}
      </div>
      {query.isPending && (
        <div role="status">
          <span className="sr-only">Loading schedule...</span>
          <div aria-hidden="true" className={scheduleGrid}>
            {[1].map((row) => (
              <div key={row} className={scheduleCard}>
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-6 w-40 max-w-full" />
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-5 w-48 max-w-full" />
                <Skeleton className="h-5 w-24" />
                <Skeleton className={tutor ? 'h-11 w-28 phone:w-full' : 'h-11 w-16 phone:w-full'} />
              </div>
            ))}
          </div>
        </div>
      )}
      {query.error && <BookingError error={query.error} retry={() => void query.refetch()} />}
      {query.data?.sessions.length === 0 && (
        <p className="text-sm text-muted-foreground">No scheduled lessons yet.</p>
      )}
      <ul className={scheduleGrid}>
        {query.data?.sessions.map((booking) => (
          <li key={booking.id} className={scheduleCard}>
            <BookingStatus state={booking.state} />
            <BookingDetails booking={booking} />
            {tutor ? (
              <Button asChild variant="outline" className="min-h-11 phone:w-full">
                <Link href={`/tutor/sessions/${booking.id}/booking`}>View booking</Link>
              </Button>
            ) : booking.canJoin ? (
              <Button asChild className="min-h-11 phone:w-full">
                <Link href={`/student/sessions/${booking.id}`}>Join</Link>
              </Button>
            ) : (
              <>
                <p id={`join-${booking.id}`} className="text-sm text-muted-foreground">
                  {booking.canPrepare
                    ? 'Join opens when your tutor starts the lesson or when the scheduled time arrives.'
                    : 'Entry is unavailable.'}
                </p>
                <Button
                  className="min-h-11 phone:w-full"
                  disabled
                  aria-describedby={`join-${booking.id}`}
                >
                  Join
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BookingScreen({ id }: { id: string }) {
  const query = useBooking(id);
  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <BackToDashboard role="tutor" />
      <h1 className="text-3xl font-semibold tracking-tight phone:text-2xl">Scheduled session</h1>
      {query.isPending && <SessionLoading />}
      {query.error ? (
        <BookingError error={query.error} retry={() => void query.refetch()} />
      ) : (
        query.data && (
          <div className={scheduleCard}>
            <BookingStatus state={query.data.state} />
            <BookingDetails booking={query.data} />
            {query.data.canPrepare && (
              <Button asChild className="min-h-11 phone:w-full">
                <Link href={`/tutor/sessions/${id}`}>Prepare classroom</Link>
              </Button>
            )}
          </div>
        )
      )}
    </section>
  );
}

function BackToDashboard({ role }: { role: 'student' | 'tutor' }) {
  return (
    <Button asChild variant="link" className="min-h-11 px-0">
      <Link href={`/${role}`}>
        <ArrowLeft data-icon="inline-start" aria-hidden="true" />
        Back to dashboard
      </Link>
    </Button>
  );
}

export function StudentClassroom({ id }: { id: string }) {
  const { user } = useAuth();
  const { session, loading, error, recovering, online, refresh, sync } = useClassroomState(id);
  const activeItem = session?.items.find((item) => item.active);
  const title = session
    ? {
        scheduled: 'Waiting room',
        active: 'Active classroom',
        ended: 'Session record',
        cancelled: 'Session status',
      }[session.state]
    : 'Session status';
  const summary = session && (
    <>
      <h2 className="text-lg font-semibold" role="status">
        {
          {
            scheduled: 'Waiting for your tutor',
            active: activeItem ? 'Lesson in progress' : 'Your tutor is choosing an activity',
            ended: 'Lesson ended',
            cancelled: 'Cancelled',
          }[session.state]
        }
      </h2>
      <BookingDetails booking={session} />
      {session.state === 'scheduled' && (
        <p className="text-sm text-muted-foreground">
          The lesson will begin when your tutor selects Start lesson.
        </p>
      )}
      {session.state === 'active' && !activeItem && (
        <p className="text-sm text-muted-foreground">
          Activities will appear here when your tutor shares them.
        </p>
      )}
      {session.state === 'ended' && (
        <p className="text-sm text-muted-foreground">
          The classroom is closed. Confirmed work is preserved.
        </p>
      )}
    </>
  );

  const activity =
    user && session ? (
      <StudentLiveAnswers
        key={`${user.id}:${id}`}
        accountId={user.id}
        session={session}
        connected={online && !recovering}
        sync={sync}
      />
    ) : null;

  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <BackToDashboard role="student" />
      <h1 className="text-3xl font-semibold tracking-tight phone:text-2xl">{title}</h1>
      {loading && <SessionLoading />}
      {error && !session && <BookingError error={error} retry={refresh} />}
      {recovering && <ClassroomRecovery online={online} refresh={refresh} />}
      {session && (
        <>
          <div className={scheduleCard}>
            {session.state === 'active' ? (
              <ClassroomMedia
                id={id}
                blocked={recovering}
                onReconnect={refresh}
                activity={activity}
              >
                {summary}
              </ClassroomMedia>
            ) : (
              summary
            )}
          </div>
          {session.state === 'scheduled' && <DeviceCheck />}
          {session.state !== 'active' && activity}
        </>
      )}
    </section>
  );
}
