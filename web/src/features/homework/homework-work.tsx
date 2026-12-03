'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import type { HomeworkDetail, HomeworkInput, HomeworkWork } from './api';
import { useHomeworkWork } from './useHomeworkWork';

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

  function answer(input: HomeworkInput): ReactNode {
    const id = `${input.itemId}:${input.id}`;
    const draft = editor.drafts[id];
    const value = draft ? (draft.value ?? '') : (input.value ?? '');
    const label = input.label + (input.required ? ' (required)' : '');
    if (!editable) {
      return (
        <Field key={id}>
          <p className="text-sm font-medium">{input.label}</p>
          <p className="whitespace-pre-wrap wrap-anywhere">
            {input.choices.find((choice) => choice.id === input.value)?.label ??
              input.value ??
              'Unanswered'}
          </p>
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
