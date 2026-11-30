import type { Pool, PoolClient } from 'pg';
import type { UserIdentity } from '../../auth/application/authentication.js';
import { SessionMediaError } from '../application/session-media.js';
import type { SessionMediaRepository } from '../application/session-media.js';

export class PostgresSessionMedia implements SessionMediaRepository {
  constructor(private readonly pool?: Pool) {}

  async withActiveParticipant<T>(
    actor: UserIdentity,
    sessionId: string,
    issue: () => Promise<T>
  ): Promise<T> {
    let client: PoolClient | undefined;
    try {
      if (!this.pool) throw new SessionMediaError('media_unavailable');
      client = await this.pool.connect();
      await client.query('BEGIN');
      const {
        rows: [booking],
      } = await client.query<{ link_id: string }>(
        `SELECT s.tutor_student_id AS link_id
         FROM public.sessions s
         JOIN public.tutor_students l ON l.id=s.tutor_student_id
         WHERE s.id=$1 AND $2::uuid=CASE WHEN $3='TUTOR' THEN l.tutor_id ELSE l.student_id END`,
        [sessionId, actor.id, actor.role]
      );
      if (!booking) throw new SessionMediaError('media_missing');
      // Match the lifecycle lock order. Serialize bounded room setup and token issuance with End.
      await client.query('SELECT private.require_link($1)', [booking.link_id]);
      const {
        rows: [session],
      } = await client.query<{ state_code: string }>(
        'SELECT state_code FROM public.sessions WHERE id=$1 FOR SHARE',
        [sessionId]
      );
      if (session?.state_code !== 'active') throw new SessionMediaError('media_inactive');
      const credentials = await issue();
      await client.query('COMMIT');
      return credentials;
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      if (error instanceof SessionMediaError) throw error;
      if (error instanceof Error && 'code' in error && error.code === '23514')
        throw new SessionMediaError('media_inactive');
      throw new SessionMediaError('media_unavailable');
    } finally {
      client?.release();
    }
  }
}
