'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/features/auth/auth-provider';
import { connectionsApi } from '@/features/connections/api';
import { tasksApi } from '@/features/tasks/api';
import { localStartOptions, viewerZone } from '@/features/schedule/time';
import { homeworkApi } from './api';

const fields = z.object({
  title: z.string().trim().min(1, 'Enter a title.').max(200),
  connectionId: z.uuid('Choose a student.'),
  taskVersionIds: z.array(z.uuid()).min(1, 'Choose at least one task.').max(50),
  date: z.string(),
  time: z.string(),
  occurrence: z.string(),
});
export const homeworkKey = (userId?: string) => ['homework', userId];

export function useHomeworkSession(error: unknown) {
  const auth = useAuth();
  useEffect(() => {
    if (error && typeof error === 'object' && 'status' in error && error.status === 401) {
      void auth.refresh();
    }
  }, [auth, error]);
}

export function useHomeworkList() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: homeworkKey(user?.id),
    queryFn: ({ signal }) => homeworkApi.list(signal),
    enabled: !!user,
    retry: false,
    refetchInterval: 60_000,
  });
  useHomeworkSession(query.error);
  return query;
}

export function useHomeworkDetail(id: string) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [...homeworkKey(user?.id), id],
    queryFn: ({ signal }) => homeworkApi.detail(id, signal),
    enabled: !!user,
    retry: false,
    refetchInterval: 60_000,
  });
  useHomeworkSession(query.error);
  return query;
}

export function useAssignHomework() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const router = useRouter();
  const [attempt, setAttempt] = useState<{ payload: string; id: string }>();
  const form = useForm({
    resolver: zodResolver(fields),
    defaultValues: {
      title: '',
      connectionId: '',
      taskVersionIds: [],
      date: '',
      time: '',
      occurrence: '',
    },
  });
  const [date, time, selected] = useWatch({
    control: form.control,
    name: ['date', 'time', 'taskVersionIds'],
  });

  const zone = viewerZone();
  const occurrences = localStartOptions(date, time, zone);
  const students = useQuery({
    queryKey: ['connections', user?.id],
    queryFn: ({ signal }) => connectionsApi.list(signal),
    enabled: !!user,
    retry: false,
  });

  const tasks = useQuery({
    queryKey: ['tasks', user?.id],
    queryFn: ({ signal }) => tasksApi.list(signal),
    enabled: !!user,
    retry: false,
  });

  const create = useMutation({
    mutationFn: homeworkApi.assign,
    retry: false,
    onSuccess: (assignment) => {
      cache.setQueryData([...homeworkKey(user?.id), assignment.id], assignment);
      void cache.invalidateQueries({ queryKey: homeworkKey(user?.id), exact: true });
      router.push(`/tutor/homework/${assignment.id}`);
    },
  });

  useHomeworkSession(create.error ?? students.error ?? tasks.error);

  const submit = form.handleSubmit(
    ({ title, connectionId, taskVersionIds, date, time, occurrence }) => {
      if (create.isPending) return;
      let dueAt: string | null = null;
      if (date || time) {
        const possibilities = localStartOptions(date, time, zone);
        if (!possibilities.length) {
          form.setError('time', { message: 'Enter a valid due date and time.' });
          return;
        }
        dueAt = possibilities.length === 1 ? possibilities[0] : occurrence;
        if (!possibilities.includes(dueAt)) {
          form.setError('occurrence', { message: 'Choose which occurrence of this time to use.' });
          return;
        }
      }
      const input = { title, connectionId, taskVersionIds, dueAt };
      const payload = JSON.stringify(input);
      const current = attempt?.payload === payload ? attempt : { payload, id: crypto.randomUUID() };
      setAttempt(current);
      return create.mutateAsync({ ...input, id: current.id }).catch(() => {});
    }
  );

  function toggle(versionId: string, checked: boolean) {
    const next = checked ? [...selected, versionId] : selected.filter((id) => id !== versionId);
    form.setValue('taskVersionIds', next, { shouldValidate: form.formState.isSubmitted });
  }

  async function refreshTasks() {
    const result = await tasks.refetch();
    if (!result.isSuccess) return;
    const available = new Set(result.data.map((task) => task.versionId));
    form.setValue(
      'taskVersionIds',
      form.getValues('taskVersionIds').filter((id) => available.has(id))
    );
    create.reset();
  }
  return {
    form,
    students,
    tasks,
    create,
    selected,
    occurrences,
    zone,
    submit,
    toggle,
    refreshTasks,
  };
}
