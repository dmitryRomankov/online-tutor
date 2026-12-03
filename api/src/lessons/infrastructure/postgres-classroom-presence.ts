import type { Pool } from 'pg';
import type {
  ClassroomConnection,
  ClassroomPresenceRepository,
} from '../application/classroom-presence.js';

export class PostgresClassroomPresence implements ClassroomPresenceRepository {
  constructor(private readonly pool?: Pool) {}

  async renew({ sessionId, connectionId }: ClassroomConnection, studentId: string) {
    const result = await this.pool?.query<{ admitted: boolean }>(
      'SELECT private.renew_classroom_presence($1, $2, $3) AS admitted',
      [sessionId, studentId, connectionId]
    );
    return result?.rows[0]?.admitted === true;
  }

  async leave({ sessionId, connectionId }: ClassroomConnection) {
    await this.pool?.query('SELECT private.leave_classroom_presence($1, $2)', [
      sessionId,
      connectionId,
    ]);
  }
}
