'use client';

import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import { ScheduleApiError, scheduleApi } from './api';

const pollInterval = 15_000;
const classroomPollInterval = 2_000;
export const scheduleKey = (userId?: string) => ['schedule', userId] as const;

export const historyKey = (userId?: string) => ['lesson-history', userId] as const;

export function useScheduleAuth(error: unknown) {
  const { user, expire } = useAuth();

  useEffect(() => {
    if (user && error instanceof ScheduleApiError && error.status === 401) void expire();
  }, [user, expire, error]);
}

export function useSchedule() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: scheduleKey(user?.id),
    queryFn: ({ signal }) => scheduleApi.list(signal),
    enabled: Boolean(user),
    refetchInterval: (query) =>
      user?.role === 'STUDENT' &&
      query.state.data?.sessions.some(
        (session) => session.state === 'scheduled' && session.canPrepare && !session.canJoin
      )
        ? classroomPollInterval
        : pollInterval,
    retry: false,
  });
  const { data, refetch } = query;

  useEffect(() => {
    if (!data || user?.role !== 'STUDENT') return;

    const now = Date.parse(data.serverNow);
    const next = data.sessions.find(
      (session) =>
        session.canPrepare && !session.canJoin && Date.parse(session.scheduledStart) > now
    );
    if (!next) return;

    const delay = Date.parse(next.scheduledStart) - now;

    if (delay > pollInterval) return;

    const timeout = window.setTimeout(() => void refetch(), delay);
    return () => window.clearTimeout(timeout);
  }, [data, refetch, user?.role]);

  useScheduleAuth(query.error);

  return query;
}

export function useBooking(id: string) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [...scheduleKey(user?.id), 'tutor', id],
    queryFn: ({ signal }) => scheduleApi.detail(id, signal),
    enabled: Boolean(user),
    retry: false,
  });
  useScheduleAuth(query.error);
  return query;
}
