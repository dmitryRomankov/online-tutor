'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/auth-provider';
import { TaskAnswerControl } from '@/features/classroom/task-answer-control';
import { taskErrorMessage, tasksApi, type Task } from './api';
import { BlankInput, InlineBlanks } from './inline-blanks';
import { useTaskSession } from './useTaskSession';

export function TaskPreviewDialog({ id, title }: { id: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="min-h-11" aria-label={`Preview task: ${title}`}>
          Preview
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>
            Student preview. Practice answers are discarded when you close this dialog.
          </DialogDescription>
        </DialogHeader>
        {open && <PreviewContent id={id} />}
      </DialogContent>
    </Dialog>
  );
}

function PreviewContent({ id }: { id: string }) {
  const { user } = useAuth();
  const task = useQuery({
    queryKey: ['tasks', user?.id, id],
    queryFn: ({ signal }) => tasksApi.get(id, signal),
    enabled: user?.role === 'TUTOR',
    retry: false,
  });

  useTaskSession(task.error);

  if (task.isPending) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <span className="sr-only">Loading task preview…</span>
        <Skeleton aria-hidden="true" className="h-5 w-3/4" />
        <Skeleton aria-hidden="true" className="h-11 w-full" />
      </div>
    );
  }
  if (task.isError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-sm text-destructive">
          {taskErrorMessage(task.error)}
        </p>
        <Button variant="outline" onClick={() => void task.refetch()}>
          Retry preview
        </Button>
      </div>
    );
  }
  return <Exercise key={task.data.versionId} task={task.data} />;
}

function Exercise({ task }: { task: Task }) {
  const prefix = useId();
  const [answers, setAnswers] = useState<Record<number, string>>({});
  if (task.type === 'fill_blanks') {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
        <InlineBlanks
          passage={task.passage}
          renderBlank={(number) => (
            <BlankInput
              number={number}
              value={answers[number] ?? ''}
              onChange={(event) => setAnswers({ ...answers, [number]: event.target.value })}
            />
          )}
        />
      </div>
    );
  }
  const labels = [task.type === 'written_response' ? 'Your answer' : task.prompt];
  const choices =
    task.type === 'single_choice'
      ? task.choices.map((label, index) => ({ id: String(index), label }))
      : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
      <FieldGroup>
        {labels.map((label, index) => (
          <Field key={index} className="gap-2">
            {task.type === 'single_choice' ? (
              <FieldTitle id={`${prefix}-${index}-label`}>{label}</FieldTitle>
            ) : (
              <FieldLabel htmlFor={`${prefix}-${index}`}>{label}</FieldLabel>
            )}
            <TaskAnswerControl
              id={`${prefix}-${index}`}
              format={task.type}
              choices={choices}
              value={answers[index] ?? ''}
              onChange={(value) => setAnswers((current) => ({ ...current, [index]: value }))}
            />
          </Field>
        ))}
      </FieldGroup>
    </div>
  );
}
