import { answerValue, sameAnswer, type AnswerValue } from '@/features/tasks/answer-value';
import { z } from 'zod';
import type { ClassroomSnapshot } from './classroom-api';
import { answerEdit } from './live-answer-api';

const draft = z.object({
  itemId: z.uuid(),
  inputId: z.uuid(),
  label: z.string(),
  value: answerValue,
  baseRevision: z.number().int().nonnegative(),
  activationRevision: z.number().int().positive(),
  started: z.number(),
  due: z.number(),
  phase: z.enum(['failed', 'conflict', 'inactive', 'invalid']).optional(),
  request: answerEdit.optional(),
});

export type AnswerDraft = z.infer<typeof draft>;
export type AnswerDrafts = Record<string, AnswerDraft>;
export type Activity = ClassroomSnapshot['items'][number];
export type AnswerInput = NonNullable<NonNullable<Activity['task']>['inputs']>[number];
export type ConfirmedAnswer = { value: AnswerValue; revision: number };

export const draftKey = (itemId: string, inputId: string) => `${itemId}:${inputId}`;
const savedDrafts = z.array(draft);

export function loadDrafts(storageKey: string): AnswerDrafts {
  const values = savedDrafts.parse(JSON.parse(sessionStorage.getItem(storageKey) ?? '[]'));
  return Object.fromEntries(values.map((entry) => [draftKey(entry.itemId, entry.inputId), entry]));
}

export function persistDrafts(storageKey: string, drafts: AnswerDrafts) {
  const values = Object.values(drafts);
  if (values.length) sessionStorage.setItem(storageKey, JSON.stringify(values));
  else sessionStorage.removeItem(storageKey);
}

export function confirmedAnswer(item: Activity | undefined, inputId: string): ConfirmedAnswer {
  const saved = item?.answers.find((answer) => answer.inputId === inputId);
  const kind = item?.task?.inputs?.find((input) => input.id === inputId)?.kind;
  const ids = saved?.choices.map(({ id }) => id) ?? [];
  if (kind === 'multi_choice') ids.sort();
  const value =
    kind === 'multi_choice' || kind === 'ordered_choices'
      ? ids.length
        ? ids
        : null
      : (saved?.text ?? ids[0] ?? null);
  return { value, revision: saved?.revision ?? 0 };
}

export function answerIsActive(session: ClassroomSnapshot, entry: AnswerDraft) {
  return (
    session.state === 'active' &&
    session.items.some(
      (item) =>
        item.active &&
        item.id === entry.itemId &&
        item.task?.inputs?.some((input) => input.id === entry.inputId)
    )
  );
}

export function needsConfirmation(entry: AnswerDraft, saved: ConfirmedAnswer) {
  return (
    !entry.request &&
    (entry.phase === 'conflict' ||
      (saved.revision > entry.baseRevision && !sameAnswer(saved.value, entry.value)))
  );
}
