import { z } from 'zod';
import type { UserIdentity } from '../auth/application/authentication.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());

const assignmentInput = z.strictObject({
  id: uuid,
  connectionId: uuid,
  title: z.string().trim().min(1).max(200),
  taskVersionIds: z
    .array(uuid)
    .min(1)
    .max(50)
    .refine((ids) => new Set(ids).size === ids.length),
  dueAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value).toISOString())
    .nullable(),
});

export type AssignmentInput = z.infer<typeof assignmentInput>;

export type HomeworkSummary = {
  id: string;
  title: string;
  dueAt: Date | null;
  createdAt: Date;
  participantName: string;
  status: 'assigned' | 'overdue' | 'submitted' | 'reviewed' | 'returned';
};

export type HomeworkDetail = HomeworkSummary & {
  tasks: {
    id: string;
    versionId: string;
    title: string;
    prompt: string;
    passage: string | null;
    choices: string[];
  }[];
};

export class HomeworkError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}
export interface HomeworkRepository {
  list(actor: UserIdentity): Promise<HomeworkSummary[]>;
  detail(actor: UserIdentity, id: string): Promise<HomeworkDetail | undefined>;
  assign(actor: UserIdentity, input: AssignmentInput): Promise<HomeworkDetail>;
}

export class Homework {
  constructor(private readonly repository: HomeworkRepository) {}

  list(actor: UserIdentity) {
    return this.repository.list(actor);
  }

  async detail(actor: UserIdentity, id: string) {
    const assignment = await this.repository.detail(actor, id);
    if (!assignment) throw new HomeworkError(404, 'homework_missing', 'Homework is unavailable.');
    return assignment;
  }

  assign(actor: UserIdentity, body: unknown) {
    if (actor.role !== 'TUTOR')
      throw new HomeworkError(403, 'homework_forbidden', 'Tutor profile required.');
    const input = assignmentInput.safeParse(body);
    if (!input.success)
      throw new HomeworkError(
        400,
        'homework_invalid',
        'Check the title, student, tasks, and deadline.'
      );
    return this.repository.assign(actor, input.data);
  }
}
