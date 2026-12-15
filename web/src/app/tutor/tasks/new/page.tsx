import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AccountHome } from '@/features/auth/account-home';
import { FillBlanksEditor } from '@/features/tasks/fill-blanks-editor';
import { WrittenResponseEditor } from '@/features/tasks/written-response-editor';
import { taskFormatLabels } from '@/features/tasks/api';
import { TaskEditor } from '@/features/tasks/task-editor';
import { ArrowLeft } from 'lucide-react';
import { ExercisePreviewCard, exerciseCardAction, exerciseCardGrid } from '@/features/tasks/exercise-preview-card';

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
          <div className={exerciseCardGrid}>
            {(Object.keys(taskFormatLabels) as Array<keyof typeof taskFormatLabels>).map((code) => (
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
        </div>
      )}
    </AccountHome>
  );
}
