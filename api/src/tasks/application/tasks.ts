import { z } from 'zod';
import type { UserIdentity } from '../../auth/application/authentication.js';

const taskFields = {
  title: z.string().trim().min(1).max(200),
  prompt: z.string().trim().min(1).max(5000),
};

const singleChoice = z.strictObject({
  ...taskFields,
  type: z.literal('single_choice').default('single_choice'),
  choices: z.array(z.string().trim().min(1).max(500)).min(2).max(50),
  correctChoiceIndex: z.number().int().min(0),
});

const acceptedAnswers = z
  .array(z.string().trim().min(1).max(500))
  .min(1)
  .max(20)
  .refine(
    (answers) => new Set(answers.map((answer) => answer.toLowerCase())).size === answers.length
  );

const fillBlanks = z.strictObject({
  ...taskFields,
  type: z.literal('fill_blanks'),
  passage: z.string().trim().min(1).max(5000),
  blanks: z.array(acceptedAnswers).min(1).max(50),
});

const writtenResponse = z.strictObject({
  ...taskFields,
  type: z.literal('written_response'),
});

export const additionalTaskTypes = [
  'multiple_selection',
  'true_false',
  'matching',
  'word_ordering',
  'categorization',
  'error_correction',
  'image_labeling',
] as const;

const label = z.string().trim().min(1).max(500);
const additionalTask = z.strictObject({
  ...taskFields,
  type: z.enum(additionalTaskTypes),
  options: z.array(label).max(50),
  fields: z
    .array(
      z.strictObject({
        label,
        keys: z.array(z.number().int().nonnegative()).max(50),
        accepted: z.union([z.tuple([]), acceptedAnswers]),
        marker: z
          .strictObject({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) })
          .optional(),
      })
    )
    .min(1)
    .max(50),
  imageAssetId: z.uuid().optional(),
});

export type AdditionalTaskContent = z.infer<typeof additionalTask>;

export function additionalInputKind(type: AdditionalTaskContent['type']) {
  switch (type) {
    case 'multiple_selection':
      return 'multi_choice';
    case 'word_ordering':
      return 'ordered_choices';
    case 'error_correction':
    case 'image_labeling':
      return 'text';
    default:
      return 'single_choice';
  }
}

function validAdditionalTask(task: AdditionalTaskContent) {
  const { type, fields, options } = task;
  const kind = additionalInputKind(type);
  const image = type === 'image_labeling';
  if (image !== Boolean(task.imageAssetId)) return false;
  if (
    ['multiple_selection', 'word_ordering', 'error_correction'].includes(type) &&
    fields.length !== 1
  )
    return false;
  if (
    type === 'true_false' &&
    (options.length !== 2 || options[0] !== 'True' || options[1] !== 'False')
  )
    return false;
  if (
    type === 'matching' &&
    (options.length !== fields.length ||
      new Set(fields.map((field) => field.keys[0])).size !== fields.length)
  )
    return false;
  if (kind === 'text') {
    return (
      options.length === 0 &&
      fields.every(
        (field) =>
          field.keys.length === 0 && field.accepted.length > 0 && image === Boolean(field.marker)
      )
    );
  }
  return (
    options.length >= 2 &&
    fields.every(
      ({ keys, accepted, marker }) =>
        !marker &&
        !accepted.length &&
        keys.length > 0 &&
        (kind !== 'single_choice' || keys.length === 1) &&
        (kind !== 'ordered_choices' || keys.length === options.length) &&
        new Set(keys).size === keys.length &&
        keys.every((index) => index < options.length)
    )
  );
}

export const questionTaskTypes = [
  'single_choice', 'multiple_selection', 'written_response', 'error_correction', 'word_ordering',
] as const;
const question = z.strictObject({
  prompt: taskFields.prompt,
  options: z.array(label).max(50),
  keys: z.array(z.number().int().nonnegative()).max(50),
  accepted: z.union([z.tuple([]), acceptedAnswers]),
});
const questionTask = z.strictObject({
  title: taskFields.title,
  prompt: z.string().trim().max(5000),
  type: z.enum(questionTaskTypes),
  questions: z.array(question).min(1).max(50),
});

export type QuestionTaskContent = z.infer<typeof questionTask>;

const taskContent = z.union([singleChoice, fillBlanks, writtenResponse, additionalTask, questionTask]);

function validContent(task: TaskContent) {
  if ('questions' in task) {
    return task.questions.every(({ options, keys, accepted }) => {
      if (task.type === 'written_response' || task.type === 'error_correction')
        return !options.length && !keys.length && (task.type === 'error_correction') === !!accepted.length;
      return options.length >= 2 && !accepted.length &&
        keys.length > 0 && new Set(keys).size === keys.length &&
        keys.every((index) => index < options.length) &&
        (task.type !== 'single_choice' || keys.length === 1) &&
        (task.type !== 'word_ordering' || keys.length === options.length);
    });
  }
  if (task.type === 'single_choice') return task.correctChoiceIndex < task.choices.length;

  if (task.type === 'written_response') return true;
  if (task.type !== 'fill_blanks') return validAdditionalTask(task);

  const markers = [...task.passage.matchAll(/\[(\d+)\]/g)];
  return (
    markers.length === task.blanks.length &&
    markers.every((match, index) => match[1] === String(index + 1))
  );
}

const version = { expectedVersion: z.number().int().positive() };
const createTask = taskContent.refine(validContent);
const editTask = z
  .union([
    singleChoice.extend(version),
    fillBlanks.extend(version),
    writtenResponse.extend(version),
    additionalTask.extend(version),
    questionTask.extend(version),
  ])
  .refine(validContent);

export type SingleChoiceContent = z.infer<typeof singleChoice>;
export type TaskContent = z.infer<typeof taskContent>;
export type TaskType = TaskContent['type'];
export const taskTypes = [
  'single_choice',
  'fill_blanks',
  'written_response',
  ...additionalTaskTypes,
] as const satisfies readonly TaskType[];
export type TaskSummary = {
  id: string;
  versionId: string;
  version: number;
  title: string;
  description?: string;
  type: TaskType;
};
export type Task = TaskSummary & TaskContent;

export interface TaskRepository {
  list(ownerId: string): Promise<TaskSummary[]>;
  find(ownerId: string, id: string): Promise<Task | undefined>;
  save(
    ownerId: string,
    input: TaskContent,
    edit?: { id: string; expectedVersion: number }
  ): Promise<Task>;
}

export class TaskError extends Error {
  constructor(
    readonly code: 'forbidden' | 'invalid_task' | 'not_found' | 'version_conflict' | 'unavailable'
  ) {
    super(code);
  }
}

export class Tasks {
  constructor(private readonly repository: TaskRepository) {}

  list(actor: UserIdentity) {
    return this.repository.list(this.tutorId(actor));
  }

  async find(actor: UserIdentity, id: string) {
    const task = await this.repository.find(this.tutorId(actor), id);
    if (!task) throw new TaskError('not_found');
    return task;
  }

  create(actor: UserIdentity, body: unknown) {
    const ownerId = this.tutorId(actor);
    const parsed = createTask.safeParse(body);
    if (!parsed.success) throw new TaskError('invalid_task');
    return this.repository.save(ownerId, parsed.data);
  }

  edit(actor: UserIdentity, id: string, body: unknown) {
    const ownerId = this.tutorId(actor);
    const parsed = editTask.safeParse(body);
    if (!parsed.success) throw new TaskError('invalid_task');
    const { expectedVersion, ...content } = parsed.data;
    return this.repository.save(ownerId, content, { id, expectedVersion });
  }

  private tutorId(actor: UserIdentity) {
    if (actor.role !== 'TUTOR') throw new TaskError('forbidden');
    return actor.id;
  }
}
