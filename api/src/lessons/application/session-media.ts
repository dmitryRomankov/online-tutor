import type { UserIdentity } from '../../auth/application/authentication.js';

export type MediaCredentials = { serverUrl: string; token: string };

export abstract class MediaRooms {
  abstract issue(
    sessionId: string,
    identity: string,
    displayName: string
  ): Promise<MediaCredentials>;
  abstract close(sessionId: string, identities: readonly string[]): Promise<void>;
}

export interface SessionMediaRepository {
  withActiveParticipant<T>(
    actor: UserIdentity,
    sessionId: string,
    issue: () => Promise<T>
  ): Promise<T>;
}

export class SessionMediaError extends Error {
  constructor(readonly code: 'media_missing' | 'media_inactive' | 'media_unavailable') {
    super(code);
  }
}

export class SessionMedia {
  constructor(
    private readonly repository: SessionMediaRepository,
    private readonly rooms: MediaRooms
  ) {}

  credentials(actor: UserIdentity, sessionId: string) {
    return this.repository.withActiveParticipant(actor, sessionId, () =>
      this.rooms.issue(sessionId, actor.id, `${actor.name} ${actor.lastname}`)
    );
  }
}
