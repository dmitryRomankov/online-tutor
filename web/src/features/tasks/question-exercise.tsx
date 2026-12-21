'use client';

import { useId, useState } from 'react';
import { AdditionalAnswerControl } from './additional-answer-control';
import type { AnswerValue } from './answer-value';
import { TaskAnswerControl } from '@/features/classroom/task-answer-control';

export function QuestionExercise({
  type,
  prompt,
  questions,
}: {
  type: string;
  prompt: string;
  questions: { prompt: string; options: string[] }[];
}) {
  const prefix = useId();
  const [values, setValues] = useState<Record<number, AnswerValue>>({});
  return (
    <div className="min-w-0 space-y-4">
      {prompt && <p className="whitespace-pre-wrap wrap-anywhere">{prompt}</p>}
      {questions.map((question, index) => {
        const id = `${prefix}-${index}`;
        const choices = question.options.map((label, position) => ({
          id: String(position),
          label,
        }));
        const change = (value: AnswerValue) =>
          setValues((current) => ({ ...current, [index]: value }));
        return (
          <fieldset key={id} className="min-w-0 space-y-2">
            <legend id={`${id}-label`} className="font-medium wrap-anywhere">
              {index + 1}. {question.prompt || 'Question prompt'}
            </legend>
            {type === 'single_choice' || type === 'written_response' ? (
              <TaskAnswerControl
                id={id}
                format={type}
                choices={choices}
                aria-label={type === 'written_response' ? question.prompt : undefined}
                value={String(values[index] ?? '')}
                onChange={change}
              />
            ) : (
              <AdditionalAnswerControl
                id={id}
                label={question.prompt}
                format={type}
                choices={choices}
                value={values[index] ?? null}
                onChange={change}
              />
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
