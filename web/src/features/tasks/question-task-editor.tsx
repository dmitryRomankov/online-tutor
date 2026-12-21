'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Trash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, FieldLabel } from '@/components/ui/field';
import { taskFormatLabels, type QuestionTaskInput, type Task } from './api';
import { QuestionExercise } from './question-exercise';
import { useSaveTask } from './useSaveTask';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

type Question = QuestionTaskInput['questions'][number];
type Format = QuestionTaskInput['type'];
const empty = (type: Format): Question => ({
  prompt: '',
  options: ['single_choice', 'multiple_selection', 'word_ordering'].includes(type) ? ['', ''] : [],
  keys: [],
  accepted: type === 'error_correction' ? [''] : [],
});

function invalid(question: Question, type: Format) {
  if (!question.prompt.trim() || question.options.some((option) => !option.trim())) return true;
  if (type === 'single_choice' || type === 'multiple_selection') return !question.keys.length;
  if (type === 'error_correction') {
    const accepted = question.accepted.map((answer) => answer.trim().toLowerCase());
    return (
      !accepted.length ||
      accepted.length > 20 ||
      accepted.some((answer) => !answer || answer.length > 500) ||
      new Set(accepted).size !== accepted.length
    );
  }
  return false;
}

export function QuestionTaskEditor({
  initial,
  task,
  converted = false,
}: {
  initial: QuestionTaskInput;
  task?: Task;
  converted?: boolean;
}) {
  const save = useSaveTask(task);
  const nextId = useRef(initial.questions.length);
  const [title, setTitle] = useState(initial.title);
  const [prompt, setPrompt] = useState(initial.prompt);
  const [rows, setRows] = useState(() =>
    initial.questions.map((question, id) => ({ question, id }))
  );
  const [open, setOpen] = useState(converted ? initial.questions.length - 1 : 0);
  const [preview, setPreview] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const prompts = useRef(new Map<number, HTMLTextAreaElement>());

  useEffect(() => {
    if (converted) prompts.current.get(initial.questions.length - 1)?.focus();
  }, [converted, initial.questions.length]);

  const type = initial.type;
  const input: QuestionTaskInput = {
    type,
    title,
    prompt,
    questions: rows.map(({ question }) => question),
  };
  const changed = converted || JSON.stringify(input) !== JSON.stringify(initial);
  const update = (id: number, patch: Partial<Question>) =>
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, question: { ...row.question, ...patch } } : row
      )
    );
  const previewQuestions =
    type === 'word_ordering'
      ? input.questions.map((question) => ({
          ...question,
          options: [...question.options.slice(1), ...question.options.slice(0, 1)],
        }))
      : input.questions;

  function move(index: number, offset: number) {
    const updated = [...rows];
    [updated[index], updated[index + offset]] = [updated[index + offset], updated[index]];
    setRows(updated);
  }

  function add() {
    const id = nextId.current++;
    setRows([...rows, { id, question: empty(type) }]);
    setOpen(id);
    requestAnimationFrame(() => prompts.current.get(id)?.focus());
  }

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <Button asChild variant="link" className="min-h-11 px-0">
        <Link href="/tutor/tasks">Back to task library</Link>
      </Button>
      <h1 className="text-2xl font-semibold">{taskFormatLabels[type]} editor</h1>
      {preview ? (
        <>
          <QuestionExercise {...input} questions={previewQuestions} />
          <Button variant="outline" onClick={() => setPreview(false)}>
            Back to editor
          </Button>
        </>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!changed || save.busy || save.saveComplete) return;
            setAttempted(true);
            const bad = rows.find(({ question }) => invalid(question, type));
            if (bad) setOpen(bad.id);
            if (!title.trim() || bad) return;
            void save.submit({
              ...input,
              questions: input.questions.map((question) =>
                type === 'word_ordering'
                  ? {
                      ...question,
                      options: [...question.options.slice(1), question.options[0]],
                      keys: [
                        question.options.length - 1,
                        ...question.options.slice(1).map((_, index) => index),
                      ],
                    }
                  : question
              ),
            });
          }}
        >
          <fieldset disabled={save.busy || save.saveComplete} className="min-w-0 space-y-4">
            <Field>
              <FieldLabel htmlFor="question-task-title">Task title</FieldLabel>
              <Input
                id="question-task-title"
                maxLength={200}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
              {attempted && !title.trim() && (
                <p role="alert" className="text-destructive">
                  Enter a task title.
                </p>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="question-task-instructions">
                Shared instructions (optional)
              </FieldLabel>
              <Textarea
                id="question-task-instructions"
                maxLength={5000}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
              />
            </Field>
            {rows.map(({ id, question }, index) => (
              <section key={id} className="min-w-0 space-y-3 rounded-xl border p-4">
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-11 max-w-full whitespace-normal text-left"
                  aria-expanded={open === id}
                  onClick={() => setOpen(open === id ? -1 : id)}
                >
                  Question {index + 1}
                  {question.prompt ? `: ${question.prompt.slice(0, 80)}` : ''}
                </Button>
                {attempted && invalid(question, type) && (
                  <p role="alert" className="text-sm text-destructive">
                    Complete the question and its answer settings.
                  </p>
                )}
                <div hidden={open !== id} className="space-y-3">
                  <Field>
                    <FieldLabel htmlFor={`question-${id}-prompt`}>Question prompt</FieldLabel>
                    <Textarea
                      id={`question-${id}-prompt`}
                      maxLength={5000}
                      ref={(node) => {
                        if (node) prompts.current.set(id, node);
                        else prompts.current.delete(id);
                      }}
                      value={question.prompt}
                      onChange={(event) => update(id, { prompt: event.target.value })}
                    />
                  </Field>
                  {question.options.map((option, position) => (
                    <Field key={position}>
                      <FieldLabel htmlFor={`question-${id}-option-${position}`}>
                        {type === 'word_ordering' ? 'Word' : 'Option'} {position + 1}
                      </FieldLabel>
                      <Input
                        id={`question-${id}-option-${position}`}
                        maxLength={500}
                        value={option}
                        onChange={(event) =>
                          update(id, {
                            options: question.options.map((value, i) =>
                              i === position ? event.target.value : value
                            ),
                          })
                        }
                      />
                      <div className="flex items-center gap-2">
                        {type === 'single_choice' && (
                          <label className="flex min-h-11 items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${id}`}
                              checked={question.keys.includes(position)}
                              onChange={() => update(id, { keys: [position] })}
                            />{' '}
                            Correct option {position + 1}
                          </label>
                        )}
                        {type === 'multiple_selection' && (
                          <label className="flex min-h-11 items-center gap-2">
                            <Checkbox
                              checked={question.keys.includes(position)}
                              onCheckedChange={(checked) =>
                                update(id, {
                                  keys: checked
                                    ? [...question.keys, position].sort((a, b) => a - b)
                                    : question.keys.filter((key) => key !== position),
                                })
                              }
                            />{' '}
                            Correct option {position + 1}
                          </label>
                        )}
                        {question.options.length > 2 && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                className="max-w-max border p-1"
                                size="icon"
                                aria-label={`Remove ${type === 'word_ordering' ? 'word' : 'option'} ${position + 1}`}
                                onClick={() =>
                                  update(id, {
                                    options: question.options.filter((_, i) => i !== position),
                                    keys: question.keys
                                      .filter((key) => key !== position)
                                      .map((key) => (key > position ? key - 1 : key)),
                                  })
                                }
                              >
                                <Trash aria-hidden="true" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">Remove option</TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    </Field>
                  ))}
                  {question.options.length > 0 && question.options.length < 50 && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => update(id, { options: [...question.options, ''] })}
                    >
                      Add {type === 'word_ordering' ? 'word' : 'option'}
                    </Button>
                  )}
                  {type === 'word_ordering' && (
                    <p className="text-sm text-muted-foreground">
                      Enter words in the expected order.
                    </p>
                  )}
                  {type === 'error_correction' && (
                    <Field>
                      <FieldLabel htmlFor={`accepted-${id}`}>
                        Accepted corrections (one per line)
                      </FieldLabel>
                      <Textarea
                        id={`accepted-${id}`}
                        value={question.accepted.join('\n')}
                        onChange={(event) =>
                          update(id, { accepted: event.target.value.split('\n') })
                        }
                      />
                    </Field>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    Move up
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={index === rows.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    Move down
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={rows.length === 1}
                    onClick={() => {
                      const next = rows.filter((row) => row.id !== id);
                      setRows(next);
                      if (open === id) setOpen(next[Math.min(index, next.length - 1)].id);
                    }}
                  >
                    Remove question
                  </Button>
                </div>
              </section>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={rows.length >= 50} onClick={add}>
                Add question
              </Button>
              <Button type="button" variant="outline" onClick={() => setPreview(true)}>
                Preview as student
              </Button>
              <Button type="submit" disabled={!changed}>
                Save task
              </Button>
            </div>
            {save.error && (
              <p role="alert" className="text-destructive">
                {save.error}
              </p>
            )}
          </fieldset>
        </form>
      )}
    </section>
  );
}

export function addQuestion(
  input: Omit<QuestionTaskInput, 'questions'>,
  first: Question
): QuestionTaskInput {
  const defaults = empty(input.type);
  const options = defaults.options.map((value, index) => first.options[index] ?? value);
  return {
    ...input,
    questions: [
      {
        ...first,
        options: first.options.length < defaults.options.length ? options : first.options,
        accepted: first.accepted.length ? first.accepted : defaults.accepted,
      },
      defaults,
    ],
  };
}
