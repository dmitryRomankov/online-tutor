import type { UserIdentity } from '../../auth/application/authentication.js';
import { LessonError, requireTutor } from './lessons.js';
import type { MediaRooms } from './session-media.js';

export interface SessionVersion {
  id: string;
  state: 'scheduled' | 'active' | 'ended' | 'cancelled';
  version: { id: string; number: number; title: string; activityCount: number } | null;
}

export interface SessionVersionsRepository {
  getSessionVersion(tutorId: string, id: string): Promise<SessionVersion | undefined>;
  startSession(tutorId: string, id: string): Promise<SessionVersion | undefined>;
  endSession(
    tutorId: string,
    id: string
  ): Promise<(SessionVersion & { participantIds: string[] }) | undefined>;
}

export class SessionVersions {
  constructor(
    private readonly repository: SessionVersionsRepository,
    private readonly media: MediaRooms
  ) {}

  async get(actor: UserIdentity, id: string) {
    return this.publicVersion(await this.repository.getSessionVersion(requireTutor(actor), id));
  }

  async start(actor: UserIdentity, id: string) {
    return this.publicVersion(await this.repository.startSession(requireTutor(actor), id));
  }

  async end(actor: UserIdentity, id: string) {
    const ended = await this.repository.endSession(requireTutor(actor), id);
    if (!ended) throw new LessonError('not_found');
    const version = this.publicVersion(ended);
    try {
      await this.media.close(id, ended.participantIds);
      return version;
    } catch {
      return { ...version, mediaCleanup: 'pending' as const };
    }
  }

  private publicVersion(result?: SessionVersion): SessionVersion {
    if (!result) throw new LessonError('not_found');
    const { id, state, version } = result;
    return { id, state, version };
  }
}
