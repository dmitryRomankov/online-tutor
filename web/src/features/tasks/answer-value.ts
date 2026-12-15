import { z } from 'zod';

export const answerValue = z.union([z.string().max(5000), z.array(z.uuid()).max(50)]).nullable();
export type AnswerValue = z.infer<typeof answerValue>;

export function sameAnswer(first: AnswerValue, second: AnswerValue) {
  if (!Array.isArray(first) || !Array.isArray(second)) return first === second;
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

export function asText(value: AnswerValue) {
  return typeof value === 'string' ? value : '';
}

export function answerLabel(value: AnswerValue, choices: readonly { id: string; label: string }[]) {
  const name = (id: string) => choices.find((choice) => choice.id === id)?.label ?? id;
  return Array.isArray(value) ? value.map(name).join(', ') : value ? name(value) : '';
}
