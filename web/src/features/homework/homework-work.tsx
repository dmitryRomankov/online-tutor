'use client';

import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { AdditionalAnswerControl } from '@/features/tasks/additional-answer-control';
import { answerLabel, asText } from '@/features/tasks/answer-value';
import { isAdditionalTaskType } from '@/features/tasks/api';
import { ChoiceAnswer } from '@/features/classroom/choice-answer';
import { BlankInput, InlineBlanks, matchesBlankCount } from '@/features/tasks/inline-blanks';
import { WrittenAnswer } from '@/features/tasks/written-answer';
import { homeworkImageUrl } from './api';
import { LabelingImage } from '@/features/tasks/labeling-image';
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

  function answer(input: HomeworkInput, inline = false, showPrompt = false): ReactNode {
    const id = `${input.itemId}:${input.id}`;
    const draft = editor.drafts[id];
    const value = draft ? draft.value : input.value;
    const label =
      (input.format === 'written_response' && !showPrompt ? 'Your answer' : input.label) +
      (input.required ? ' (required)' : '');

    if (!editable) {
      const result = feedback.get(id);
      const status = result ? feedbackLabels[result.outcome] : null;
      return (
        <Field key={id}>
          <p className="text-sm font-medium">{input.label}</p>
          <p className="whitespace-pre-wrap wrap-anywhere flex items-center gap-2">
            <span>{answerLabel(input.value, input.choices) || 'Unanswered'}</span>
            {status && <Badge variant={status.variant}>{status.text}</Badge>}
          </p>
          {result && result.solutions.length > 0 && (
            <p className="text-sm text-muted-foreground whitespace-pre-wrap wrap-anywhere">
              {result.solutions.length === 1 ? 'Accepted answer: ' : 'Accepted answers: '}
              {result.solutions.join(' - ')}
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
            asText(input.value).trim() &&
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

    if (inline && !draft && input.revision === 0) return null;

    const control = { id, value: asText(value), disabled: busy, 'aria-required': input.required };

    return (
      <Field key={id} data-disabled={busy}>
        {isAdditionalTaskType(input.format) && (
          <AdditionalAnswerControl
            id={id}
            label={label}
            format={input.format}
            choices={input.choices}
            value={value}
            disabled={busy}
            onChange={(next) => editor.change(input, next)}
          />
        )}
        {!inline && !isAdditionalTaskType(input.format) && (
          <>
            {input.kind !== 'text' ? (
              <FieldTitle id={`${id}-label`}>{label}</FieldTitle>
            ) : (
              <FieldLabel htmlFor={id}>{label}</FieldLabel>
            )}
            {input.kind !== 'text' ? (
              <ChoiceAnswer
                {...control}
                choices={input.choices}
                onValueChange={(value) => editor.change(input, value)}
              />
            ) : input.format === 'fill_blanks' ? (
              <Input
                {...control}
                maxLength={500}
                onChange={(event) => editor.change(input, event.target.value)}
              />
            ) : (
              <WrittenAnswer
                {...control}
                onChange={(event) => editor.change(input, event.target.value)}
              />
            )}
          </>
        )}
        {inline && <FieldTitle>{input.label}</FieldTitle>}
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
              {answerLabel(input.value, input.choices) || 'Unanswered'}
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
          <FieldDescription>Saving...</FieldDescription>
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
        {assignment.tasks.map((task, index) => {
          const inputs = work.inputs.filter((input) => input.itemId === task.id);
          const inline = Boolean(
            editable &&
            task.passage &&
            inputs.every((input) => input.kind === 'text' && input.format === 'fill_blanks') &&
            matchesBlankCount(task.passage, inputs.length)
          );
          return (
            <li key={task.id} className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
              <h2 className="m-0 break-words text-lg font-semibold">
                {index + 1}. {task.title}
              </h2>
              <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
              {task.hasImage && (
                <LabelingImage
                  src={homeworkImageUrl(assignment.id, task.id)}
                  description={task.prompt}
                  fields={inputs}
                />
              )}
              {task.passage &&
                (inline ? (
                  <InlineBlanks
                    passage={task.passage}
                    renderBlank={(number) => {
                      const input = inputs[number - 1];
                      const id = `${input.itemId}:${input.id}`;
                      const draft = editor.drafts[id];
                      return (
                        <BlankInput
                          number={number}
                          id={id}
                          value={asText(draft ? draft.value : input.value)}
                          disabled={busy}
                          aria-required={input.required}
                          onChange={(event) => editor.change(input, event.target.value)}
                        />
                      );
                    }}
                  />
                ) : (
                  <p className="whitespace-pre-wrap wrap-anywhere">{task.passage}</p>
                ))}
              <FieldGroup>
                {inputs.map((input) => answer(input, inline, task.questionSet))}
              </FieldGroup>
            </li>
          );
        })}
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
            ? 'Submitting...'
            : editor.attempt
              ? 'Retry submission'
              : 'Submit homework'}
        </Button>
      )}
    </div>
  );
}
