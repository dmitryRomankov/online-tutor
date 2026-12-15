import { answerValue, sameAnswer } from '@/features/tasks/answer-value';
import { z } from 'zod';
import { apiUrl } from '@/lib/api';
import { ScheduleApiError } from '@/features/schedule/api';

export const answerEdit = z.object({
  clientEventId: z.uuid(),
  expectedRevision: z.number().int().nonnegative(),
  activationRevision: z.number().int().positive(),
  value: answerValue,
});

const answerReceipt = z.object({
  clientEventId: z.uuid(),
  revision: z.number().int().positive(),
  value: answerValue,
});

export type AnswerEdit = z.infer<typeof answerEdit>;
export type AnswerReceipt = z.infer<typeof answerReceipt>;

export async function saveLiveAnswer(
  sessionId: string,
  itemId: string,
  inputId: string,
  edit: AnswerEdit
) {
  const path = ['sessions', sessionId, 'items', itemId, 'answers', inputId]
    .map(encodeURIComponent)
    .join('/');
  const response = await fetch(`${apiUrl}/${path}`, {
    method: 'PUT',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(4500),
    body: JSON.stringify(edit),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ScheduleApiError(
      response.status,
      typeof body?.message === 'string' ? body.message : 'Could not save the answer.',
      typeof body?.code === 'string' ? body.code : undefined
    );
  }
  const receipt = answerReceipt.parse(body);
  if (
    receipt.clientEventId !== edit.clientEventId ||
    receipt.revision !== edit.expectedRevision + 1 ||
    !sameAnswer(receipt.value, edit.value)
  ) {
    throw new Error('Unexpected answer receipt.');
  }
  return receipt;
}
