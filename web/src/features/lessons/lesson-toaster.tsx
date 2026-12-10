'use client';

import { createToastManager, Toaster } from '@/components/ui/toast';

export const lessonToast = createToastManager();

export function LessonToaster() {
  return <Toaster toastManager={lessonToast} />;
}
