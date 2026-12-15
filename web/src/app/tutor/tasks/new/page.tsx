import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AccountHome } from '@/features/auth/account-home';
import { FillBlanksEditor } from '@/features/tasks/fill-blanks-editor';
import { WrittenResponseEditor } from '@/features/tasks/written-response-editor';
import { AdditionalTaskEditor } from '@/features/tasks/additional-task-editor';
import { isAdditionalTaskType } from '@/features/tasks/api';
import { TaskEditor } from '@/features/tasks/task-editor';
import { ArrowLeft } from 'lucide-react';
import {
  ExercisePreviewCard,
  exerciseCardAction,
  exerciseCardGrid,
  taskFormatGroups,
} from '@/features/tasks/exercise-preview-card';

export const metadata: Metadata = { title: 'Create task | Online Tutor' };

export default async function NewTaskPage({
  searchParams,
}: {
  searchParams: Promise<{ format?: string }>;
}) {
  const { format } = await searchParams;
  return (
    <AccountHome role="TUTOR" view="tasks">
      {format === 'single_choice' ? (
        <TaskEditor />
      ) : format === 'fill_blanks' ? (
        <FillBlanksEditor />
      ) : format === 'written_response' ? (
        <WrittenResponseEditor />
      ) : isAdditionalTaskType(format) ? (
        <AdditionalTaskEditor type={format} />
      ) : (
        <div className="mx-auto max-w-5xl space-y-5">
          <Button asChild variant="link" className="min-h-11 px-0">
            <Link href="/tutor/tasks">
              <ArrowLeft data-icon="inline-start" aria-hidden="true" />
              Back to task library
            </Link>
          </Button>
          <h1 className="m-0 mb-2 text-3xl font-semibold tracking-tight md:mb-4 phone:text-2xl">
            Choose task format
          </h1>
          {taskFormatGroups.map(({ title, formats }) => (
            <section key={title} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">{title}</h2>
              <div className={exerciseCardGrid}>
                {formats.map((code) => (
                  <Link
                    key={code}
                    href={`/tutor/tasks/new?format=${code}`}
                    aria-labelledby={`format-${code}`}
                    className={exerciseCardAction}
                  >
                    <ExercisePreviewCard format={code} labelId={`format-${code}`} />
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </AccountHome>
  );
}
