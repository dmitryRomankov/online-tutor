'use client';

import { useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel, FieldLegend, FieldSet, FieldTitle } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { ChoiceAnswer } from '@/features/classroom/choice-answer';
import { asText, type AnswerValue } from './answer-value';

type Choice = { id: string; label: string };
type AnswerControlProps = {
  id: string;
  label: string;
  format: string;
  choices: readonly Choice[];
  value: AnswerValue;
  disabled?: boolean;
  choiceFeedback?: ComponentProps<typeof ChoiceAnswer>['feedback'];
  onChange: (value: AnswerValue) => void;
};

export function AdditionalAnswerControl({
  id,
  label,
  format,
  choices,
  value,
  disabled,
  choiceFeedback,
  onChange,
}: AnswerControlProps) {
  const selected = Array.isArray(value) ? value : [];
  if (format === 'word_ordering') {
    return <WordOrdering {...{ id, label, format, choices, value, disabled, onChange }} />;
  }
  if (format === 'multiple_selection') {
    return (
      <FieldSet>
        <FieldLegend>{label}</FieldLegend>
        {choices.map((choice) => (
          <Field key={choice.id} orientation="horizontal">
            <Checkbox
              id={`${id}-${choice.id}`}
              checked={selected.includes(choice.id)}
              disabled={disabled}
              onCheckedChange={(checked) => {
                const next =
                  checked === true
                    ? [...selected, choice.id].sort()
                    : selected.filter((item) => item !== choice.id);
                onChange(next.length ? next : null);
              }}
            />
            <FieldLabel htmlFor={`${id}-${choice.id}`}>{choice.label}</FieldLabel>
          </Field>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled || !selected.length}
          onClick={() => onChange(null)}
        >
          Clear answer
        </Button>
      </FieldSet>
    );
  }
  if (format === 'true_false') {
    return (
      <Field>
        <FieldTitle id={`${id}-label`}>{label}</FieldTitle>
        <ChoiceAnswer
          id={id}
          choices={choices}
          feedback={choiceFeedback}
          value={asText(value)}
          disabled={disabled}
          onValueChange={(next) => onChange(next || null)}
        />
      </Field>
    );
  }
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {format === 'matching' || format === 'categorization' ? (
        <NativeSelect
          id={id}
          value={asText(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value || null)}
        >
          <NativeSelectOption value="">
            {format === 'matching' ? 'Choose a match' : 'Choose a category'}
          </NativeSelectOption>
          {choices.map((choice) => (
            <NativeSelectOption key={choice.id} value={choice.id}>
              {choice.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : (
        <Input
          id={id}
          value={asText(value)}
          disabled={disabled}
          autoComplete="off"
          maxLength={500}
          onChange={(event) => onChange(event.target.value || null)}
        />
      )}
    </Field>
  );
}

function WordOrdering({ id, label, choices, value, disabled, onChange }: AnswerControlProps) {
  const [picked, setPicked] = useState<{ token: string; index: number }>();
  const sequence = Array.isArray(value) ? value : choices.map(({ id }) => id);
  const move = (token: string, index: number) => {
    const from = sequence.indexOf(token);
    if (from === -1 || index === from || index === -1) return;
    const reordered = sequence.filter((item) => item !== token);
    reordered.splice(index, 0, token);
    onChange(reordered);
  };
  return (
    <Field role="group" aria-labelledby={`${id}-label`}>
      <FieldTitle id={`${id}-label`}>{label}</FieldTitle>
      <div className="flex flex-wrap gap-2" data-word-order={id}>
        {sequence.map((token, index) => {
          const choice = choices.find((item) => item.id === token);
          if (!choice) return null;
          return (
            <Button
              key={token}
              type="button"
              variant={picked?.index === index ? 'secondary' : 'outline'}
              disabled={disabled}
              className="min-h-11 touch-none cursor-grab active:cursor-grabbing"
              aria-pressed={picked?.token === token}
              data-word-index={index}
              onPointerDown={(event) => {
                event.currentTarget.focus();
                event.currentTarget.setPointerCapture(event.pointerId);
                setPicked({ token, index });
              }}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const target = document
                  .elementFromPoint(event.clientX, event.clientY)
                  ?.closest<HTMLElement>('[data-word-index]');
                if (target?.closest('[data-word-order]')?.getAttribute('data-word-order') === id) {
                  setPicked({ token, index: Number(target.dataset.wordIndex) });
                }
              }}
              onPointerUp={() => {
                if (picked?.token === token) move(token, picked.index);
                setPicked(undefined);
              }}
              onPointerCancel={() => setPicked(undefined)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setPicked(undefined);
                if (event.key === ' ' || event.key === 'Enter') {
                  event.preventDefault();
                  if (picked?.token === token) {
                    move(token, picked.index);
                    setPicked(undefined);
                  } else setPicked({ token, index });
                }
                if (
                  picked?.token === token &&
                  ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)
                ) {
                  event.preventDefault();
                  const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
                  setPicked({
                    token,
                    index: Math.max(0, Math.min(sequence.length - 1, picked.index + delta)),
                  });
                }
              }}
            >
              {choice.label}
            </Button>
          );
        })}
      </div>
      <span role="status" className="sr-only">
        {picked ? `Drop at position ${picked.index + 1} of ${sequence.length}` : ''}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled || value === null}
        onClick={() => onChange(null)}
      >
        Clear answer
      </Button>
    </Field>
  );
}
