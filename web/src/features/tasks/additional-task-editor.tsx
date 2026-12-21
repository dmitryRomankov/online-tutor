'use client';

import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { QuestionTaskEditor, addQuestion } from './question-task-editor';
import { isQuestionFormat, type QuestionTaskInput } from './api';
import { useSaveTask } from './useSaveTask';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { LabelingImage } from './labeling-image';
import { lessonImageUrl, lessonsApi } from '@/features/lessons/api';
import { AdditionalExercise } from './additional-exercise';
import {
  taskFormatLabels,
  type AdditionalTask,
  type AdditionalTaskInput,
  type AdditionalTaskType,
} from './api';
import { ArrowLeft } from 'lucide-react';

function emptyField(type: AdditionalTaskType, index = 0): AdditionalTaskInput['fields'][number] {
  return {
    label:
      type === 'image_labeling'
        ? `Marker ${index + 1}`
        : type === 'error_correction'
          ? 'Corrected sentence'
          : type === 'word_ordering'
            ? 'Your sentence'
            : '',
    keys: [],
    accepted: [],
    ...(type === 'image_labeling' ? { marker: { x: 50, y: 50 } } : {}),
  };
}

export function AdditionalTaskEditor({
  type,
  task,
}: {
  type: AdditionalTaskType;
  task?: AdditionalTask;
}) {
  const [draft, setDraft] = useState<AdditionalTaskInput>(
    task
      ? {
          type,
          title: task.title,
          prompt: task.prompt,
          options:
            type === 'word_ordering'
              ? task.fields[0].keys.map((key) => task.options[key])
              : task.options,
          fields: task.fields,
          imageAssetId: task.imageAssetId,
        }
      : {
          type,
          title: '',
          prompt: '',
          fields: [emptyField(type)],
          options: type === 'true_false' ? ['True', 'False'] : [],
        }
  );
  const [initialDraft] = useState(() => JSON.stringify(draft));
  const hasChanges = JSON.stringify(draft) !== initialDraft;
  const [questions, setQuestions] = useState<QuestionTaskInput>();
  const [preview, setPreview] = useState(false);
  const [activeMarker, setActiveMarker] = useState(0);
  const text = type === 'image_labeling' || type === 'error_correction';
  const singleField = ['multiple_selection', 'word_ordering', 'error_correction'].includes(type);
  const editableOptions = !text && type !== 'true_false';
  const save = useSaveTask(task);
  const upload = useMutation({
    mutationFn: lessonsApi.upload,
    onSuccess: ({ id }) => setDraft((current) => ({ ...current, imageAssetId: id })),
  });
  function updateField(index: number, patch: Partial<AdditionalTaskInput['fields'][number]>) {
    setDraft((current) => ({
      ...current,
      fields: current.fields.map((field, position) =>
        position === index ? { ...field, ...patch } : field
      ),
    }));
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (type !== 'word_ordering') {
      void save.submit(draft);
      return;
    }
    const options = [...draft.options.slice(1), ...draft.options.slice(0, 1)];
    const order = [options.length - 1, ...options.slice(1).map((_, index) => index)];
    void save.submit({ ...draft, options, fields: [{ ...draft.fields[0], keys: order }] });
  }

  if (questions) return <QuestionTaskEditor initial={questions} task={task} converted />;

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5">
      <Button asChild variant="link" className="self-start px-0">
        <Link href="/tutor/tasks/new">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Choose task format
        </Link>
      </Button>
      <h1 className="text-2xl font-semibold">{taskFormatLabels[type]} editor</h1>
      {preview ? (
        <>
          <AdditionalExercise
            task={
              type === 'word_ordering'
                ? { ...draft, options: [...draft.options.slice(1), ...draft.options.slice(0, 1)] }
                : draft
            }
          />
          <Button type="button" variant="outline" onClick={() => setPreview(false)}>
            Back to editor
          </Button>
        </>
      ) : (
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="task-title">Title</FieldLabel>
              <Input
                id="task-title"
                value={draft.title}
                required
                maxLength={200}
                onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="task-prompt">
                {type === 'error_correction'
                  ? 'Sentence to correct'
                  : type === 'image_labeling'
                    ? 'Image description and instructions'
                    : 'Prompt'}
              </FieldLabel>
              <Textarea
                id="task-prompt"
                value={draft.prompt}
                required
                maxLength={5000}
                onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
              />
            </Field>
            {type === 'image_labeling' && (
              <Field>
                <FieldLabel htmlFor="label-image">Task image</FieldLabel>
                <Input
                  id="label-image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={upload.isPending}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) upload.mutate(file);
                  }}
                />
                {draft.imageAssetId && (
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="active-marker">Marker to place</FieldLabel>
                      <NativeSelect
                        id="active-marker"
                        value={Math.min(activeMarker, draft.fields.length - 1)}
                        onChange={(event) => setActiveMarker(Number(event.target.value))}
                      >
                        {draft.fields.map((field, index) => (
                          <NativeSelectOption value={index} key={index}>
                            {index + 1}. {field.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                    <div className="relative w-fit max-w-full">
                      <LabelingImage
                        src={lessonImageUrl(draft.imageAssetId)}
                        description={draft.prompt}
                        fields={draft.fields}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label="Place marker at the selected point on the image"
                        className="absolute inset-0 size-full cursor-crosshair hover:bg-transparent"
                        onClick={(event) => {
                          if (event.detail === 0) return;
                          const bounds = event.currentTarget.getBoundingClientRect();
                          const percent = (distance: number, length: number) =>
                            Math.max(0, Math.min(100, Math.round((1000 * distance) / length) / 10));
                          updateField(Math.min(activeMarker, draft.fields.length - 1), {
                            marker: {
                              x: percent(event.clientX - bounds.left, bounds.width),
                              y: percent(event.clientY - bounds.top, bounds.height),
                            },
                          });
                        }}
                      />
                    </div>
                  </FieldGroup>
                )}
                {upload.isError && <FieldError>Could not upload the image.</FieldError>}
              </Field>
            )}
            {editableOptions && (
              <Field>
                <FieldLabel htmlFor="task-options">
                  {type === 'word_ordering'
                    ? 'Words in correct order, one per line'
                    : 'Options, one per line'}
                </FieldLabel>
                <Textarea
                  id="task-options"
                  value={draft.options.join('\n')}
                  onChange={(event) =>
                    setDraft({ ...draft, options: event.target.value.split('\n') })
                  }
                />
              </Field>
            )}
            {draft.fields.map((field, index) => (
              <FieldSet key={index}>
                <FieldLegend>Input {index + 1}</FieldLegend>
                <Field>
                  <FieldLabel htmlFor={`task-field-${index}`}>Answer label</FieldLabel>
                  <Input
                    id={`task-field-${index}`}
                    value={field.label}
                    required
                    maxLength={500}
                    onChange={(event) => updateField(index, { label: event.target.value })}
                  />
                </Field>
                {text ? (
                  <Field>
                    <FieldLabel htmlFor={`task-accepted-${index}`}>
                      Accepted answers, one per line
                    </FieldLabel>
                    <Textarea
                      id={`task-accepted-${index}`}
                      value={field.accepted.join('\n')}
                      onChange={(event) =>
                        updateField(index, { accepted: event.target.value.split('\n') })
                      }
                    />
                  </Field>
                ) : type === 'multiple_selection' ? (
                  draft.options.map((option, position) => (
                    <Field orientation="horizontal" key={position}>
                      <Checkbox
                        id={`task-key-${position}`}
                        checked={field.keys.includes(position)}
                        onCheckedChange={(checked) =>
                          updateField(index, {
                            keys:
                              checked === true
                                ? [...field.keys, position]
                                : field.keys.filter((key) => key !== position),
                          })
                        }
                      />
                      <FieldLabel htmlFor={`task-key-${position}`}>
                        {option || `Option ${position + 1}`}
                      </FieldLabel>
                    </Field>
                  ))
                ) : (
                  type !== 'word_ordering' && (
                    <Field>
                      <FieldLabel htmlFor={`task-key-${index}`}>Correct answer</FieldLabel>
                      <NativeSelect
                        id={`task-key-${index}`}
                        value={field.keys[0] ?? ''}
                        onChange={(event) =>
                          updateField(index, {
                            keys: event.target.value ? [Number(event.target.value)] : [],
                          })
                        }
                      >
                        <NativeSelectOption value="">Choose an answer</NativeSelectOption>
                        {draft.options.map((option, position) => (
                          <NativeSelectOption key={position} value={position}>
                            {option}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                  )
                )}
                {field.marker &&
                  (['x', 'y'] as const).map((axis) => (
                    <Field key={axis}>
                      <FieldLabel htmlFor={`marker-${index}-${axis}`}>
                        {axis === 'x' ? 'Horizontal' : 'Vertical'} position (%)
                      </FieldLabel>
                      <Input
                        id={`marker-${index}-${axis}`}
                        type="number"
                        min={0}
                        max={100}
                        step="any"
                        value={field.marker?.[axis]}
                        onChange={(event) => {
                          if (field.marker)
                            updateField(index, {
                              marker: { ...field.marker, [axis]: Number(event.target.value) },
                            });
                        }}
                      />
                    </Field>
                  ))}
                {!singleField && draft.fields.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        fields: draft.fields.filter((_, position) => position !== index),
                      })
                    }
                  >
                    Remove input
                  </Button>
                )}
              </FieldSet>
            ))}
            {!singleField && (
              <Button
                type="button"
                variant="outline"
                disabled={draft.fields.length >= 50}
                onClick={() =>
                  setDraft({
                    ...draft,
                    fields: [...draft.fields, emptyField(type, draft.fields.length)],
                  })
                }
              >
                Add input
              </Button>
            )}
            <p className="text-sm text-muted-foreground">
              {draft.fields.length} required {draft.fields.length === 1 ? 'answer' : 'answers'}
            </p>
            {save.error && <FieldError>{save.error}</FieldError>}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                disabled={!hasChanges || save.busy || save.saveComplete || upload.isPending}
              >
                Save task
              </Button>
              <Button type="button" variant="outline" onClick={() => setPreview(true)}>
                Preview as student
              </Button>
              {isQuestionFormat(type) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const field = draft.fields[0];
                    setQuestions(
                      addQuestion(
                        { type, title: draft.title, prompt: '' },
                        {
                          prompt: draft.prompt,
                          options: draft.options,
                          keys: type === 'word_ordering' ? [] : field.keys,
                          accepted: field.accepted,
                        }
                      )
                    );
                  }}
                >
                  Add question
                </Button>
              )}
            </div>
          </FieldGroup>
        </form>
      )}
    </section>
  );
}
