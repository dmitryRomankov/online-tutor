import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import { taskErrorMessage, tasksApi } from './api';
import type { Task, TaskInput } from './api';
import { taskToast } from './task-toaster';
import { useTaskSession } from './useTaskSession';

export function useSaveTask(task: Task | undefined) {
  const { user } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (input: TaskInput) => tasksApi.save(input, task),
    retry: false,
    onSuccess: (saved) => {
      client.setQueryData(['tasks', user?.id, saved.id], saved);
      void client.invalidateQueries({ queryKey: ['tasks', user?.id], exact: true });
      taskToast.add({ title: 'Task saved successfully', type: 'success' });
      router.push('/tutor/tasks');
    },
  });

  useTaskSession(save.error);

  return {
    subtitle: task
      ? `Task library · Task v${task.version}`
      : 'Task library · Tutor authoring',
    submit: (input: TaskInput) => save.mutateAsync(input).catch(() => {}),
    busy: save.isPending,
    saveComplete: save.isSuccess,
    error: save.error ? taskErrorMessage(save.error) : null,
  };
}
