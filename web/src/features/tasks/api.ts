import { z } from 'zod';
import { apiUrl } from '@/lib/api';

export const additionalTaskTypes = [
  'multiple_selection',
  'true_false',
  'matching',
  'word_ordering',
  'categorization',
  'error_correction',
  'image_labeling',
] as const;
const additionalType = z.enum(additionalTaskTypes);
const taskType = z.enum([
  'single_choice',
  'fill_blanks',
  'written_response',
  ...additionalTaskTypes,
]);
export const isAdditionalTaskType = (type: unknown): type is AdditionalTaskType =>
  additionalType.safeParse(type).success;
export type AdditionalTaskType = z.infer<typeof additionalType>;
const taskIdentity = z.object({
  id: z.uuid(),
  versionId: z.uuid(),
  version: z.number().int().positive(),
  title: z.string(),
});
const summary = taskIdentity.extend({
  type: taskType.default('single_choice'),
  description: z.string().default(''),
});
const choiceTask = taskIdentity.extend({
  type: z.literal('single_choice').default('single_choice'),
  prompt: z.string(),
  choices: z.array(z.string()),
  correctChoiceIndex: z.number().int().nonnegative(),
});
const fillBlanksTask = taskIdentity.extend({
  type: z.literal('fill_blanks'),
  prompt: z.string(),
  passage: z.string(),
  blanks: z.array(z.array(z.string())),
});
const writtenResponseTask = taskIdentity.extend({
  type: z.literal('written_response'),
  prompt: z.string(),
});
const additionalTask = taskIdentity.extend({
  type: additionalType,
  prompt: z.string(),
  options: z.array(z.string()),
  fields: z.array(
    z.object({
      label: z.string(),
      keys: z.array(z.number()),
      accepted: z.array(z.string()),
      marker: z.object({ x: z.number(), y: z.number() }).optional(),
    })
  ),
  imageAssetId: z.uuid().optional(),
});
const questionFormat = z.enum(['single_choice', 'multiple_selection', 'written_response', 'error_correction', 'word_ordering']);
export const questionPreviewSchema = z.object({ prompt: z.string(), options: z.array(z.string()) });
const questionTask = taskIdentity.extend({
  type: questionFormat,
  prompt: z.string(),
  questions: z.array(questionPreviewSchema.extend({
    keys: z.array(z.number().int().nonnegative()),
    accepted: z.array(z.string()),
  })).min(1).max(50),
});
export type QuestionTask = z.infer<typeof questionTask>;
export type QuestionTaskInput = Omit<QuestionTask, 'id' | 'versionId' | 'version'>;
export const isQuestionFormat = (type: unknown): type is QuestionTask['type'] =>
  questionFormat.safeParse(type).success;
const task = z.union([questionTask, choiceTask, fillBlanksTask, writtenResponseTask, additionalTask]);
export type AdditionalTask = z.infer<typeof additionalTask>;
export type AdditionalTaskInput = Omit<AdditionalTask, 'id' | 'versionId' | 'version'>;

export type Task = z.infer<typeof task>;
export type TaskType = Task['type'];
export type SingleChoiceTask = z.infer<typeof choiceTask>;
export type FillBlanksTask = z.infer<typeof fillBlanksTask>;
export type WrittenResponseTask = z.infer<typeof writtenResponseTask>;
export type TaskInput =
  | QuestionTaskInput
  | AdditionalTaskInput
  | Pick<SingleChoiceTask, 'type' | 'title' | 'prompt' | 'choices' | 'correctChoiceIndex'>
  | Pick<FillBlanksTask, 'type' | 'title' | 'prompt' | 'passage' | 'blanks'>
  | Pick<WrittenResponseTask, 'type' | 'title' | 'prompt'>;

export const taskFormatLabels = {
  single_choice: 'Single choice',
  fill_blanks: 'Fill in the blanks',
  written_response: 'Written response',
  multiple_selection: 'Multiple selection',
  true_false: 'True/false',
  matching: 'Matching',
  word_ordering: 'Word ordering',
  categorization: 'Categorization',
  error_correction: 'Error correction',
  image_labeling: 'Image labeling',
} satisfies Record<TaskType, string>;

export class TaskApiError extends Error {
  constructor(readonly status: number) {
    super(
      {
        400: 'Check the task fields and its answer configuration.',
        401: 'Your session ended. Sign in again.',
        403: 'Only tutors can manage tasks.',
        404: 'Task not found.',
        409: 'A newer version was saved. Open it from the library before editing again.',
      }[status] ?? 'Tasks are temporarily unavailable. Please try again.'
    );
  }
}

async function request(path: string, options: RequestInit): Promise<unknown> {
  const response = await fetch(`${apiUrl}/tasks${path}`, {
    credentials: 'include',
    cache: 'no-store',
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!response.ok) throw new TaskApiError(response.status);
  return response.json();
}

function requestBody(input: TaskInput, previous?: Task) {
  const body =
    input.type === 'single_choice' && !('questions' in input)
      ? {
          title: input.title,
          prompt: input.prompt,
          choices: input.choices,
          correctChoiceIndex: input.correctChoiceIndex,
        }
      : input;
  return previous ? { ...body, expectedVersion: previous.version } : body;
}

export const tasksApi = {
  list: async (signal?: AbortSignal) => z.array(summary).parse(await request('', { signal })),
  get: async (id: string, signal?: AbortSignal) =>
    task.parse(await request(`/${encodeURIComponent(id)}`, { signal })),
  save: async (input: TaskInput, previous?: Task) =>
    task.parse(
      await request(previous ? `/${previous.id}` : '', {
        method: previous ? 'PUT' : 'POST',
        body: JSON.stringify(requestBody(input, previous)),
      })
    ),
};

export function taskErrorMessage(error: unknown) {
  return error instanceof TaskApiError
    ? error.message
    : 'Could not complete the request. Check your connection and try again.';
}
