'use client';
import { ArrowLeft } from 'lucide-react';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { HomeworkWorkView } from './homework-work';
import { HomeworkApiError } from './api';
import type { HomeworkSummary } from './api';
import { useAssignHomework, useHomeworkDetail, useHomeworkList } from './useHomework';

const labels = {
  assigned: 'Assigned',
  overdue: 'Overdue',
  submitted: 'Submitted',
  reviewed: 'Reviewed',
  returned: 'Returned',
};

function HomeworkStatus({ assignment }: { assignment: HomeworkSummary }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={assignment.status === 'overdue' ? 'destructive' : 'secondary'}>
        {labels[assignment.status]}
      </Badge>
      {assignment.submittedLate && <Badge variant="outline">Submitted late</Badge>}
      <span className="text-sm text-muted-foreground">
        {assignment.dueAt
          ? `Due ${new Date(assignment.dueAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
          : 'No due date'}
      </span>
    </div>
  );
}

function LoadFailure({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3">
      <p>Could not load homework.</p>
      <Button variant="outline" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

export function HomeworkList({ tutor }: { tutor: boolean }) {
  const assignments = useHomeworkList();
  const base = tutor ? '/tutor/homework' : '/student/homework';
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-3xl font-semibold tracking-tight phone:text-2xl">Homework</h1>
        {tutor && (
          <Button asChild className="phone:w-full">
            <Link href={`${base}/new`}>Assign homework</Link>
          </Button>
        )}
      </div>
      {assignments.isPending ? (
        <div role="status">
          <span className="sr-only">Loading homework...</span>
          <div aria-hidden="true" className="flex flex-col gap-3">
            {[1, 2].map((row) => (
              <div key={row} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
                <Skeleton className="h-6 w-40 max-w-full" />
                <Skeleton className="h-5 w-28" />
                <div className="flex flex-wrap items-center gap-2">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-5 w-24" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : assignments.isError ? (
        <LoadFailure retry={() => void assignments.refetch()} />
      ) : assignments.data.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No homework assigned yet.</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {assignments.data.map((assignment) => (
            <li key={assignment.id} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
              <Link
                className="break-words font-semibold underline"
                href={`${base}/${assignment.id}`}
              >
                {assignment.title}
              </Link>
              <p className="break-words text-sm text-muted-foreground">
                {assignment.participantName}
              </p>
              <HomeworkStatus assignment={assignment} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HomeworkDetailView({ tutor, id }: { tutor: boolean; id: string }) {
  const result = useHomeworkDetail(id);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Button asChild variant="link" className="self-start px-0">
        <Link href={tutor ? '/tutor/homework' : '/student/homework'}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to homework
        </Link>
      </Button>
      {result.isPending ? (
        <div role="status">
          <span className="sr-only">Loading homework details...</span>
          <div aria-hidden="true" className="flex flex-col gap-5">
            <Skeleton className="h-9 w-64 max-w-full phone:h-8" />
            <Skeleton className="h-5 w-36 max-w-full" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-28" />
            </div>
            <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
              <Skeleton className="h-7 w-44 max-w-full" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
        </div>
      ) : result.isError ? (
        result.error instanceof HomeworkApiError && [400, 404].includes(result.error.status) ? (
          <h1 className="m-0 text-2xl font-semibold">Homework unavailable</h1>
        ) : (
          <LoadFailure retry={() => void result.refetch()} />
        )
      ) : (
        <>
          <h1 className="m-0 break-words text-3xl font-semibold tracking-tight phone:text-2xl">
            {result.data.title}
          </h1>
          <p className="break-words text-sm text-muted-foreground">{result.data.participantName}</p>
          <HomeworkStatus assignment={result.data} />
          {result.data.work ? (
            <HomeworkWorkView
              key={result.data.work.revisionId}
              assignment={result.data}
              work={result.data.work}
              tutor={tutor}
            />
          ) : (
            <ol className="flex flex-col gap-3">
              {result.data.tasks.map((task, index) => (
                <li key={task.id} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
                  <h2 className="m-0 break-words text-lg font-semibold">
                    {index + 1}. {task.title}
                  </h2>
                  <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
                  {task.passage && (
                    <p className="whitespace-pre-wrap wrap-anywhere">{task.passage}</p>
                  )}
                  {task.choices.length > 0 && (
                    <ul className="list-disc pl-5">
                      {task.choices.map((choice, position) => (
                        <li className="wrap-anywhere" key={position}>
                          {choice}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}

export function AssignHomeworkForm() {
  const {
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
  } = useAssignHomework();
  const { errors } = form.formState;
  const error = create.error;
  const changed = error instanceof HomeworkApiError && error.code === 'homework_tasks_changed';
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Button variant="link" asChild className="self-start px-0">
        <Link href="/tutor/homework">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to homework
        </Link>
      </Button>
      <h1 className="m-0 text-3xl font-semibold tracking-tight phone:text-2xl">Assign homework</h1>
      {students.isPending || tasks.isPending ? (
        <div role="status">
          <span className="sr-only">Loading students and tasks...</span>
          <div aria-hidden="true" className="flex flex-col gap-6">
            {[1, 2].map((field) => (
              <div key={field} className="flex flex-col gap-2">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
            <div className="flex flex-col gap-3">
              <Skeleton className="h-5 w-16" />
              {[1, 2, 3].map((row) => (
                <div key={row} className="flex items-center gap-2">
                  <Skeleton className="size-4" />
                  <Skeleton className="h-5 w-40 max-w-full" />
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-36" />
              <div className="grid gap-3 sm:grid-cols-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            </div>
            <Skeleton className="h-9 w-36 phone:w-full" />
          </div>
        </div>
      ) : students.isError || tasks.isError ? (
        <LoadFailure
          retry={() => {
            void students.refetch();
            void tasks.refetch();
          }}
        />
      ) : (
        <form noValidate onSubmit={submit}>
          <FieldSet disabled={create.isPending}>
            <FieldGroup>
              <Field data-invalid={!!errors.title}>
                <FieldLabel htmlFor="homework-title">Title</FieldLabel>
                <Input
                  id="homework-title"
                  maxLength={200}
                  aria-invalid={!!errors.title}
                  {...form.register('title')}
                />
                <FieldError errors={[errors.title]} />
              </Field>
              <Field data-invalid={!!errors.connectionId}>
                <FieldLabel htmlFor="homework-student">Student</FieldLabel>
                <NativeSelect
                  id="homework-student"
                  aria-invalid={!!errors.connectionId}
                  {...form.register('connectionId')}
                >
                  <NativeSelectOption value="">Choose a student</NativeSelectOption>
                  {students.data.map(({ id, person }) => (
                    <NativeSelectOption key={id} value={id}>
                      {person.name} {person.lastname}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <FieldError errors={[errors.connectionId]} />
                {students.data.length === 0 && <p>No connected students.</p>}
              </Field>
              <FieldSet
                data-invalid={!!errors.taskVersionIds}
                aria-describedby="homework-selection"
              >
                <FieldLegend variant="label">Tasks</FieldLegend>
                <p id="homework-selection" className="text-sm text-muted-foreground">
                  Tasks appear in the order you select them.
                </p>
                {tasks.data.length === 0 && <p>No tasks in your library.</p>}
                {tasks.data.map((task) => {
                  const order = selected.indexOf(task.versionId);
                  return (
                    <Field orientation="horizontal" key={task.versionId}>
                      <input
                        type="checkbox"
                        id={task.versionId}
                        checked={order >= 0}
                        disabled={order < 0 && selected.length >= 50}
                        onChange={(event) => toggle(task.versionId, event.target.checked)}
                      />
                      <FieldLabel htmlFor={task.versionId}>
                        {task.title}
                        {order >= 0 && ` - ${order + 1}`}
                      </FieldLabel>
                    </Field>
                  );
                })}
                <FieldError errors={[errors.taskVersionIds]} />
              </FieldSet>
              <FieldSet>
                <FieldLegend variant="label">Deadline (optional)</FieldLegend>
                <p className="text-sm text-muted-foreground">{zone}</p>
                <FieldGroup className="sm:grid sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="homework-date">Due date</FieldLabel>
                    <Input id="homework-date" type="date" {...form.register('date')} />
                  </Field>
                  <Field data-invalid={!!errors.time}>
                    <FieldLabel htmlFor="homework-time">Due time</FieldLabel>
                    <Input
                      id="homework-time"
                      type="time"
                      aria-invalid={!!errors.time}
                      {...form.register('time')}
                    />
                    <FieldError errors={[errors.time]} />
                  </Field>
                </FieldGroup>
                {occurrences.length > 1 && (
                  <Field data-invalid={!!errors.occurrence}>
                    <FieldLabel htmlFor="homework-occurrence">Time occurrence</FieldLabel>
                    <NativeSelect
                      id="homework-occurrence"
                      aria-invalid={!!errors.occurrence}
                      {...form.register('occurrence')}
                    >
                      <NativeSelectOption value="">Choose an occurrence</NativeSelectOption>
                      {occurrences.map((value, index) => (
                        <NativeSelectOption key={value} value={value}>
                          {index === 0 ? 'First' : 'Second'}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <FieldError errors={[errors.occurrence]} />
                  </Field>
                )}
              </FieldSet>
              {error && (
                <div role="alert" className="flex flex-col gap-2">
                  <p className="text-destructive">
                    {error instanceof HomeworkApiError
                      ? error.message
                      : 'Could not confirm assignment. Try again.'}
                  </p>
                  {changed && (
                    <Button variant="outline" type="button" onClick={() => void refreshTasks()}>
                      Refresh tasks
                    </Button>
                  )}
                </div>
              )}
              <Button
                type="submit"
                disabled={create.isPending || !students.data.length || !tasks.data.length}
                className="self-start phone:w-full"
              >
                {create.isPending && <Spinner data-icon="inline-start" />}
                {create.isPending ? 'Assigning...' : 'Assign homework'}
              </Button>
            </FieldGroup>
          </FieldSet>
        </form>
      )}
    </div>
  );
}
