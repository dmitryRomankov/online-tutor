import { jest } from '@jest/globals';
import { RoomServiceClient, TokenVerifier } from 'livekit-server-sdk';
import { LiveKitMediaRooms } from '../src/lessons/infrastructure/livekit-media-rooms.js';

const key = 'test-api-key';
const secret = 'test-secret-for-local-signing-only';
const session = '5a746f3b-971b-4ba2-bfaa-e635868c3917';
const room = `lesson-${session}`;

describe('LiveKit media adapter', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('issues a five-minute token with only the assigned media grants', async () => {
    const create = jest
      .spyOn(RoomServiceClient.prototype, 'createRoom')
      .mockResolvedValue({} as Awaited<ReturnType<RoomServiceClient['createRoom']>>);
    const provider = new LiveKitMediaRooms('wss://test.livekit.example', key, secret);
    const credentials = await provider.issue(session, 'student-id', 'Alex Rivera');
    expect(create).toHaveBeenCalledWith({ name: room, maxParticipants: 2 });
    expect(credentials.serverUrl).toBe('wss://test.livekit.example/');
    const payload = await new TokenVerifier(key, secret).verify(credentials.token);
    expect(payload).toMatchObject({
      sub: 'student-id',
      name: 'Alex Rivera',
      video: {
        room,
        roomJoin: true,
        canPublish: true,
        canPublishSources: ['camera', 'microphone'],
        canSubscribe: true,
        canPublishData: false,
      },
    });
    expect(payload.video).not.toHaveProperty('roomAdmin');
    expect(payload.video).not.toHaveProperty('roomRecord');
    expect(payload.video).not.toHaveProperty('roomCreate');
    const { nbf, exp } = JSON.parse(
      Buffer.from(credentials.token.split('.')[1], 'base64url').toString('utf8')
    );
    expect(exp - nbf).toBeGreaterThanOrEqual(299);
    expect(exp - nbf).toBeLessThanOrEqual(300);
    jest.useFakeTimers({ now: (exp + 60) * 1000 });
    try {
      await expect(new TokenVerifier(key, secret).verify(credentials.token)).rejects.toMatchObject({
        code: 'ERR_JWT_EXPIRED',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('revokes both identities before deleting the room and can retry a provider failure', async () => {
    const remove = jest.spyOn(RoomServiceClient.prototype, 'removeParticipant').mockResolvedValue();
    const removeRoom = jest
      .spyOn(RoomServiceClient.prototype, 'deleteRoom')
      .mockRejectedValueOnce(new Error('provider timeout'))
      .mockResolvedValue();
    const provider = new LiveKitMediaRooms('wss://test.livekit.example', key, secret);
    const identities = ['tutor-id', 'student-id'];
    await expect(provider.close(session, identities)).rejects.toThrow('provider timeout');
    await expect(provider.close(session, identities)).resolves.toBeUndefined();
    for (const id of identities) {
      expect(remove).toHaveBeenCalledWith(room, id, { revokeTokenTs: expect.any(BigInt) });
    }
    expect(removeRoom).toHaveBeenCalledTimes(2);
    expect(removeRoom).toHaveBeenLastCalledWith(room);
    expect(remove.mock.invocationCallOrder[1]).toBeLessThan(removeRoom.mock.invocationCallOrder[0]);
  });
});
