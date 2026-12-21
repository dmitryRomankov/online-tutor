'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { lessonErrorMessage, sessionVersionsApi } from '@/features/lessons/api';
import { useLessonSession } from '@/features/lessons/useLessonSession';

const LiveCall = dynamic(() => import('./live-call').then((module) => module.LiveCall), {
  ssr: false,
  loading: () => <p role="status">Loading call...</p>,
});

type ClassroomMediaProps = {
  id: string;
  blocked: boolean;
  onReconnect: () => void;
  children: ReactNode;
  actions?: ReactNode;
  activity?: ReactNode;
};

export function ClassroomMedia({
  id,
  blocked,
  onReconnect,
  children,
  actions,
  activity,
}: ClassroomMediaProps) {
  const privacyHint = useId();
  const [credentials, setCredentials] = useState<{ serverUrl: string; token: string }>();
  const [dropped, setDropped] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const request = useRef<AbortController | undefined>(undefined);

  useEffect(() => () => request.current?.abort(), []);
  useLessonSession(error);

  async function join() {
    if (blocked) return;
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setError(undefined);
    setPending(true);
    try {
      const result = await sessionVersionsApi.mediaCredentials(id, controller.signal);
      if (!controller.signal.aborted) setCredentials(result);
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function callFailed() {
    setCredentials(undefined);
    setDropped(true);
    onReconnect();
    setError('The call disconnected. Rejoin audio and video to try again.');
  }

  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,1fr)_min(45%,22.5rem)]">
      <div className="min-w-0 space-y-3">
        {children}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {actions}
          {!credentials && (
            <>
              <p id={privacyHint} className="sr-only">
                Your camera and microphone start off.
              </p>
              <Button
                className="min-h-11"
                aria-describedby={privacyHint}
                disabled={pending || blocked}
                onClick={() => void join()}
              >
                {pending
                  ? 'Joining call...'
                  : dropped
                    ? 'Rejoin call'
                    : error
                      ? 'Retry call'
                      : 'Join call'}
              </Button>
            </>
          )}
        </div>
        {error != null && (
          <p role="alert" className="text-sm text-destructive">
            {typeof error === 'string' ? error : lessonErrorMessage(error)}
          </p>
        )}
      </div>
      {credentials ? (
        <section
          aria-label="Classroom call"
          className="sticky top-4 z-20 min-w-0 self-start rounded-xl bg-background md:col-start-2 md:row-start-1 md:row-span-2"
        >
          <LiveCall
            {...credentials}
            onLeave={() => {
              setCredentials(undefined);
              setDropped(false);
              setError(undefined);
            }}
            onFailure={callFailed}
            onReconnect={onReconnect}
          />
        </section>
      ) : (
        <div
          data-slot="call-placeholder"
          className="hidden aspect-video place-items-center rounded-xl border bg-muted text-sm text-muted-foreground md:grid"
        >
          Audio and video
        </div>
      )}
      {activity && <div className="min-w-0 space-y-4 md:col-span-2">{activity}</div>}
    </div>
  );
}
