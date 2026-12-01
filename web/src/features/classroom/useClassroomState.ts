'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import { useScheduleAuth } from '@/features/schedule/schedule-queries';
import { readClassroom } from './classroom-api';

const subscribeOnline = (callback: () => void) => onlineManager.subscribe(callback);
const readOnline = () => onlineManager.isOnline();
const serverOnline = () => true;

export function useClassroomState(id: string) {
  const { user } = useAuth();
  const online = useSyncExternalStore(subscribeOnline, readOnline, serverOnline);
  const [refreshing, setRefreshing] = useState(false);
  const key = ['classroom-state', user?.id, id] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readClassroom(id, signal),
    enabled: Boolean(user),
    retry: false,
    refetchOnReconnect: 'always',
    refetchInterval: ({ state }) => {
      if (state.data?.snapshot?.state === 'ended' || state.data?.snapshot?.state === 'cancelled') {
        return false;
      }
      const error = state.data?.accessError;
      return error && error.code !== 'schedule_early' ? false : 2000;
    },
  });

  useScheduleAuth(query.data?.accessError);
  const session = query.data?.snapshot;
  const error = query.data?.accessError ?? query.error;
  const recovering = Boolean(session && (!online || query.isRefetchError || refreshing));
  const { refetch } = query;
  const refresh = useCallback(() => {
    setRefreshing(true);
    void refetch({ cancelRefetch: false }).finally(() => setRefreshing(false));
  }, [refetch]);

  return { key, session, error, recovering, online, loading: query.isPending, refresh };
}
