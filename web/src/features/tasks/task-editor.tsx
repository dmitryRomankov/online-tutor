'use client';

import { useState } from 'react';
import { QuestionTaskEditor, addQuestion } from './question-task-editor';
import type { QuestionTaskInput } from './api';
import { CoreExercise } from './core-exercise';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { useAuth } from '@/features/auth/auth-provider';
import { AdditionalTaskEditor } from './additional-task-editor';
import { taskErrorMessage, tasksApi } from './api';
import type { SingleChoiceTask } from './api';
import { WrittenResponseEditor } from './written-response-editor';
import { FillBlanksEditor } from './fill-blanks-editor';
import { useTaskSession } from './useTaskSession';
import { useTaskEditor } from './useTaskEditor';

export function ExistingTask({ id }: { id: string }) {
  const { user } = useAuth();
  const task = useQuery({
    queryKey: ['tasks', user?.id, id],
    queryFn: ({ signal }) => tasksApi.get(id, signal),
    enabled: user?.role === 'TUTOR',
    retry: false,
  });

  useTaskSession(task.error);

  if (task.data && 'questions' in task.data) {
    const { type, title, prompt, questions } = task.data;
    const initial = {
      type,
      title,
      prompt,
      questions:
        type === 'word_ordering'
          ? questions.map((question) => ({
              ...question,
              options: question.keys.map((key) => question.options[key]),
              keys: [],
            }))
          : questions,
    };
    return <QuestionTaskEditor key={task.data.versionId} initial={initial} task={task.data} />;
  }
  if (task.data?.type === 'written_response') {
    return <WrittenResponseEditor key={id} task={task.data} />;
  }
  if (task.data) {
    return task.data.type === 'fill_blanks' ? (
      <FillBlanksEditor key={id} task={task.data} />
    ) : task.data.type === 'single_choice' ? (
      <TaskEditor key={id} task={task.data} />
    ) : (
      <AdditionalTaskEditor key={id} type={task.data.type} task={task.data} />
    );
  }
  if (task.isPending) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Button asChild variant="link" className="min-h-11 px-0">
          <Link href="/tutor/tasks">
            <ArrowLeft data-icon="inline-start" aria-hidden="true" />
            Back to task library
          </Link>
        </Button>
        <div role="status">
          <span className="sr-only">Loading task editor...</span>
          <div aria-hidden="true" className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-9 w-64 max-w-full phone:h-8" />
              <Skeleton className="h-5 w-44 max-w-full" />
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-11 w-full" />
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-28 w-full" />
            </div>
            <div className="flex flex-wrap gap-3 phone:flex-col">
              {Array.from({ length: 2 }, (_, index) => (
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
        {taskErrorMessage(task.error)}
      </p>
      <Button onClick={() => void task.refetch()} variant="outline">
        Try again
      </Button>{' '}
      <Button asChild variant="link">
        <Link href="/tutor/tasks">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to task library
        </Link>
      </Button>
    </div>
  );
}

export function TaskEditor({ task }: { task?: SingleChoiceTask }) {
  const {
    register,
    readDraft,
    errors,
    choiceFields,
    correctChoiceIndex,
    canRemoveChoice,
    canAddChoice,
    addChoice,
    removeChoice,
    selectCorrectChoice,
    subtitle,
    onSubmit,
    busy,
    saveComplete,
    hasChanges,
    saveError,
    preview,
    previewPrompt,
    previewChoices,
    openPreview,
    closePreview,
  } = useTaskEditor(task);
  const [questions, setQuestions] = useState<QuestionTaskInput>();
  if (questions) return <QuestionTaskEditor initial={questions} task={task} converted />;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Button asChild variant="link" className="min-h-11 px-0">
        <Link href="/tutor/tasks">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to task library
        </Link>
      </Button>
      <div>
        <h1 className="m-0 text-3xl font-semibold tracking-tight phone:text-2xl">
          Single choice editor
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
      </div>
      <form hidden={preview} noValidate onSubmit={onSubmit}>
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          <Field data-invalid={!!errors.title}>
            <FieldLabel htmlFor="task-title">Task title</FieldLabel>
            <Input
              id="task-title"
              className="min-h-11"
              maxLength={200}
              {...register('title')}
              aria-invalid={!!errors.title}
              aria-describedby={errors.title ? 'task-title-error' : undefined}
            />
            <FieldError id="task-title-error" errors={[errors.title]} />
          </Field>
          <Field data-invalid={!!errors.prompt}>
            <FieldLabel htmlFor="task-prompt">Prompt</FieldLabel>
            <textarea
              id="task-prompt"
              rows={4}
              maxLength={5000}
              className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive"
              {...register('prompt')}
              aria-invalid={!!errors.prompt}
              aria-describedby={errors.prompt ? 'task-prompt-error' : undefined}
            />
            <FieldError id="task-prompt-error" errors={[errors.prompt]} />
          </Field>
          <section
            className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
            aria-labelledby="task-choices"
          >
            <h2 id="task-choices" className="m-0 text-base font-semibold">
              Choices
            </h2>
            {choiceFields.map((choice, index) => {
              const error = errors.choices?.[index]?.label;
              const id = `choice-${choice.id}`;
              return (
                <Field key={choice.id} data-invalid={!!error}>
                  <FieldLabel htmlFor={id}>Choice {index + 1}</FieldLabel>
                  <div className="flex gap-2">
                    <Input
                      id={id}
                      className="min-h-11 min-w-0"
                      maxLength={500}
                      {...register(`choices.${index}.label`)}
                      aria-invalid={!!error}
                      aria-describedby={error ? `${id}-error` : undefined}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      aria-label={`Remove choice ${index + 1}`}
                      disabled={!canRemoveChoice}
                      onClick={() => removeChoice(index)}
                    >
                      Remove
                    </Button>
                  </div>
                  <FieldError id={`${id}-error`} errors={[error]} />
                </Field>
              );
            })}
            <Button
              type="button"
              variant="outline"
              className="min-h-11 phone:w-full"
              disabled={!canAddChoice}
              onClick={addChoice}
            >
              Add choice
            </Button>
            <FieldError errors={[errors.choices?.root]} />
          </section>
          <fieldset
            className="min-w-0 space-y-2"
            aria-describedby={errors.correctChoiceIndex ? 'correct-answer-error' : undefined}
          >
            <legend className="text-sm font-medium">Correct answer</legend>
            <div className="flex flex-wrap gap-2">
              {choiceFields.map((choice, index) => (
                <label
                  key={choice.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-sm has-checked:border-foreground has-checked:bg-secondary"
                >
                  <input
                    type="radio"
                    name="correctChoice"
                    className="accent-foreground"
                    checked={correctChoiceIndex === index}
                    onChange={() => selectCorrectChoice(index)}
                  />
                  Choice {index + 1}
                </label>
              ))}
            </div>
            <FieldError id="correct-answer-error" errors={[errors.correctChoiceIndex]} />
          </fieldset>
          {saveError && (
            <p role="alert" className="text-sm text-destructive">
              {saveError}
            </p>
          )}
          <div className="flex flex-wrap gap-3 phone:flex-col">
            <Button className="min-h-11" type="submit" disabled={!hasChanges || saveComplete}>
              {busy ? 'Saving...' : 'Save task'}
            </Button>
            <Button className="min-h-11" type="button" variant="outline" onClick={openPreview}>
              Preview as student
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const { title, prompt, choices, correctChoiceIndex } = readDraft();
                setQuestions(
                  addQuestion(
                    { type: 'single_choice', title, prompt: '' },
                    {
                      prompt,
                      options: choices.map(({ label }) => label),
                      keys: correctChoiceIndex < 0 ? [] : [correctChoiceIndex],
                      accepted: [],
                    }
                  )
                );
              }}
            >
              Add question
            </Button>
          </div>
        </fieldset>
      </form>
      {preview && (
        <section
          className="space-y-4 rounded-2xl border border-border bg-card p-5"
          aria-labelledby="preview-heading"
        >
          <h2 id="preview-heading" className="text-lg font-semibold">
            Student preview
          </h2>
          <CoreExercise
            task={{
              type: 'single_choice',
              prompt: previewPrompt,
              choices: previewChoices.map(({ label }) => label),
            }}
          />
          <Button type="button" variant="outline" className="min-h-11" onClick={closePreview}>
            Back to editor
          </Button>
        </section>
      )}
    </div>
  );
}
