import { answerValue, type AnswerValue } from '@/features/tasks/answer-value';
import { z } from 'zod';
import { apiUrl } from '@/lib/api';

const summary = z.object({
  id: z.uuid(),
  title: z.string(),
  participantName: z.string(),
  dueAt: z.iso.datetime().nullable(),
  submittedAt: z.iso.datetime().nullable().default(null),
  submittedLate: z.boolean().default(false),
  createdAt: z.iso.datetime(),
  status: z.enum(['assigned', 'overdue', 'submitted', 'reviewed', 'returned']),
});
const input = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  kind: z.string(),
  format: z.string(),
  label: z.string(),
  required: z.boolean(),
  marker: z.object({ x: z.number(), y: z.number() }).nullish(),
  revision: z.number().int().nonnegative(),
  value: answerValue,
  choices: z.array(z.object({ id: z.uuid(), label: z.string() })),
});
const work = z.object({ revisionId: z.uuid(), editable: z.boolean(), inputs: z.array(input) });
const receipt = z.object({
  clientEventId: z.uuid(),
  revision: z.number().int().positive(),
  value: answerValue,
});
export type HomeworkInput = z.infer<typeof input>;
export type HomeworkWork = z.infer<typeof work>;
export type AnswerEdit = {
  revisionId: string;
  clientEventId: string;
  expectedRevision: number;
  value: AnswerValue;
};
export type HomeworkSubmission = { revisionId: string; expectedRevisions: number[] };
const detail = summary.extend({
  canReview: z.boolean().optional(),
  work: work.nullable().default(null),
  feedback: z
    .object({
      revisionId: z.uuid(),
      inputs: z.array(
        z.object({
          itemId: z.uuid(),
          inputId: z.uuid(),
          answerRevision: z.number().int().positive().nullable(),
          outcome: z.enum(['correct', 'incorrect', 'unanswered', 'awaiting_review', 'reviewed']),
          solutions: z.array(z.string()),
          comments: z
            .array(z.object({ id: z.uuid(), comment: z.string(), createdAt: z.iso.datetime() }))
            .optional(),
        })
      ),
    })
    .nullish(),
  tasks: z.array(
    z.object({
      id: z.uuid(),
      versionId: z.uuid(),
      title: z.string(),
      prompt: z.string(),
      hasImage: z.boolean().optional(),
      questionSet: z.boolean().optional(),
      passage: z.string().nullable(),
      choices: z.array(z.string()),
    })
  ),
});
export class HomeworkApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}
async function request(path: string, options?: RequestInit) {
  const response = await fetch(`${apiUrl}/homework${path}`, { ...options, credentials: 'include' });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new HomeworkApiError(
      response.status,
      body?.code ?? '',
      body?.message ?? 'Homework is unavailable.'
    );
  return body;
}
export const homeworkApi = {
  list: async (signal: AbortSignal) => summary.array().parse(await request('', { signal })),
  detail: async (id: string, signal?: AbortSignal) =>
    detail.parse(await request(`/${encodeURIComponent(id)}`, { signal })),
  save: async (id: string, itemId: string, inputId: string, edit: AnswerEdit) =>
    receipt.parse(
      await request(`/${id}/items/${itemId}/inputs/${inputId}/answer`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(edit),
      })
    ),
  review: async (
    id: string,
    itemId: string,
    inputId: string,
    commentId: string,
    input: { revisionId: string; expectedRevision: number; comment: string }
  ) =>
    detail.parse(
      await request(`/${id}/items/${itemId}/inputs/${inputId}/comments/${commentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
    ),
  submit: async (id: string, submission: HomeworkSubmission) =>
    detail.parse(
      await request(`/${id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submission),
      })
    ),
  assign: async (input: {
    id: string;
    connectionId: string;
    taskVersionIds: string[];
    title: string;
    dueAt: string | null;
  }) =>
    detail.parse(
      await request('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
    ),
};
export type HomeworkSummary = z.infer<typeof summary>;

export type HomeworkDetail = z.infer<typeof detail>;

export const homeworkImageUrl = (id: string, itemId: string) =>
  `${apiUrl}/homework/${id}/items/${itemId}/image`;
