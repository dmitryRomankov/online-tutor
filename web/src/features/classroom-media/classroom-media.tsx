'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { lessonErrorMessage, sessionVersionsApi } from '@/features/lessons/api';
import { useLessonSession } from '@/features/lessons/useLessonSession';

const LiveCall = dynamic(() => import('./live-call').then((module) => module.LiveCall), {
  ssr: false,
  loading: () => <p role="status">Loading call…</p>,
});

type ClassroomMediaProps = {
  id: string;
};

export function ClassroomMedia({ id }: ClassroomMediaProps) {
  const [credentials, setCredentials] = useState<{ serverUrl: string; token: string }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  const request = useRef<AbortController | undefined>(undefined);

  useEffect(() => () => request.current?.abort(), []);
  useLessonSession(error);

  async function join() {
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
    setError('The call disconnected. Rejoin audio and video to try again.');
  }

  return (
    <section
      aria-label="Classroom call"
      className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6"
    >
      <h2 className="text-lg font-semibold">Audio and video</h2>
      {error != null && (
        <p role="alert" className="text-sm text-destructive">
          {typeof error === 'string' ? error : lessonErrorMessage(error)}
        </p>
      )}
      {credentials ? (
        <LiveCall
          {...credentials}
          onLeave={() => {
            setCredentials(undefined);
            setError(undefined);
          }}
          onFailure={callFailed}
        />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Your camera and microphone start off.</p>
          <Button className="min-h-11 phone:w-full" disabled={pending} onClick={() => void join()}>
            {pending ? 'Joining call…' : error ? 'Retry call' : 'Join call'}
          </Button>
        </>
      )}
    </section>
  );
}
