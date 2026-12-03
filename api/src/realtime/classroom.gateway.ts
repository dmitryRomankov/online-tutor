import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { WsResponse } from '@nestjs/websockets';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { Namespace, Socket } from 'socket.io';
import { z } from 'zod';
import { SessionRuntime } from '../auth/http/session-runtime.js';
import { ClassroomActivation } from '../lessons/application/classroom-activation.js';
import { ClassroomPresence } from '../lessons/application/classroom-presence.js';
import type { ClassroomConnection } from '../lessons/application/classroom-presence.js';
import { PostgresClassroomRelay } from './postgres-classroom-relay.js';

const subscribe = z.strictObject({ sessionId: z.uuid() });
const participantRoom = (id: string) => `lesson:${id}`;
const tutorRoom = (id: string) => `lesson:${id}:tutor`;

type StudentSubscription = {
  connection: ClassroomConnection;
  lastAttempt: number;
  admitted: boolean;
  renewal?: Promise<boolean>;
};

@WebSocketGateway({ namespace: '/classroom', transports: ['websocket'] })
export class ClassroomGateway {
  @WebSocketServer()
  private namespace!: Namespace;

  private readonly students = new WeakMap<Socket, StudentSubscription>();

  constructor(
    private readonly sessions: SessionRuntime,
    private readonly classroom: ClassroomActivation,
    private readonly relay: PostgresClassroomRelay,
    private readonly presence: ClassroomPresence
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
    const existing = this.students.get(socket);
    if (existing && existing.connection.sessionId !== sessionId) return { ok: false };
    try {
      const actor = await this.sessions.authenticate((socket.request as Request).sessionID);
      if (!(await this.classroom.canSubscribe(actor, sessionId))) return { ok: false };
      await this.relay.listen(
        ({ sessionId: id, kind }) => {
          const room = participantRoom(id);
          const destination = kind === 'answer' || kind === 'presence' ? tutorRoom(id) : room;
          this.namespace.to(destination).emit('classroom:changed', { sessionId: id, kind });
          if (kind === 'ended') this.namespace.in(room).socketsLeave([room, tutorRoom(id)]);
        },
        () => this.namespace.emit('classroom:relay-ready')
      );
      await socket.join(participantRoom(sessionId));
      if (actor.role === 'TUTOR') await socket.join(tutorRoom(sessionId));
      if (socket.connected && (await this.classroom.canSubscribe(actor, sessionId))) {
        if (actor.role === 'TUTOR' || (await this.joinStudent(socket, sessionId)))
          return { ok: true };
      }
    } catch {
      // Do not disclose membership or database errors on the socket.
    }
    await socket.leave(participantRoom(sessionId));
    await socket.leave(tutorRoom(sessionId));
    return { ok: false };
  }
  @SubscribeMessage('classroom:presence')
  async heartbeat(@ConnectedSocket() socket: Socket) {
    const student = this.students.get(socket);
    if (
      !socket.connected ||
      !student ||
      !socket.rooms.has(participantRoom(student.connection.sessionId))
    ) {
      return { ok: false };
    }
    return { ok: await this.renew(socket, student) };
  }

  private async joinStudent(socket: Socket, sessionId: string) {
    if (!socket.connected) return false;
    const current = this.students.get(socket);
    if (current && current.connection.sessionId !== sessionId) return false;
    const student = current ?? {
      connection: { sessionId, connectionId: randomUUID() },
      lastAttempt: Number.NEGATIVE_INFINITY,
      admitted: false,
    };
    if (!current) {
      this.students.set(socket, student);
      socket.once('disconnect', () => {
        this.students.delete(socket);
        void Promise.resolve(student.renewal)
          .then(() => this.presence.leave(student.connection))
          .catch(() => {});
      });
    }
    const admitted = await this.renew(socket, student);
    if (!admitted) await socket.leave(participantRoom(sessionId));
    return admitted && socket.connected;
  }

  private renew(socket: Socket, student: StudentSubscription) {
    if (student.renewal) return student.renewal;
    const now = performance.now();
    if (now - student.lastAttempt < 3000) return Promise.resolve(student.admitted);
    student.lastAttempt = now;
    student.renewal = this.sessions
      .authenticate((socket.request as Request).sessionID)
      .then((actor) => this.presence.renew(actor, student.connection))
      .catch(() => false)
      .then((admitted) => {
        student.renewal = undefined;
        student.admitted = admitted;
        return admitted;
      });
    return student.renewal;
  }
}
