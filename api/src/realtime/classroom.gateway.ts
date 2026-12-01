import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { WsResponse } from '@nestjs/websockets';
import type { Request } from 'express';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { SessionRuntime } from '../auth/http/session-runtime.js';
import { ClassroomActivation } from '../lessons/application/classroom-activation.js';
import { PostgresClassroomRelay } from './postgres-classroom-relay.js';

const subscribe = z.strictObject({ sessionId: z.uuid() });
const participantRoom = (id: string) => `lesson:${id}`;
const tutorRoom = (id: string) => `lesson:${id}:tutor`;

@WebSocketGateway({ namespace: '/classroom', transports: ['websocket'] })
export class ClassroomGateway {
  @WebSocketServer()
  private namespace!: Namespace;

  constructor(
    private readonly sessions: SessionRuntime,
    private readonly classroom: ClassroomActivation,
    private readonly relay: PostgresClassroomRelay
  ) {}

  @SubscribeMessage('system:ping')
  ping(): WsResponse<{ status: string }> {
    return { event: 'system:pong', data: { status: 'ok' } };
  }

  @SubscribeMessage('classroom:subscribe')
  async subscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    const input = subscribe.safeParse(body);
    if (!input.success) return { ok: false };
    const { sessionId } = input.data;
    try {
      const actor = await this.sessions.authenticate((socket.request as Request).sessionID);
      if (!(await this.classroom.canSubscribe(actor, sessionId))) return { ok: false };
      await this.relay.listen(
        ({ sessionId: id, kind }) => {
          const room = participantRoom(id);
          const destination = kind === 'answer' ? tutorRoom(id) : room;
          this.namespace.to(destination).emit('classroom:changed', { sessionId: id, kind });
          if (kind === 'ended') this.namespace.in(room).socketsLeave([room, tutorRoom(id)]);
        },
        () => this.namespace.emit('classroom:relay-ready')
      );
      await socket.join(participantRoom(sessionId));
      if (actor.role === 'TUTOR') await socket.join(tutorRoom(sessionId));
      if (await this.classroom.canSubscribe(actor, sessionId)) return { ok: true };
    } catch {
      // Do not disclose membership or database errors on the socket.
    }
    await socket.leave(participantRoom(sessionId));
    await socket.leave(tutorRoom(sessionId));
    return { ok: false };
  }
}
