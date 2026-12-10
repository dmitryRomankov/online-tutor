import type { ReactNode } from 'react';
import { TaskToaster } from '@/features/tasks/task-toaster';

export default function TasksLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <TaskToaster />
    </>
  );
}
