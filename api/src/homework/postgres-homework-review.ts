import type { PoolClient } from 'pg';
import { HomeworkError } from './homework.js';
import type { AnswerTarget, ReviewInput } from './homework.js';

export async function saveHomeworkReview(
  client: PoolClient,
  tutorId: string,
  target: AnswerTarget,
  commentId: string,
  input: ReviewInput
) {
  const {
    rows: [answer],
  } = await client.query<{
    responseId: string;
    linkId: string;
  }>(
    `SELECT lr.response_revision_id AS "responseId", link.id AS "linkId"
     FROM public.homework_assignments a
     JOIN public.tutor_students link ON link.id = a.tutor_student_id
     JOIN public.homework_revisions hr ON hr.assignment_id = a.id
     JOIN public.homework_items hi ON hi.assignment_id = a.id
     JOIN public.task_versions tv ON tv.id = hi.task_version_id
     JOIN public.latest_responses lr ON lr.homework_revision_id = hr.id AND lr.homework_item_id = hi.id
     WHERE a.id = $1 AND link.tutor_id = $2 AND hr.id = $3 AND hr.submitted_at IS NOT NULL
       AND hi.id = $4 AND lr.input_id = $5 AND lr.revision_no = $6 AND lr.is_answered
       AND tv.type_code = 'written_response'`,
    [target.id, tutorId, input.revisionId, target.itemId, target.inputId, input.expectedRevision]
  );
  if (!answer)
    throw new HomeworkError(404, 'homework_missing', 'Submitted written answer is unavailable.');

  // Lock the retry ID across transactions, including retries targeting different answers.
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('homework-comment:' || $1::uuid::text, 0))",
    [commentId]
  );
  const {
    rows: [prior],
  } = await client.query<{ responseId: string; comment: string }>(
    'SELECT response_revision_id AS "responseId", comment FROM public.homework_feedback_comments WHERE id = $1',
    [commentId]
  );
  if (prior) {
    if (prior.responseId !== answer.responseId || prior.comment !== input.comment)
      throw new HomeworkError(409, 'homework_conflict', 'Feedback request has changed.');
    return;
  }

  await client.query('SELECT private.require_link($1)', [answer.linkId]);
  const { rowCount } = await client.query(
    `SELECT id FROM public.homework_revisions WHERE id = $1 AND submitted_at IS NOT NULL
       AND returned_at IS NULL FOR UPDATE`,
    [input.revisionId]
  );
  if (!rowCount) throw new HomeworkError(409, 'homework_locked', 'This submission is read-only.');
  await client.query(
    'INSERT INTO public.homework_feedback_comments (id, response_revision_id, comment) VALUES ($1, $2, $3)',
    [commentId, answer.responseId, input.comment]
  );
}
