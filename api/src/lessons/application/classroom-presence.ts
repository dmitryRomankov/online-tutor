import type { UserIdentity } from '../../auth/application/authentication.js';

export interface ClassroomConnection {
  sessionId: string;
  connectionId: string;
}

export interface ClassroomPresenceRepository {
  renew(connection: ClassroomConnection, studentId: string): Promise<boolean>;
  leave(connection: ClassroomConnection): Promise<void>;
}

export class ClassroomPresence {
  constructor(private readonly repository: ClassroomPresenceRepository) {}

  renew(actor: UserIdentity, connection: ClassroomConnection) {
    if (actor.role !== 'STUDENT') return Promise.resolve(false);
    return this.repository.renew(connection, actor.id);
  }

  leave(connection: ClassroomConnection) {
    return this.repository.leave(connection);
  }
}
