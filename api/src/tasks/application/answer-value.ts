import { z } from 'zod';

export const answerValueSchema = z
  .union([
    z
      .string()
      .max(5000)
      .refine((value) => !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value)),
    z.array(z.uuid()).max(50),
  ])
  .nullable();

export type AnswerValue = z.infer<typeof answerValueSchema>;

export function normalizeAnswerValue(
  kind: string,
  format: string,
  value: AnswerValue,
  allowed: readonly string[]
): AnswerValue | undefined {
  if (value === null) return null;
  if (kind === 'text') {
    if (typeof value !== 'string' || value.length > (format === 'written_response' ? 5000 : 500)) {
      return undefined;
    }
    return value;
  }
  if (kind === 'single_choice') {
    if (typeof value !== 'string') return undefined;
    const id = value.toLowerCase();
    return allowed.includes(id) ? id : undefined;
  }
  if ((kind !== 'multi_choice' && kind !== 'ordered_choices') || !Array.isArray(value)) {
    return undefined;
  }

  const ids = value.map((id) => id.toLowerCase());
  if (!ids.length) return null;
  if (new Set(ids).size !== ids.length || ids.some((id) => !allowed.includes(id))) {
    return undefined;
  }
  if (kind === 'ordered_choices' && ids.length !== allowed.length) return undefined;
  return kind === 'multi_choice' ? ids.sort() : ids;
}

export function sameAnswerValue(first: AnswerValue, second: AnswerValue) {
  if (!Array.isArray(first) || !Array.isArray(second)) return first === second;
  return first.length === second.length && first.every((id, index) => id === second[index]);
}
