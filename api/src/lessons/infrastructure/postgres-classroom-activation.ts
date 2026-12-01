import type { Pool } from 'pg';
import type { UserIdentity } from '../../auth/application/authentication.js';
import type {
  ActivationSelection,
  ClassroomActivationRepository,
} from '../application/classroom-activation.js';
import { LessonError } from '../application/lessons.js';

export class PostgresClassroomActivation implements ClassroomActivationRepository {
  constructor(private readonly pool?: Pool) {}

  async canSubscribe(actor: UserIdentity, id: string) {
    const result = await this.pool?.query(
      `SELECT 1 FROM public.sessions s
       JOIN public.tutor_students l ON l.id = s.tutor_student_id
       JOIN public.users tutor ON tutor.id = l.tutor_id
       JOIN public.users student ON student.id = l.student_id
       WHERE s.id = $1 AND s.state_code = 'active' AND l.ended_at IS NULL
       AND tutor.retired_at IS NULL AND student.retired_at IS NULL
       AND $2::uuid = CASE WHEN $3 = 'TUTOR' THEN tutor.id ELSE student.id END`,
      [id, actor.id, actor.role]
    );
    return result?.rowCount === 1;
  }

  async activate(tutorId: string, sessionId: string, selection: ActivationSelection) {
    const client = await this.pool?.connect().catch(() => undefined);
    if (!client) throw new LessonError('unavailable');
    try {
      await client.query('BEGIN');
      const ownership = await client.query(
        `SELECT 1 FROM public.sessions s JOIN public.tutor_students l ON l.id = s.tutor_student_id
         WHERE s.id = $1 AND l.tutor_id = $2`,
        [sessionId, tutorId]
      );
      if (!ownership.rowCount) throw new LessonError('not_found');

      await client.query('SELECT private.lock_live_session($1)', [sessionId]);
      const {
        rows: [item],
      } = await client.query<{
        activeLessonItemId: string | null;
        revision: number;
      }>(
        `SELECT active_item.lesson_item_id AS "activeLessonItemId",
                COALESCE(active.activation_revision, 0) AS revision
         FROM public.session_content pin
         JOIN public.lesson_items lesson_item ON lesson_item.lesson_version_id = pin.lesson_version_id
         LEFT JOIN public.session_active_items active ON active.session_id = pin.session_id
         LEFT JOIN public.session_items active_item ON active_item.id = active.session_item_id
         WHERE pin.session_id = $1 AND lesson_item.id = $2`,
        [sessionId, selection.lessonItemId]
      );
      if (!item) throw new LessonError('not_found');
      if (item.activeLessonItemId === selection.lessonItemId) {
        await client.query('COMMIT');
        return item.revision;
      }
      if (item.revision !== selection.expectedRevision)
        throw new LessonError('activation_conflict');

      await client.query(
        `INSERT INTO public.session_items(session_id, lesson_item_id) VALUES ($1, $2)
         ON CONFLICT (session_id, lesson_item_id) DO NOTHING`,
        [sessionId, selection.lessonItemId]
      );
      const revision = item.revision + 1;
      await client.query(
        `INSERT INTO public.session_active_items(session_id, session_item_id, activation_revision)
         SELECT session_id, id, $3 FROM public.session_items WHERE session_id = $1 AND lesson_item_id = $2
         ON CONFLICT (session_id) DO UPDATE
         SET session_item_id = EXCLUDED.session_item_id, activation_revision = EXCLUDED.activation_revision`,
        [sessionId, selection.lessonItemId, revision]
      );
      await client.query('COMMIT');
      return revision;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error instanceof LessonError) throw error;
      if (error && typeof error === 'object' && 'code' in error && error.code === '23514') {
        throw new LessonError('classroom_inactive');
      }
      throw new LessonError('unavailable');
    } finally {
      client.release();
    }
  }
}
