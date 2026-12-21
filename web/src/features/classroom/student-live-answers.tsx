'use client';

import { AdditionalAnswerControl } from '@/features/tasks/additional-answer-control';
import { answerLabel, asText, type AnswerValue } from '@/features/tasks/answer-value';
import { isAdditionalTaskType } from '@/features/tasks/api';
import { Check, X } from 'lucide-react';

import { BlankInput, InlineBlanks, matchesBlankCount } from '@/features/tasks/inline-blanks';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel, FieldTitle } from '@/components/ui/field';
import { TaskAnswerControl } from './task-answer-control';
import { RestoredContent } from './classroom-recovery';
import type { ClassroomSnapshot } from './classroom-api';
import { answerIsActive, draftKey, needsConfirmation } from './answer-drafts';
import type { Activity, AnswerDraft, AnswerInput, ConfirmedAnswer } from './answer-drafts';
import { useClassroomUnsaved } from './classroom-shell';
import { useLiveAnswerDrafts } from './useLiveAnswerDrafts';

const supported = ['single_choice', 'fill_blanks', 'written_response'];

export function StudentLiveAnswers({
  accountId,
  session,
  connected,
  sync,
}: {
  accountId: string;
  session: ClassroomSnapshot;
  connected: boolean;
  sync: () => Promise<unknown>;
}) {
  const storageKey = `live-answers:v1:${accountId}:${session.id}`;
  const editor = useLiveAnswerDrafts(storageKey, session, connected, sync);
  useClassroomUnsaved(Object.keys(editor.drafts).length > 0);
  const hidden = Object.entries(editor.drafts).filter(
    ([, entry]) => !answerIsActive(session, entry)
  );

  function renderEditor(item: Activity) {
    const task = item.task;
    const format = task?.format;
    if (
      !format ||
      (!supported.includes(format) && !isAdditionalTaskType(format)) ||
      !task?.inputs?.length
    )
      return null;
    const fields = task.inputs.map((input) => {
      const key = draftKey(item.id, input.id);
      const saved = editor.savedAnswer(item, item.id, input.id);
      const draft = editor.drafts[key];
      const result = item.answers.find((answer) => answer.inputId === input.id);
      const solution = item.automaticFeedback?.find((entry) => entry.inputId === input.id);
      const legacyMatches = input.choices.filter((choice) =>
        solution?.solutions.includes(choice.label)
      );
      const correctChoiceIds =
        solution?.correctChoiceIds ??
        (legacyMatches.length === 1 ? [legacyMatches[0].id] : undefined);
      const grade =
        !draft && saved.value && result?.revision === saved.revision
          ? (result.correctness ?? undefined)
          : undefined;
      const feedback =
        solution && (input.kind !== 'single_choice' || correctChoiceIds)
          ? { solutions: solution.solutions, correctChoiceIds, grade }
          : undefined;
      return {
        feedback,
        input,
        format,
        questionPrompt: task.questionSet ? input.label : undefined,
        saved,
        draft,
        connected,
        ready: editor.ready,
        activation: session.activationRevision,
        onChange: (value: AnswerValue) => editor.change(item, input, value),
        onResume: () => editor.resume(key, item),
        onDiscard: () => editor.discard(key),
      };
    });
    const blanks = new Map(fields.map((field) => [field.input.position, field]));
    const passage =
      format === 'fill_blanks' &&
      task.passage &&
      matchesBlankCount(task.passage, fields.length) &&
      fields.every(({ input }, index) => blanks.has(index + 1) && input.kind === 'text')
        ? task.passage
        : undefined;

    return {
      includesFeedback: fields.every((field) => Boolean(field.feedback)),
      includesPassage: Boolean(passage),
      content: (
        <div className="flex flex-col gap-4 border-t border-input pt-4">
          <p className="text-sm text-muted-foreground">
            Answers save as you work. Your tutor can see each saved update.
          </p>
          <span role="status" className="sr-only">
            {item.automaticFeedback ? 'Feedback released.' : ''}
          </span>
          {passage && (
            <InlineBlanks
              passage={passage}
              renderBlank={(number) => {
                const field = blanks.get(number);
                if (!field) return null;
                return (
                  <>
                    <BlankInput
                      number={number}
                      {...liveAnswerControl(field)}
                      onChange={(event) => field.onChange(event.target.value || null)}
                    />
                    <BlankFeedback {...field} />
                  </>
                );
              }}
            />
          )}
          {fields.map((field) => (
            <AnswerField key={field.input.id} {...field} inline={Boolean(passage)} />
          ))}
        </div>
      ),
    };
  }

  return (
    <>
      <RestoredContent
        session={session}
        renderEditor={renderEditor}
        hasDraft={(itemId) => Object.values(editor.drafts).some((draft) => draft.itemId === itemId)}
      />
      {editor.storageUnavailable && (
        <p
          role="alert"
          className="rounded-lg border border-input bg-card p-3 text-sm text-destructive"
        >
          This browser could not store drafts. Keep this page open until your answers are saved.
        </p>
      )}
      {hidden.length > 0 && (
        <aside
          aria-label="Unsaved drafts"
          className="space-y-2 rounded-2xl border border-input bg-card p-4 sm:p-6"
        >
          <h2 className="font-semibold">Unsaved drafts</h2>
          <p className="text-sm text-muted-foreground">
            {session.state === 'ended'
              ? 'The lesson ended before these changes were confirmed.'
              : 'Your tutor moved to another activity. You can review these drafts if it reopens.'}
          </p>
          <ul className="space-y-2">
            {hidden.map(([key, draft]) => {
              const item = session.items.find((candidate) => candidate.id === draft.itemId);
              const field = item?.task?.inputs?.find((input) => input.id === draft.inputId);
              return (
                <li key={key} className="wrap-anywhere whitespace-pre-wrap text-sm">
                  <strong>
                    {item?.task?.title && `${item.task.title} - `}
                    {draft.label}
                  </strong>
                  <div>{displayValue(field, draft.value)}</div>
                  {draft.phase === 'failed' && draft.request && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!connected}
                      className="mt-1 min-h-11 phone:w-full"
                      onClick={() => item && editor.resume(key, item)}
                    >
                      Check whether it saved
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </aside>
      )}
    </>
  );
}

type FieldProps = {
  input: AnswerInput;
  format: string;
  questionPrompt?: string;
  saved: ConfirmedAnswer;
  feedback?: { solutions: string[]; correctChoiceIds?: string[]; grade?: boolean };
  draft?: AnswerDraft;
  connected: boolean;
  ready: boolean;
  activation: number;
  onChange: (value: AnswerValue) => void;
  onResume: () => void;
  onDiscard: () => void;
};

function liveAnswerControl({ input, draft, saved, ready, feedback }: FieldProps) {
  const id = `live-${input.id}`;
  return {
    id,
    value: asText(draft ? draft.value : saved.value),
    disabled: !ready,
    'aria-describedby': feedback ? `${id}-status ${id}-feedback` : `${id}-status`,
    className: cn(
      feedback?.grade === false && 'border-destructive bg-destructive-surface',
      feedback?.grade === true && 'border-emerald-600 bg-emerald-50'
    ),
    'aria-invalid': draft?.phase === 'invalid' || undefined,
  };
}

function AnswerField(props: FieldProps & { inline: boolean }) {
  const { input, draft, saved, connected, activation, onChange, inline } = props;
  const control = liveAnswerControl(props);
  const { id } = control;
  const answerFormat = props.format === 'written_response' ? 'written_response' : 'fill_blanks';
  const status = saveStatus(draft, saved, connected, activation);

  return (
    <Field data-invalid={control['aria-invalid']} hidden={inline && !status} className="gap-2">
      {isAdditionalTaskType(props.format) && (
        <AdditionalAnswerControl
          id={id}
          label={input.label}
          format={props.format}
          choices={input.choices}
          value={draft ? draft.value : saved.value}
          disabled={control.disabled}
          onChange={onChange}
          choiceFeedback={
            props.feedback?.correctChoiceIds
              ? {
                  correctChoiceIds: props.feedback.correctChoiceIds,
                  grade: props.feedback.grade,
                }
              : undefined
          }
        />
      )}
      {!inline && !isAdditionalTaskType(props.format) && (
        <>
          {input.kind === 'single_choice' ? (
            <FieldTitle id={`${id}-label`}>{input.label}</FieldTitle>
          ) : (
            <FieldLabel htmlFor={id}>
              {props.format === 'written_response'
                ? (props.questionPrompt ?? 'Your answer')
                : input.label}
            </FieldLabel>
          )}
          <TaskAnswerControl
            {...control}
            aria-label={
              props.questionPrompt && props.format === 'written_response'
                ? props.questionPrompt
                : undefined
            }
            format={input.kind === 'single_choice' ? 'single_choice' : answerFormat}
            choiceFeedback={
              props.feedback?.correctChoiceIds
                ? {
                    correctChoiceIds: props.feedback.correctChoiceIds,
                    grade: props.feedback.grade,
                  }
                : undefined
            }
            choices={input.kind === 'single_choice' ? input.choices : undefined}
            onChange={(value) => onChange(value || null)}
          />
        </>
      )}
      {!inline &&
        (input.kind !== 'single_choice' ||
          (isAdditionalTaskType(props.format) && props.format !== 'true_false')) && (
          <BlankFeedback {...props} />
        )}
      {input.kind === 'single_choice' && props.feedback && (
        <span id={`${id}-feedback`} role="status" className="sr-only">
          {props.feedback.grade === true
            ? 'Correct'
            : props.feedback.grade === false
              ? 'Incorrect'
              : ''}
        </span>
      )}
      <p
        id={`${id}-status`}
        role="status"
        className={
          draft?.phase === 'invalid'
            ? 'text-sm text-destructive'
            : 'text-sm text-muted-foreground empty:hidden'
        }
      >
        {inline && status ? `${input.label}: ${status}` : status}
      </p>
      {draft && <AnswerActions {...props} draft={draft} />}
    </Field>
  );
}

function BlankFeedback({ input, feedback }: FieldProps) {
  if (!feedback) return null;
  return (
    <span
      id={`live-${input.id}-feedback`}
      role="status"
      className="mx-1 text-sm font-medium wrap-anywhere"
    >
      {feedback.grade === true && (
        <>
          <Check className="inline size-4 align-text-bottom text-emerald-700" aria-hidden="true" />
          <span className="sr-only">Correct</span>
        </>
      )}
      {feedback.grade === false && (
        <>
          <X className="inline size-4 align-text-bottom text-destructive" aria-hidden="true" />
          <span className="sr-only">Incorrect. </span>
        </>
      )}
      {feedback.grade !== true && `Accepted: ${feedback.solutions.join(' - ')}`}
    </span>
  );
}

function saveStatus(
  draft: AnswerDraft | undefined,
  saved: ConfirmedAnswer,
  connected: boolean,
  activation: number
) {
  if (!draft) return saved.revision ? 'Saved' : '';
  if (!connected) return 'Offline or reconnecting. Changes are not yet confirmed.';
  if (needsConfirmation(draft, saved)) return 'A newer answer was saved. Review both versions.';
  if (draft.phase === 'failed') return 'Save could not be confirmed.';
  if (draft.phase === 'invalid') return 'This answer could not be saved. Check it and try again.';
  if (draft.phase === 'inactive' || draft.activationRevision !== activation)
    return 'This draft is from an earlier activity.';
  return 'Saving...';
}

function AnswerActions({
  input,
  draft,
  saved,
  connected,
  activation,
  onResume,
  onDiscard,
}: FieldProps & { draft: AnswerDraft }) {
  if (needsConfirmation(draft, saved)) {
    const canConfirm = connected && saved.revision > draft.baseRevision;
    return (
      <div className="space-y-2 rounded-lg border border-info bg-info-surface p-3">
        <p className="text-sm">Saved answer</p>
        <p className="wrap-anywhere whitespace-pre-wrap text-sm font-medium">
          {canConfirm ? displayValue(input, saved.value) : 'Checking the latest answer...'}
        </p>
        <p className="text-sm">Your draft</p>
        <p className="wrap-anywhere whitespace-pre-wrap text-sm font-medium">
          {displayValue(input, draft.value)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 phone:w-full"
            disabled={!canConfirm}
            onClick={onDiscard}
          >
            Keep saved answer
          </Button>
          <Button
            type="button"
            className="min-h-11 phone:w-full"
            disabled={!canConfirm}
            onClick={onResume}
          >
            Overwrite saved answer
          </Button>
        </div>
      </div>
    );
  }

  if (draft.phase === 'failed') {
    return (
      <Button
        type="button"
        variant="outline"
        className="min-h-11 justify-self-start phone:w-full"
        disabled={!connected}
        onClick={onResume}
      >
        Retry save
      </Button>
    );
  }
  if (!draft.request && (draft.phase === 'inactive' || draft.activationRevision !== activation)) {
    return (
      <Button
        type="button"
        variant="outline"
        className="min-h-11 justify-self-start phone:w-full"
        disabled={!connected || draft.activationRevision === activation}
        onClick={onResume}
      >
        Use this draft
      </Button>
    );
  }
  return null;
}

function displayValue(input: AnswerInput | undefined, value: AnswerValue) {
  return answerLabel(value, input?.choices ?? []) || 'No answer';
}
