'use client';

import type { ReactNode } from 'react';
import { ArrowLeft, ImageIcon, LinkIcon } from 'lucide-react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import {
  ActivityPreviewCard,
  exerciseCardAction,
  exerciseCardGrid,
  taskFormatGroups,
} from '@/features/tasks/exercise-preview-card';
import { taskErrorMessage, taskFormatLabels, tasksApi, type TaskType } from '@/features/tasks/api';
import { useTaskSession } from '@/features/tasks/useTaskSession';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { lessonErrorMessage, lessonsApi } from './api';
import type { Lesson } from './api';
import { LessonBlockEditor, lessonBlockLabels } from './lesson-block-editor';
import { LessonBlockPreview } from './lesson-block-preview';
import { useLessonEditor } from './useLessonEditor';
import { useLessonSession } from './useLessonSession';

const materials = [
  {
    kind: 'text',
    description: 'Add instructions, notes, or a short reading.',
    preview: <p>Read the dialogue aloud with your tutor.</p>,
  },
  {
    kind: 'image',
    description: 'Upload a picture to show during the lesson.',
    preview: (
      <div className="flex items-center gap-2">
        <ImageIcon
          className="size-8 shrink-0 rounded border border-input bg-background p-1"
          aria-hidden="true"
        />
        <span>Picture for a speaking prompt</span>
      </div>
    ),
  },
  {
    kind: 'link',
    description: 'Share a website or an external resource.',
    preview: (
      <div className="flex items-center gap-2">
        <LinkIcon className="size-4 shrink-0" aria-hidden="true" />
        <span className="underline underline-offset-2">example.com/listening</span>
      </div>
    ),
  },
] as const;

function ActivityChoice({
  labelId,
  onSelect,
  children,
}: {
  labelId: string;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <div className={cn(exerciseCardAction, 'relative')}>
      {children}
      <DialogClose asChild>
        <button
          type="button"
          aria-labelledby={labelId}
          className="absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          onClick={onSelect}
        />
      </DialogClose>
    </div>
  );
}

export function ExistingLesson({ id }: { id: string }) {
  const { user } = useAuth();
  const lesson = useQuery({
    queryKey: ['lessons', user?.id, id],
    queryFn: ({ signal }) => lessonsApi.get(id, signal),
    enabled: user?.role === 'TUTOR',
    retry: false,
  });

  useLessonSession(lesson.error);

  if (lesson.data) return <LessonEditor key={id} lesson={lesson.data} />;
  if (lesson.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <Button asChild variant="link" className="min-h-11 px-0">
          <Link href="/tutor/lessons">
            <ArrowLeft data-icon="inline-start" aria-hidden="true" />
            Back to lesson library
          </Link>
        </Button>
        <div role="status">
          <span className="sr-only">Loading lesson editor…</span>
          <div aria-hidden="true" className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-9 w-64 max-w-full phone:h-8" />
              <Skeleton className="h-5 w-44 max-w-full" />
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-11 w-full" />
            </div>
              <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-5 w-24" />
                <Skeleton className="h-28 w-full" />
              </div>
            <div className="flex flex-wrap gap-3 phone:flex-col">
              {Array.from({ length: 3 }, (_, index) => (
                <Skeleton key={index} className="h-11 w-36 phone:w-full" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p role="alert" className="text-destructive">
        {lessonErrorMessage(lesson.error)}
      </p>
      <Button variant="outline" onClick={() => void lesson.refetch()}>
        Try again
      </Button>{' '}
      <Button asChild variant="link">
        <Link href="/tutor/lessons">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to lesson library
        </Link>
      </Button>
    </div>
  );
}

export function LessonEditor({ lesson }: { lesson?: Lesson }) {
  const editor = useLessonEditor(lesson);
  const { user } = useAuth();
  const tasks = useQuery({
    queryKey: ['tasks', user?.id],
    queryFn: ({ signal }) => tasksApi.list(signal),
    enabled: user?.role === 'TUTOR',
    retry: false,
  });
  useTaskSession(tasks.error);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Button asChild variant="link" className="min-h-11 px-0">
        <Link href="/tutor/lessons">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to lesson library
        </Link>
      </Button>
      <div>
        <h1 className="m-0 text-3xl font-semibold tracking-tight phone:text-2xl">Lesson builder</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {editor.previousVersion
            ? `Lesson library · Lesson v${editor.previousVersion}`
            : 'Reusable lesson plan'}
        </p>
      </div>
      <form hidden={!!editor.preview} noValidate onSubmit={editor.onSubmit}>
        <fieldset disabled={editor.busy} className="min-w-0 space-y-5">
          <Field data-invalid={!!editor.errors.title}>
            <FieldLabel htmlFor="lesson-title">Lesson title</FieldLabel>
            <Input
              id="lesson-title"
              className="min-h-11"
              maxLength={200}
              {...editor.register('title')}
              aria-invalid={!!editor.errors.title}
              aria-describedby={editor.errors.title ? 'lesson-title-error' : undefined}
            />
            <FieldError id="lesson-title-error" errors={[editor.errors.title]} />
          </Field>

          {!editor.fields.length && (
            <p className="text-sm text-muted-foreground">Add an activity to start your lesson.</p>
          )}
          <ol className="space-y-4">
            {editor.fields.map((block, index) => (
              <li
                key={block.id}
                className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
              >
                <h2 className="m-0 text-base font-semibold">
                  {index + 1}. {lessonBlockLabels[block.kind]}
                </h2>
                <LessonBlockEditor editor={editor} index={index} />
                <div className="flex flex-wrap gap-2 phone:grid phone:grid-cols-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={index === 0}
                    aria-label={`Move activity ${index + 1} up`}
                    onClick={() => editor.move(index, index - 1)}
                  >
                    Move up
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={index === editor.fields.length - 1}
                    aria-label={`Move activity ${index + 1} down`}
                    onClick={() => editor.move(index, index + 1)}
                  >
                    Move down
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="min-h-11 phone:col-span-2"
                    aria-label={`Remove activity ${index + 1}`}
                    onClick={() => editor.remove(index)}
                  >
                    Remove activity
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <FieldError errors={[editor.errors.items?.root ?? editor.errors.items]} />
          {editor.saveError && (
            <p role="alert" className="text-sm text-destructive">
              {editor.saveError}
            </p>
          )}
          <div className="flex flex-wrap gap-3 phone:flex-col">
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={editor.busy || editor.fields.length >= 50}
                >
                  Add activity
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-5xl">
                <DialogHeader>
                  <DialogTitle>Add activity</DialogTitle>
                  <DialogDescription>Choose a saved task or add lesson material.</DialogDescription>
                </DialogHeader>
                <section aria-labelledby="activity-materials" className="min-w-0 space-y-3">
                  <h3 id="activity-materials" className="text-sm font-semibold">
                    Lesson materials
                  </h3>
                  <div className={exerciseCardGrid}>
                    {materials.map(({ kind, description, preview }) => {
                      const labelId = `activity-material-${kind}`;
                      return (
                        <ActivityChoice
                          key={kind}
                          labelId={labelId}
                          onSelect={() => editor.add(kind)}
                        >
                          <ActivityPreviewCard
                            labelId={labelId}
                            title={lessonBlockLabels[kind]}
                            description={description}
                          >
                            {preview}
                          </ActivityPreviewCard>
                        </ActivityChoice>
                      );
                    })}
                  </div>
                </section>
                <section aria-labelledby="activity-tasks" className="min-w-0 space-y-3">
                  <h3 id="activity-tasks" className="text-sm font-semibold">
                    Interactive tasks
                  </h3>
                  {tasks.isPending && <p role="status">Loading tasks...</p>}
                  {tasks.isError && (
                    <div className="space-y-2">
                      <p role="alert" className="text-sm text-destructive">{taskErrorMessage(tasks.error)}</p>
                      <Button type="button" variant="outline" onClick={() => void tasks.refetch()}>Retry tasks</Button>
                    </div>
                  )}
                  {tasks.isSuccess && tasks.data.length === 0 && (
                    <p className="text-sm text-muted-foreground">No saved tasks yet. Create one in the <Link className="underline" href="/tutor/tasks/new">Task library</Link>.</p>
                  )}
                  {taskFormatGroups.filter(({ formats }) => tasks.data?.some((task) => (formats as readonly TaskType[]).includes(task.type))).map(({ title, formats }) => (
                    <div key={title} className="flex flex-col gap-2">
                      <h4 className="text-sm font-medium">{title}</h4>
                      <div className={exerciseCardGrid}>
                        {formats.flatMap((format) => tasks.data?.filter((task) => task.type === format) ?? []).map((task) => {
                          const labelId = `activity-task-${task.versionId}`;
                          return (
                            <ActivityChoice
                              key={task.versionId}
                              labelId={labelId}
                              onSelect={() => editor.add('task', task.type, task.versionId)}
                            >
                              <ActivityPreviewCard labelId={labelId} title={task.title} description={taskFormatLabels[task.type]}>
                                <p className="line-clamp-3 wrap-anywhere">{task.description}</p>
                              </ActivityPreviewCard>
                            </ActivityChoice>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </section>
              </DialogContent>
            </Dialog>
            <Button type="submit" className="min-h-11" disabled={editor.saveComplete}>
              {editor.busy && !editor.uploading ? 'Saving…' : 'Save lesson'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={editor.openPreview}
            >
              Preview lesson
            </Button>
          </div>
        </fieldset>
      </form>
      {editor.preview && (
        <section className="space-y-4" aria-labelledby="lesson-preview">
          <h2 id="lesson-preview" className="m-0 text-xl font-semibold">
            Lesson preview
          </h2>
          <p className="wrap-anywhere">{editor.preview.title}</p>
          <ol className="space-y-3">
            {editor.preview.items.map((item, index) => (
              <li
                key={editor.fields[index].id}
                className="space-y-3 rounded-2xl border border-border bg-card p-4"
              >
                <h3 className="font-medium">
                  {index + 1}. {lessonBlockLabels[item.kind]}
                </h3>
                <LessonBlockPreview item={item} />
              </li>
            ))}
          </ol>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={editor.closePreview}
          >
            Back to editor
          </Button>
        </section>
      )}
    </div>
  );
}
