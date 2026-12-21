import { z } from 'zod';
import { apiUrl } from '@/lib/api';
import { ScheduleApiError, scheduleErrorMessage } from '@/features/schedule/api';

const snapshot = z.object({
  id: z.uuid(),
  state: z.enum(['scheduled', 'active', 'ended', 'cancelled']),
  title: z.string(),
  participantName: z.string(),
  scheduledStart: z.iso.datetime(),
  durationMinutes: z.number().int().positive(),
  version: z
    .object({
      id: z.uuid(),
      title: z.string(),
      number: z.number(),
      activityCount: z.number().nullable(),
    })
    .nullable(),
  activationRevision: z.number().int().nonnegative(),
  studentPresence: z.enum(['connected', 'disconnected']).optional(),
  taskProgress: z
    .object({
      itemId: z.uuid(),
      answered: z.number().int().nonnegative(),
      required: z.number().int().positive(),
      percent: z.number().min(0).max(100),
    })
    .optional(),
  queue: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        kind: z.string(),
        active: z.boolean(),
        revealed: z.boolean(),
      })
    )
    .optional(),
  items: z.array(
    z.object({
      id: z.uuid(),
      position: z.number(),
      kind: z.string(),
      active: z.boolean(),
      text: z.string().nullable(),
      link: z.url({ protocol: /^https$/ }).nullable(),
      hasImage: z.boolean(),
      task: z
        .object({
          title: z.string(),
          prompt: z.string(),
          passage: z.string().nullable(),
          format: z.string().optional(),
          questionSet: z.boolean().optional(),
          inputs: z
            .array(
              z.object({
                id: z.uuid(),
                label: z.string(),
                kind: z.string(),
                position: z.number().int().positive(),
                marker: z.object({ x: z.number(), y: z.number() }).nullish(),
                choices: z.array(z.object({ id: z.uuid(), label: z.string() })),
              })
            )
            .optional(),
        })
        .nullable(),
      answers: z.array(
        z.object({
          inputId: z.uuid(),
          label: z.string(),
          revision: z.number().int().positive(),
          text: z.string().nullable(),
          choices: z.array(z.object({ id: z.uuid(), label: z.string() })),
          correctness: z.boolean().nullable(),
        })
      ),
      automaticFeedback: z
        .array(
          z.object({
            inputId: z.uuid(),
            solutions: z.array(z.string()),
            correctChoiceIds: z.array(z.uuid()).optional(),
          })
        )
        .optional(),
      tutorAnswerKey: z
        .array(
          z.object({
            inputId: z.uuid(),
            solutions: z.array(z.string()),
            correctChoiceIds: z.array(z.uuid()).optional(),
          })
        )
        .optional(),
      feedback: z.array(
        z.object({
          id: z.uuid(),
          inputId: z.uuid(),
          revision: z.number().int().positive(),
          comment: z.string(),
        })
      ),
    })
  ),
});

export type ClassroomSnapshot = z.infer<typeof snapshot>;

export type ClassroomRead =
  | { snapshot: ClassroomSnapshot; accessError?: never }
  | { snapshot?: never; accessError: ScheduleApiError };

const stateUrl = (id: string) => `${apiUrl}/sessions/${encodeURIComponent(id)}/classroom-state`;

export const classroomImageUrl = (id: string, item: string) =>
  `${stateUrl(id)}/items/${encodeURIComponent(item)}/image`;

export async function readClassroom(id: string, signal: AbortSignal): Promise<ClassroomRead> {
  const response = await fetch(stateUrl(id), {
    credentials: 'include',
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
  });
  const body = await response.json().catch(() => null);
  if (response.ok) return { snapshot: snapshot.parse(body) };
  const error = new ScheduleApiError(
    response.status,
    typeof body?.message === 'string' ? body.message : 'Could not load the classroom. Try again.',
    typeof body?.code === 'string' ? body.code : undefined
  );
  // An access error replaces the previous snapshot, including any cached content.
  if (response.status >= 400 && response.status < 500) return { accessError: error };
  throw error;
}

export { scheduleErrorMessage as classroomErrorMessage };

export async function selectClassroomItem(
  id: string,
  lessonItemId: string,
  expectedRevision: number
) {
  const response = await fetch(`${apiUrl}/sessions/${encodeURIComponent(id)}/active-item`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lessonItemId, expectedRevision }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ScheduleApiError(
      response.status,
      typeof body?.message === 'string' ? body.message : 'Could not select the item. Try again.',
      typeof body?.code === 'string' ? body.code : undefined
    );
  }
  return z.object({ activationRevision: z.number().int().positive() }).parse(body);
}
