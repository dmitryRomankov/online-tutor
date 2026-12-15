'use client';

import { LabelingImage } from './labeling-image';
import { useId, useState } from 'react';
import { FieldGroup } from '@/components/ui/field';
import { lessonImageUrl } from '@/features/lessons/api';
import { AdditionalAnswerControl } from './additional-answer-control';
import type { AnswerValue } from './answer-value';
import { taskFormatLabels, type AdditionalTaskInput } from './api';

export function AdditionalExercise({
  task,
}: {
  task: Pick<AdditionalTaskInput, 'type' | 'prompt' | 'options' | 'imageAssetId'> & {
    fields: Pick<AdditionalTaskInput['fields'][number], 'label' | 'marker'>[];
  };
}) {
  const prefix = useId();
  const [values, setValues] = useState<Record<number, AnswerValue>>({});
  return (
    <FieldGroup>
      <p className="whitespace-pre-wrap wrap-anywhere">{task.prompt}</p>
      {task.imageAssetId && (
        <LabelingImage
          src={lessonImageUrl(task.imageAssetId)}
          description={task.prompt}
          fields={task.fields}
        />
      )}
      {task.fields.map((field, index) => (
        <AdditionalAnswerControl
          key={index}
          id={`${prefix}-${index}`}
          label={field.label || taskFormatLabels[task.type]}
          format={task.type}
          choices={task.options.map((label, position) => ({ id: String(position), label }))}
          value={values[index] ?? null}
          onChange={(value) => setValues((previous) => ({ ...previous, [index]: value }))}
        />
      ))}
    </FieldGroup>
  );
}
