'use client';

import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { useState } from 'react';
import { CircleCheck, ListOrdered, PencilLine } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel } from '@/components/ui/field';
import { useAuth } from '@/features/auth/auth-provider';
import { taskErrorMessage, taskFormatLabels, tasksApi } from './api';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useTaskSession } from './useTaskSession';

import { TaskPreviewDialog } from './task-preview-dialog';

const formatIcons: Partial<Record<import('./api').TaskType, typeof CircleCheck>> = {
  single_choice: CircleCheck,
  fill_blanks: ListOrdered,
  written_response: PencilLine,
};
const taskCard =
  'flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between';

export function TaskLibrary() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('');

  const tasks = useQuery({
    queryKey: ['tasks', user?.id],
    queryFn: ({ signal }) => tasksApi.list(signal),
    enabled: user?.role === 'TUTOR',
    retry: false,
  });

  useTaskSession(tasks.error);

  const matching = tasks.data?.filter(
    (task) =>
      (!format || task.type === format) &&
      task.title.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 phone:flex-col">
        <div>
          <h1 className="m-0 text-3xl font-semibold tracking-tight phone:text-2xl">Task library</h1>
          <p className="mt-2 text-sm text-muted-foreground">Reusable tasks for your lessons</p>
        </div>
        <Button className="min-h-11 phone:w-full" asChild>
          <Link href="/tutor/tasks/new">Create task</Link>
        </Button>
      </div>
      <div className="grid gap-4 sm:max-w-2xl sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="search-tasks">Search tasks</FieldLabel>
          <Input
            id="search-tasks"
            className="min-h-11"
            placeholder="Start typing to search tasks"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <Field className="[&_[data-slot=native-select-wrapper]]:w-full">
          <FieldLabel htmlFor="task-format">Format</FieldLabel>
          <NativeSelect
            id="task-format"
            className="min-h-11"
            value={format}
            onChange={(event) => setFormat(event.target.value)}
          >
            <NativeSelectOption value="">All formats</NativeSelectOption>
            {Object.entries(taskFormatLabels).map(([code, label]) => (
              <NativeSelectOption key={code} value={code}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <section aria-labelledby="your-tasks">
        <h2 className="m-0 text-base font-semibold" id="your-tasks">
          Your tasks
        </h2>
        {tasks.isPending && (
          <div className="mt-2" role="status">
            <span className="sr-only">Loading tasks...</span>
            <div aria-hidden="true">
              {[1, 2].map((row) => (
                <div key={row} className="py-3">
                  <div className={taskCard}>
                    <div className="flex items-start gap-3">
                      <Skeleton className="size-9" />
                      <div className="flex flex-col gap-2">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-5 w-24" />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Skeleton className="h-11 w-20" />
                      <Skeleton className="h-11 w-16" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {tasks.isError && (
          <div className="mt-3 space-y-2">
            <p className="text-sm text-destructive" role="alert">
              {taskErrorMessage(tasks.error)}
            </p>
            <Button variant="outline" onClick={() => void tasks.refetch()}>
              Try again
            </Button>
          </div>
        )}
        {tasks.isSuccess && tasks.data.length === 0 && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Create your first task.</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
        {tasks.isSuccess && tasks.data.length > 0 && !matching?.length && (
          <p className="mt-3 text-sm text-muted-foreground">No tasks match your search.</p>
        )}
        {tasks.isSuccess && !!matching?.length && (
          <ul className="mt-2 w-full">
            {matching.map((task) => {
              const Icon = formatIcons[task.type] ?? CircleCheck;
              return (
                <li key={task.id} className="py-3">
                  <div
                    className={`${taskCard} motion-safe:transition-colors hover:border-ring hover:bg-accent/50 focus-within:border-ring`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                        <Icon aria-hidden="true" className="size-5" />
                      </div>
                      <div className="flex min-w-0 flex-col gap-2">
                        <h3 className="wrap-anywhere font-medium">{task.title}</h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">{taskFormatLabels[task.type]}</Badge>
                          <span className="text-sm text-muted-foreground">
                            Task v{task.version}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <TaskPreviewDialog id={task.id} title={task.title} />
                      <Button variant="ghost" className="min-h-11" asChild>
                        <Link
                          href={`/tutor/tasks/${task.id}`}
                          aria-label={`Edit task: ${task.title}`}
                        >
                          Edit
                        </Link>
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
