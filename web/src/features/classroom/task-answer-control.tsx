import type { ComponentProps } from 'react';
import { Input } from '@/components/ui/input';
import { ChoiceAnswer } from './choice-answer';
import { Textarea } from '@/components/ui/textarea';

export function TaskAnswerControl({
  format,
  choices = [],
  onChange,
  ...control
}: Pick<ComponentProps<'input'>, 'id' | 'value' | 'disabled' | 'aria-describedby' | 'aria-invalid' | 'className'> & {
  id: string;
  format: string;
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
        onValueChange={onChange}
      />
    );
  }
  if (format === 'written_response') {
    return <Textarea {...control} rows={4} maxLength={5000} onChange={(event) => onChange(event.target.value)} />;
  }
  return <Input {...control} autoComplete="off" maxLength={500} onChange={(event) => onChange(event.target.value)} />;
}
