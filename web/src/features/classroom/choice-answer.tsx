import type { ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export function ChoiceAnswer({
  id,
  choices,
  value,
  disabled,
  onValueChange,
  ...props
}: Pick<ComponentProps<typeof RadioGroup>, 'aria-describedby' | 'aria-invalid' | 'aria-required'> & {
  id: string;
  choices: readonly { id: string; label: string }[];
  value: string;
  disabled?: boolean;
  onValueChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-2">
      <RadioGroup
        {...props}
        id={id}
        aria-labelledby={`${id}-label`}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        className="w-full gap-2"
      >
        {choices.map((choice) => {
          const optionId = `${id}-${choice.id}`;
          return (
            <Label key={choice.id} htmlFor={optionId} className="min-h-11 rounded-md border border-border px-3 py-2">
              <RadioGroupItem id={optionId} value={choice.id} />
              <span className="min-w-0 wrap-anywhere">{choice.label}</span>
            </Label>
          );
        })}
      </RadioGroup>
      <Button type="button" variant="ghost" size="sm" disabled={disabled || !value} onClick={() => onValueChange('')}>
        Clear answer
      </Button>
    </div>
  );
}
