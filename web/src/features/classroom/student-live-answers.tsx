'use client';

import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { RestoredContent } from './classroom-recovery';
import type { ClassroomSnapshot } from './classroom-api';
import { answerIsActive, draftKey, needsConfirmation } from './answer-drafts';
import type { Activity, AnswerDraft, AnswerInput, ConfirmedAnswer } from './answer-drafts';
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
  const hidden = Object.entries(editor.drafts).filter(
    ([, entry]) => !answerIsActive(session, entry)
  );

  function renderEditor(item: Activity) {
    const task = item.task;
    const format = task?.format;
    if (!format || !supported.includes(format) || !task?.inputs?.length) return null;
    return (
      <div className="space-y-4 border-t border-input pt-4">
        <p className="text-sm text-muted-foreground">
          Answers save as you work. Your tutor can see each saved update.
        </p>
        {task.inputs.map((input) => {
          const key = draftKey(item.id, input.id);
          const saved = editor.savedAnswer(item, item.id, input.id);
          return (
            <AnswerField
              key={key}
              input={input}
              format={format}
              saved={saved}
              draft={editor.drafts[key]}
              connected={connected}
              ready={editor.ready}
              activation={session.activationRevision}
              onChange={(value) => editor.change(item, input, value)}
              onResume={() => editor.resume(key, item)}
              onDiscard={() => editor.discard(key)}
            />
          );
        })}
      </div>
    );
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
                    {item?.task?.title && `${item.task.title} · `}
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
  saved: ConfirmedAnswer;
  draft?: AnswerDraft;
  connected: boolean;
  ready: boolean;
  activation: number;
  onChange: (value: string | null) => void;
  onResume: () => void;
  onDiscard: () => void;
};

function AnswerField(props: FieldProps) {
  const { input, draft, saved, connected, activation, onChange } = props;
  const id = `live-${input.id}`;
  const statusId = `${id}-status`;
  const control = {
    id,
    value: (draft ? draft.value : saved.value) ?? '',
    disabled: !props.ready,
    'aria-describedby': statusId,
    'aria-invalid': draft?.phase === 'invalid' || undefined,
    className: 'min-h-11',
  };
  const status = saveStatus(draft, saved, connected, activation);

  return (
    <Field data-invalid={control['aria-invalid']} className="gap-2">
      <FieldLabel htmlFor={id}>{input.label}</FieldLabel>
      {input.kind === 'single_choice' ? (
        <NativeSelect {...control} onChange={(event) => onChange(event.target.value || null)}>
          <NativeSelectOption value="">Choose an answer</NativeSelectOption>
          {input.choices.map((choice) => (
            <NativeSelectOption key={choice.id} value={choice.id}>
              {choice.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : props.format === 'written_response' ? (
        <Textarea
          {...control}
          rows={4}
          maxLength={5000}
          onChange={(event) => onChange(event.target.value || null)}
        />
      ) : (
        <Input
          {...control}
          autoComplete="off"
          maxLength={500}
          onChange={(event) => onChange(event.target.value || null)}
        />
      )}
      <p
        id={statusId}
        role="status"
        className={
          draft?.phase === 'invalid' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
        }
      >
        {status}
      </p>
      {draft && <AnswerActions {...props} draft={draft} />}
    </Field>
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
  return 'Saving…';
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
          {canConfirm ? displayValue(input, saved.value) : 'Checking the latest answer…'}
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

function displayValue(input: AnswerInput | undefined, value: string | null) {
  return input?.choices.find((choice) => choice.id === value)?.label ?? value ?? 'No answer';
}
