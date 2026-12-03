import { z } from 'zod';
import { apiUrl } from '@/lib/api';

const summary = z.object({
  id: z.uuid(),
  title: z.string(),
  participantName: z.string(),
  dueAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  status: z.enum(['assigned', 'overdue', 'submitted', 'reviewed', 'returned']),
});
const detail = summary.extend({
  tasks: z.array(
    z.object({
      id: z.uuid(),
      versionId: z.uuid(),
      title: z.string(),
      prompt: z.string(),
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
  detail: async (id: string, signal: AbortSignal) =>
    detail.parse(await request(`/${encodeURIComponent(id)}`, { signal })),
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
