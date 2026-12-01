import { apiUrl } from '@/lib/api';
import { ScheduleApiError } from '@/features/schedule/api';

export type FeedbackPublication =
  | { activationRevision: number; written?: never }
  | {
      activationRevision: number;
      written: { id: string; inputId: string; reviewedRevision: number; comment: string };
    };

export async function publishFeedback(
  sessionId: string,
  itemId: string,
  publication: FeedbackPublication
) {
  const { written, activationRevision } = publication;
  const path = written ? `comments/${written.id}` : 'automatic';
  const response = await fetch(`${apiUrl}/sessions/${sessionId}/items/${itemId}/feedback/${path}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(4500),
    body: JSON.stringify(
      written
        ? {
            activationRevision,
            inputId: written.inputId,
            reviewedRevision: written.reviewedRevision,
            comment: written.comment,
          }
        : { activationRevision }
    ),
  });
  if (response.status === 204) return;
  const body = await response.json().catch(() => null);
  throw new ScheduleApiError(
    response.status,
    body?.message ?? 'Could not confirm publication. Try again.',
    body?.code
  );
}
