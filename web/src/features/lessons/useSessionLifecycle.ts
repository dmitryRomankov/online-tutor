'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import type { ClassroomRead } from '@/features/classroom/classroom-api';
import { useClassroomState } from '@/features/classroom/useClassroomState';
import { historyKey, scheduleKey } from '@/features/schedule/schedule-queries';
import { sessionVersionsApi } from './api';
import { useLessonSession } from './useLessonSession';

export function useSessionLifecycle(id: string) {
  const { user } = useAuth();
  const client = useQueryClient();
  const classroom = useClassroomState(id);
  const { key } = classroom;
  const [cleanupPending, setCleanupPending] = useState(false);

  const transition = useMutation({
    mutationFn: (action: 'start' | 'end') => sessionVersionsApi[action](id),
    onSuccess: async (result) => {
      if (result.state === 'ended') {
        setCleanupPending(result.mediaCleanup === 'pending');
        void client.invalidateQueries({ queryKey: historyKey(user?.id) });
      }
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<ClassroomRead>(key, (current) => {
        if (!current?.snapshot) return current;
        const { snapshot } = current;
        return {
          snapshot: {
            ...snapshot,
            state: result.state,
            version: result.version,
            title: result.version?.title ?? snapshot.title,
            items:
              result.state === 'ended'
                ? snapshot.items.map((item) => ({ ...item, active: false }))
                : snapshot.items,
          },
        };
      });
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: scheduleKey(user?.id) });
    },
    onError: classroom.refresh,
    retry: false,
  });

  useLessonSession(transition.error);
  return { classroom, transition, cleanupPending };
}
