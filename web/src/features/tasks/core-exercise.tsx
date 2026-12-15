'use client';

import { useId, useState } from 'react';
import { Field, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field';
import { TaskAnswerControl } from '@/features/classroom/task-answer-control';
import { BlankInput, InlineBlanks } from './inline-blanks';

export function CoreExercise({
  task,
}: {
  task: {
    type: 'single_choice' | 'fill_blanks' | 'written_response';
    prompt: string;
    passage?: string | null;
    choices?: string[];
  };
}) {
  const prefix = useId();
  const [answers, setAnswers] = useState<Record<number, string>>({});
  if (task.type === 'fill_blanks' && task.passage) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
        <InlineBlanks
          passage={task.passage}
          renderBlank={(number) => (
            <BlankInput
              number={number}
              value={answers[number] ?? ''}
              onChange={(event) => setAnswers({ ...answers, [number]: event.target.value })}
            />
          )}
        />
      </div>
    );
  }
  const labels = [task.type === 'written_response' ? 'Your answer' : task.prompt];
  const choices =
    task.type === 'single_choice'
      ? (task.choices ?? []).map((label, index) => ({ id: String(index), label }))
      : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
      <FieldGroup>
        {labels.map((label, index) => (
          <Field key={index} className="gap-2">
            {task.type === 'single_choice' ? (
              <FieldTitle id={`${prefix}-${index}-label`}>{label}</FieldTitle>
            ) : (
              <FieldLabel htmlFor={`${prefix}-${index}`}>{label}</FieldLabel>
            )}
            <TaskAnswerControl
              id={`${prefix}-${index}`}
              format={task.type}
              choices={choices}
              value={answers[index] ?? ''}
              onChange={(value) => setAnswers((current) => ({ ...current, [index]: value }))}
            />
          </Field>
        ))}
      </FieldGroup>
    </div>
  );
}
