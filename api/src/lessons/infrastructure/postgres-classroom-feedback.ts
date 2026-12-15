import { taskTypes } from '../../tasks/application/tasks.js';
import type { Pool, PoolClient } from 'pg';
import type {
  ClassroomFeedbackRepository,
  FeedbackTarget,
  WrittenFeedback,
} from '../application/classroom-feedback.js';
import { LessonError } from '../application/lessons.js';

export class PostgresClassroomFeedback implements ClassroomFeedbackRepository {
  constructor(private readonly pool?: Pool) {}

  release(tutorId: string, target: FeedbackTarget) {
    return this.withActiveItem(tutorId, target, async (client, format) => {
      if (format === 'written_response' || !taskTypes.some((type) => type === format)) {
        throw new LessonError('invalid_feedback');
      }
      await client.query(
        'INSERT INTO public.feedback_releases(session_item_id) VALUES ($1) ON CONFLICT DO NOTHING',
        [target.itemId]
      );
    });
  }

  publish(tutorId: string, target: FeedbackTarget, feedback: WrittenFeedback) {
    return this.withActiveItem(tutorId, target, async (client, format) => {
      if (format !== 'written_response') throw new LessonError('invalid_feedback');

      const {
        rows: [revision],
      } = await client.query<{ id: string }>(
        `SELECT revision.id
         FROM public.responses answer
         JOIN public.response_revisions revision ON revision.response_id = answer.id
         WHERE answer.session_item_id = $1 AND answer.input_id = $2 AND revision.revision_no = $3
           AND private.trim_answer(revision.text_value) <> ''`,
        [target.itemId, feedback.inputId, feedback.reviewedRevision]
      );
      if (!revision) throw new LessonError('not_found');

      const inserted = await client.query(
        `INSERT INTO public.live_feedback_comments(id, response_revision_id, comment, released_at)
         VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING RETURNING id`,
        [feedback.id, revision.id, feedback.comment]
      );
      if (inserted.rowCount) return;
      const replay = await client.query(
        `SELECT 1 FROM public.live_feedback_comments
         WHERE id = $1 AND response_revision_id = $2 AND comment = $3 AND released_at IS NOT NULL`,
        [feedback.id, revision.id, feedback.comment]
      );
      if (!replay.rowCount) throw new LessonError('feedback_conflict');
    });
  }

  private async withActiveItem(
    tutorId: string,
    { sessionId, itemId, activationRevision }: FeedbackTarget,
    write: (client: PoolClient, format: string | null) => Promise<void>
  ) {
    const client = await this.pool?.connect().catch(() => undefined);
    if (!client) throw new LessonError('unavailable');
    try {
      await client.query('BEGIN');
      const ownership = await client.query(
        `SELECT 1 FROM public.session_items item
         JOIN public.sessions session ON session.id = item.session_id
         JOIN public.tutor_students link ON link.id = session.tutor_student_id
         WHERE session.id = $1 AND item.id = $2 AND link.tutor_id = $3`,
        [sessionId, itemId, tutorId]
      );
      if (!ownership.rowCount) throw new LessonError('not_found');

      await client.query('SELECT private.lock_live_session($1)', [sessionId]);
      const {
        rows: [activity],
      } = await client.query<{ format: string | null }>(
        `SELECT task.type_code AS format FROM public.session_active_items active
         JOIN public.session_items item ON item.id = active.session_item_id
         JOIN public.session_content pin ON pin.session_id = active.session_id
         JOIN public.lesson_items lesson ON lesson.id = item.lesson_item_id
           AND lesson.lesson_version_id = pin.lesson_version_id
         LEFT JOIN public.task_versions task ON task.id = lesson.task_version_id
         WHERE active.session_id = $1 AND item.id = $2 AND active.activation_revision = $3`,
        [sessionId, itemId, activationRevision]
      );
      if (!activity) throw new LessonError('feedback_inactive');

      await write(client, activity.format);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error instanceof LessonError) throw error;
      if (error && typeof error === 'object' && 'code' in error && error.code === '23514') {
        throw new LessonError('feedback_inactive');
      }
      throw new LessonError('unavailable');
    } finally {
      client.release();
    }
  }
}
