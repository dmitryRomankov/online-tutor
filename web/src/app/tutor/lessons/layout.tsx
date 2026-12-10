import type { ReactNode } from 'react';
import { LessonToaster } from '@/features/lessons/lesson-toaster';

export default function LessonsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <LessonToaster />
    </>
  );
}
