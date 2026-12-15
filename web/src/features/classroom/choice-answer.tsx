import { Check, X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export function ChoiceAnswer({
  id,
  choices,
  value,
  disabled,
  feedback,
  onValueChange,
  ...props
}: Pick<ComponentProps<typeof RadioGroup>, 'aria-describedby' | 'aria-invalid' | 'aria-required'> & {
  id: string;
  choices: readonly { id: string; label: string }[];
  value: string;
  disabled?: boolean;
  feedback?: { correctChoiceIds: readonly string[]; grade?: boolean };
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
          const keyed = feedback?.correctChoiceIds.includes(choice.id);
          const grade = choice.id === value ? feedback?.grade : undefined;
          const status = grade === false ? 'Incorrect' : grade === true ? 'Correct' : keyed ? 'Correct answer' : '';
          return (
            <Label key={choice.id} htmlFor={optionId} className={cn(
              'min-h-11 flex-wrap rounded-md border border-border px-3 py-2',
              grade === false && 'border-destructive bg-destructive-surface',
              keyed && grade !== false && 'border-emerald-600 bg-emerald-50'
            )}>
              <RadioGroupItem id={optionId} value={choice.id} />
              <span className="min-w-0 wrap-anywhere">{choice.label}</span>
              {status && (
                <span className="ml-auto shrink-0">
                  {grade === false ? (
                    <X className="size-4 text-destructive" aria-hidden="true" />
                  ) : (
                    <Check className="size-4 text-emerald-700" aria-hidden="true" />
                  )}
                  <span className="sr-only">{status}</span>
                </span>
              )}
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
