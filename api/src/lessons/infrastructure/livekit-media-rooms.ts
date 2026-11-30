import { AccessToken, RoomServiceClient, TrackSource, ServerError } from 'livekit-server-sdk';
import { MediaRooms, SessionMediaError } from '../application/session-media.js';

const roomName = (sessionId: string) => `lesson-${sessionId}`;

export class LiveKitMediaRooms extends MediaRooms {
  private readonly client?: RoomServiceClient;
  private readonly serverUrl?: string;

  constructor(
    url?: string,
    private readonly key?: string,
    private readonly secret?: string
  ) {
    super();
    if (!url || !key || !secret) return;
    const endpoint = new URL(url);
    if (endpoint.protocol !== 'wss:') throw new Error('LIVEKIT_URL must use wss.');
    this.serverUrl = endpoint.toString();
    endpoint.protocol = 'https:';
    this.client = new RoomServiceClient(endpoint.toString(), key, secret, { requestTimeout: 3 });
  }

  async issue(sessionId: string, identity: string, displayName: string) {
    if (!this.serverUrl || !this.client) throw new SessionMediaError('media_unavailable');
    const room = roomName(sessionId);
    try {
      await this.client.createRoom({ name: room, maxParticipants: 2 });
    } catch (error) {
      if (!(error instanceof ServerError && error.code === 'already_exists')) throw error;
    }
    const token = new AccessToken(this.key, this.secret, {
      identity,
      name: displayName,
      ttl: '5m',
    });
    token.addGrant({
      roomJoin: true,
      room,
      canPublish: true,
      canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE],
      canSubscribe: true,
      canPublishData: false,
    });
    return { serverUrl: this.serverUrl, token: await token.toJwt() };
  }

  async close(sessionId: string, identities: readonly string[]) {
    if (!this.client) return;
    const client = this.client;
    const room = roomName(sessionId);
    // The cutoff must also cover tokens issued in the same second as End.
    const revokeTokenTs = BigInt(Math.floor(Date.now() / 1000) + 1);
    const revocations = await Promise.allSettled(
      identities.map((identity) =>
        this.ignoreMissing(() => client.removeParticipant(room, identity, { revokeTokenTs }))
      )
    );
    await this.ignoreMissing(() => client.deleteRoom(room));
    if (revocations.some((result) => result.status === 'rejected')) {
      throw new Error('LiveKit token revocation failed');
    }
  }

  private async ignoreMissing(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      if (!(error instanceof ServerError && error.code === 'not_found')) throw error;
    }
  }
}
