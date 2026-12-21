import type { ComponentProps } from 'react';
import { Input } from '@/components/ui/input';
import { ChoiceAnswer } from './choice-answer';
import { WrittenAnswer } from '@/features/tasks/written-answer';

export function TaskAnswerControl({
  format,
  choices = [],
  choiceFeedback,
  onChange,
  ...control
}: Pick<
  ComponentProps<'input'>,
  'id' | 'value' | 'disabled' | 'aria-describedby' | 'aria-invalid' | 'aria-label' | 'className'
> & {
  id: string;
  format: string;
  choiceFeedback?: ComponentProps<typeof ChoiceAnswer>['feedback'];
  choices?: readonly { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  if (format === 'single_choice') {
    const { id, value, disabled, ...accessibility } = control;
    return (
      <ChoiceAnswer
        {...accessibility}
        id={id}
        value={String(value ?? '')}
        disabled={disabled}
        choices={choices}
        feedback={choiceFeedback}
        onValueChange={onChange}
      />
    );
  }
  if (format === 'written_response') {
    return (
      <WrittenAnswer
        {...control}
        aria-label={control['aria-label'] ?? 'Your answer'}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <Input
      {...control}
      autoComplete="off"
      maxLength={500}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
