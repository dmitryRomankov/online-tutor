'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import { useScheduleAuth } from '@/features/schedule/schedule-queries';
import { createClassroomSocket } from '@/lib/socket';
import { useClassroomShell } from './classroom-shell';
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

  const sync = useCallback(() => refetch({ cancelRefetch: true }), [refetch]);
  const active = session?.state === 'active';
  useClassroomShell(active);
  const accountId = user?.id;

  useEffect(() => {
    if (!active || !accountId) return;
    const socket = createClassroomSocket();
    const subscribe = () => {
      if (!socket.connected) return;
      socket
        .timeout(4000)
        .emit(
          'classroom:subscribe',
          { sessionId: id },
          (error: Error | null, receipt?: { ok: boolean }) => {
            if (!error && receipt?.ok && socket.connected) void sync();
          }
        );
    };
    const renewPresence = () => {
      if (!socket.connected || user?.role !== 'STUDENT') return;
      socket.volatile
        .timeout(3000)
        .emit('classroom:presence', (error: Error | null, receipt?: { ok: boolean }) => {
          if (!error && receipt?.ok === false) subscribe();
        });
    };
    socket.on('connect', subscribe);
    const heartbeat =
      user?.role === 'STUDENT' ? window.setInterval(renewPresence, 4000) : undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') renewPresence();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    socket.on('classroom:changed', (notice?: { sessionId?: string }) => {
      if (notice?.sessionId === id) void sync();
    });
    socket.on('classroom:relay-ready', () => {
      void sync();
    });
    socket.connect();
    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [accountId, active, id, sync, user?.role]);

  return { key, session, error, recovering, online, loading: query.isPending, refresh, sync };
}
