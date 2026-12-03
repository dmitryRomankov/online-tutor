import { OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { z } from 'zod';

const classroomChange = z.object({
  sessionId: z.uuid(),
  kind: z.enum(['item', 'answer', 'feedback', 'presence', 'ended']),
});
type ClassroomChange = z.infer<typeof classroomChange>;

export class PostgresClassroomRelay implements OnModuleDestroy {
  private listener?: pg.Client;
  private connecting?: Promise<void>;
  private retry?: ReturnType<typeof setTimeout>;
  private stopped = false;

  constructor(private readonly url?: string) {}

  async listen(onChange: (change: ClassroomChange) => void, onReady: () => void) {
    if (!this.url || this.stopped || this.retry) return;
    if (this.connecting) return this.connecting;
    if (this.listener) return;
    this.connecting = this.connect(onChange, onReady);
    try {
      await this.connecting;
    } finally {
      this.connecting = undefined;
    }
  }

  private async connect(onChange: (change: ClassroomChange) => void, onReady: () => void) {
    const listener = new pg.Client({ connectionString: this.url, connectionTimeoutMillis: 2000 });
    this.listener = listener;
    const recover = () => {
      if (this.listener !== listener) return;
      this.listener = undefined;
      void listener.end().catch(() => {});
      if (this.stopped || this.retry) return;
      this.retry = setTimeout(() => {
        this.retry = undefined;
        void this.listen(onChange, onReady);
      }, 1000);
      this.retry.unref();
    };
    listener.on('error', recover);
    listener.on('end', recover);
    listener.on('notification', ({ payload }) => {
      if (!payload) return;
      let value: unknown;
      try {
        value = JSON.parse(payload);
      } catch {
        return;
      }
      const result = classroomChange.safeParse(value);
      if (result.success) onChange(result.data);
    });
    try {
      await listener.connect();
      await listener.query('LISTEN classroom_changes');
      onReady();
    } catch {
      recover();
    }
  }

  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.retry);
    const listener = this.listener;
    this.listener = undefined;
    await listener?.end().catch(() => {});
  }
}
