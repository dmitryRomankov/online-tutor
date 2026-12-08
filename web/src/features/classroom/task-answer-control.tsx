import type { ComponentProps } from 'react';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';

export function TaskAnswerControl({
  format,
  choices = [],
  onChange,
  ...control
}: Pick<ComponentProps<'input'>, 'id' | 'value' | 'disabled' | 'aria-describedby' | 'aria-invalid' | 'className'> & {
  format: string;
  choices?: readonly { id: string; label: string }[];
  onChange: (value: string) => void;
}) {
  if (format === 'single_choice') {
    return (
      <NativeSelect {...control} onChange={(event) => onChange(event.target.value)}>
        <NativeSelectOption value="">Choose an answer</NativeSelectOption>
        {choices.map((choice) => (
          <NativeSelectOption key={choice.id} value={choice.id}>{choice.label}</NativeSelectOption>
        ))}
      </NativeSelect>
    );
  }
  if (format === 'written_response') {
    return <Textarea {...control} rows={4} maxLength={5000} onChange={(event) => onChange(event.target.value)} />;
  }
  return <Input {...control} autoComplete="off" maxLength={500} onChange={(event) => onChange(event.target.value)} />;
}
