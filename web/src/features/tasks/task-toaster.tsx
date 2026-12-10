'use client';

import { createToastManager, Toaster } from '@/components/ui/toast';

export const taskToast = createToastManager();

export function TaskToaster() {
  return <Toaster toastManager={taskToast} />;
}
