'use client';

import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import type { HomeworkDetail, HomeworkInput, HomeworkWork } from './api';
import { HomeworkReviewForm } from './homework-review-form';
import { useHomeworkWork } from './useHomeworkWork';

const feedbackLabels = {
  correct: { text: 'Correct', variant: 'success' },
  incorrect: { text: 'Incorrect', variant: 'destructive' },
  unanswered: { text: 'Unanswered', variant: 'outline' },
  awaiting_review: { text: 'Awaiting tutor review', variant: 'secondary' },
  reviewed: { text: 'Reviewed', variant: 'secondary' },
} as const;

export function HomeworkWorkView({
  assignment,
  work,
  tutor,
}: {
  assignment: HomeworkDetail;
  work: HomeworkWork;
  tutor: boolean;
}) {
  const editor = useHomeworkWork(assignment, work);
  const editable = !tutor && work.editable;
  const busy = editor.submitting || !!editor.attempt;

  const feedback = new Map(
    assignment.submittedAt && assignment.feedback?.revisionId === work.revisionId
      ? assignment.feedback.inputs.map((result) => [`${result.itemId}:${result.inputId}`, result])
      : []
  );

  function answer(input: HomeworkInput): ReactNode {
    const id = `${input.itemId}:${input.id}`;
    const draft = editor.drafts[id];
    const value = draft ? (draft.value ?? '') : (input.value ?? '');
    const label = input.label + (input.required ? ' (required)' : '');

    if (!editable) {
      const result = feedback.get(id);
      const status = result ? feedbackLabels[result.outcome] : null;
      return (
        <Field key={id}>
          <p className="text-sm font-medium">{input.label}</p>
          <p className="whitespace-pre-wrap wrap-anywhere flex items-center gap-2">
            <span>
              {input.choices.find((choice) => choice.id === input.value)?.label ??
                input.value ??
                'Unanswered'}
            </span>
            {status && <Badge variant={status.variant}>{status.text}</Badge>}
          </p>
          {result && result.solutions.length > 0 && (
            <p className="text-sm text-muted-foreground whitespace-pre-wrap wrap-anywhere">
              {result.solutions.length === 1 ? 'Accepted answer: ' : 'Accepted answers: '}
              {result.solutions.join(' · ')}
            </p>
          )}
          {result?.comments?.map(({ id: commentId, comment }) => (
            <p key={commentId} className="whitespace-pre-wrap wrap-anywhere">
              <strong className="font-medium">Tutor feedback</strong>
              <br />
              {comment}
            </p>
          ))}
          {tutor &&
            assignment.canReview &&
            input.format === 'written_response' &&
            input.value?.trim() &&
            result?.answerRevision === input.revision && (
              <HomeworkReviewForm
                key={work.revisionId}
                id={assignment.id}
                revisionId={work.revisionId}
                input={input}
              />
            )}
        </Field>
      );
    }

    const control = { id, value, disabled: busy, 'aria-required': input.required };

    return (
      <Field key={id} data-disabled={busy}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {input.kind !== 'text' ? (
          <NativeSelect {...control} onChange={(event) => editor.change(input, event.target.value)}>
            <NativeSelectOption value="">Choose an answer</NativeSelectOption>
            {input.choices.map((choice) => (
              <NativeSelectOption key={choice.id} value={choice.id}>
                {choice.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : input.format === 'fill_blanks' ? (
          <Input
            {...control}
            maxLength={500}
            onChange={(event) => editor.change(input, event.target.value)}
          />
        ) : (
          <Textarea
            {...control}
            maxLength={5000}
            rows={4}
            onChange={(event) => editor.change(input, event.target.value)}
          />
        )}
        {draft?.phase === 'failed' ? (
          <div className="flex flex-wrap items-center gap-2">
            <FieldDescription>Answer could not be confirmed.</FieldDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => editor.resolve(input, 'retry')}
            >
              Retry save
            </Button>
          </div>
        ) : draft?.phase === 'conflict' ? (
          <div className="flex flex-col gap-2">
            <FieldDescription>
              There is a newer saved answer. Saved answer:{' '}
              {input.choices.find((choice) => choice.id === input.value)?.label ??
                input.value ??
                'Unanswered'}
            </FieldDescription>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => editor.resolve(input, 'saved')}
              >
                Use saved answer
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => editor.resolve(input, 'mine')}
              >
                Save my answer
              </Button>
            </div>
          </div>
        ) : draft ? (
          <FieldDescription>Saving…</FieldDescription>
        ) : input.revision > 0 ? (
          <FieldDescription>Saved</FieldDescription>
        ) : null}
      </Field>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {assignment.submittedAt && (
        <p role="status">
          Submitted on{' '}
          {new Date(assignment.submittedAt).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })}
        </p>
      )}
      {!tutor && !work.editable && !assignment.submittedAt && <p>This assignment is read-only.</p>}
      <ol className="flex flex-col gap-3">
        {assignment.tasks.map((task, index) => (
          <li key={task.id} className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
            <h2 className="m-0 break-words text-lg font-semibold">
              {index + 1}. {task.title}
            </h2>
            <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
            {task.passage && <p className="whitespace-pre-wrap wrap-anywhere">{task.passage}</p>}
            <FieldGroup>
              {work.inputs.filter((input) => input.itemId === task.id).map(answer)}
            </FieldGroup>
          </li>
        ))}
      </ol>
      {editor.notice && <p role="alert">{editor.notice}</p>}
      {editable && (
        <Button
          type="button"
          className="self-start phone:w-full"
          disabled={editor.submitting}
          onClick={() => void editor.submit()}
        >
          {editor.submitting
            ? 'Submitting…'
            : editor.attempt
              ? 'Retry submission'
              : 'Submit homework'}
        </Button>
      )}
    </div>
  );
}
