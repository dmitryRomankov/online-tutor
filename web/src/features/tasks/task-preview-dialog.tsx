'use client';

import { useState } from 'react';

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
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/features/auth/auth-provider';
import { taskErrorMessage, tasksApi } from './api';
import { AdditionalExercise } from './additional-exercise';
import { QuestionExercise } from './question-exercise';
import { CoreExercise } from './core-exercise';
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
        <span className="sr-only">Loading task preview...</span>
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
  if ('questions' in task.data)
    return <QuestionExercise key={task.data.versionId} {...task.data} />;
  return 'fields' in task.data ? (
    <AdditionalExercise key={task.data.versionId} task={task.data} />
  ) : (
    <CoreExercise key={task.data.versionId} task={task.data} />
  );
}
