import { answerValueSchema, type AnswerValue } from '../tasks/application/answer-value.js';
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

const answerEdit = z.strictObject({
  revisionId: uuid,
  clientEventId: uuid,
  expectedRevision: z.number().int().min(0).max(2147483646),
  value: answerValueSchema,
});
const submission = z.strictObject({
  revisionId: uuid,
  expectedRevisions: z.array(z.number().int().min(0).max(2147483647)).min(1).max(2500),
});
export type AnswerEdit = z.infer<typeof answerEdit>;
export type Submission = z.infer<typeof submission>;
export type AnswerTarget = { id: string; itemId: string; inputId: string };
export type AnswerReceipt = { clientEventId: string; revision: number; value: AnswerValue };
export type HomeworkInput = {
  id: string;
  itemId: string;
  kind: string;
  format: string;
  label: string;
  required: boolean;
  marker?: { x: number; y: number } | null;
  revision: number;
  value: AnswerValue;
  choices: { id: string; label: string }[];
};
export type HomeworkWork = { revisionId: string; editable: boolean; inputs: HomeworkInput[] };

export type HomeworkSummary = {
  id: string;
  title: string;
  dueAt: Date | null;
  createdAt: Date;
  participantName: string;
  submittedAt: Date | null;
  submittedLate: boolean;
  status: 'assigned' | 'overdue' | 'submitted' | 'reviewed' | 'returned';
};

export const feedbackOutcomes = [
  'correct',
  'incorrect',
  'unanswered',
  'awaiting_review',
  'reviewed',
] as const;
const reviewInput = z.strictObject({
  revisionId: uuid,
  expectedRevision: z.number().int().min(1).max(2147483647),
  comment: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((value) => !value.includes(String.fromCharCode(0))),
});
export type ReviewInput = z.infer<typeof reviewInput>;
export type HomeworkComment = { id: string; comment: string; createdAt: string };
export type HomeworkFeedbackInput = {
  itemId: string;
  inputId: string;
  answerRevision: number | null;
  outcome: (typeof feedbackOutcomes)[number];
  solutions: string[];
  comments: HomeworkComment[];
};
export type HomeworkFeedback = { revisionId: string; inputs: HomeworkFeedbackInput[] };

export type HomeworkDetail = HomeworkSummary & {
  work: HomeworkWork | null;
  canReview: boolean;
  feedback: HomeworkFeedback | null;
  tasks: {
    id: string;
    versionId: string;
    title: string;
    prompt: string;
    passage: string | null;
    choices: string[];
    hasImage?: boolean;
    questionSet?: boolean;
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
  saveAnswer(studentId: string, target: AnswerTarget, edit: AnswerEdit): Promise<AnswerReceipt>;
  review(
    actor: UserIdentity,
    target: AnswerTarget,
    commentId: string,
    input: ReviewInput
  ): Promise<HomeworkDetail>;
  submit(actor: UserIdentity, id: string, input: Submission): Promise<HomeworkDetail>;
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

  saveAnswer(actor: UserIdentity, target: AnswerTarget, body: unknown) {
    return this.repository.saveAnswer(actor.id, target, studentInput(actor, answerEdit, body));
  }

  submit(actor: UserIdentity, id: string, body: unknown) {
    return this.repository.submit(actor, id, studentInput(actor, submission, body));
  }

  review(actor: UserIdentity, target: AnswerTarget, commentId: string, body: unknown) {
    if (actor.role !== 'TUTOR')
      throw new HomeworkError(403, 'homework_forbidden', 'Tutor profile required.');
    const input = reviewInput.safeParse(body);
    if (!input.success)
      throw new HomeworkError(
        400,
        'homework_invalid',
        'Enter valid feedback up to 2,000 characters.'
      );
    return this.repository.review(actor, target, commentId, input.data);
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

function studentInput<T>(actor: UserIdentity, schema: z.ZodType<T>, body: unknown): T {
  if (actor.role !== 'STUDENT')
    throw new HomeworkError(403, 'homework_forbidden', 'Student profile required.');
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new HomeworkError(400, 'homework_invalid', 'Invalid homework request.');
  return parsed.data;
}
