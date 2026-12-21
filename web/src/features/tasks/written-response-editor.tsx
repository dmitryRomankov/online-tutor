'use client';

import { useState } from 'react';
import { QuestionTaskEditor, addQuestion } from './question-task-editor';
import type { QuestionTaskInput } from './api';
import { CoreExercise } from './core-exercise';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import type { WrittenResponseTask } from './api';
import { useWrittenResponseEditor } from './useWrittenResponseEditor';

export function WrittenResponseEditor({ task }: { task?: WrittenResponseTask }) {
  const editor = useWrittenResponseEditor(task);
  const { errors } = editor;
  const [questions, setQuestions] = useState<QuestionTaskInput>();
  if (questions) return <QuestionTaskEditor initial={questions} task={task} converted />;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Button asChild variant="link" className="min-h-11 px-0">
        <Link href="/tutor/tasks">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          Back to task library
        </Link>
      </Button>
      <div>
        <h1 className="m-0 text-3xl font-semibold tracking-tight phone:text-2xl">
          Written response editor
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{editor.subtitle}</p>
      </div>
      <form hidden={editor.preview} noValidate onSubmit={editor.onSubmit}>
        <fieldset disabled={editor.busy} className="min-w-0 space-y-5">
          <Field data-invalid={!!errors.title}>
            <FieldLabel htmlFor="task-title">Task title</FieldLabel>
            <Input
              id="task-title"
              className="min-h-11"
              maxLength={200}
              {...editor.register('title')}
              aria-invalid={!!errors.title}
              aria-describedby={errors.title ? 'task-title-error' : undefined}
            />
            <FieldError id="task-title-error" errors={[errors.title]} />
          </Field>
          <Field data-invalid={!!errors.prompt}>
            <FieldLabel htmlFor="task-prompt">Prompt</FieldLabel>
            <Textarea
              id="task-prompt"
              rows={4}
              maxLength={5000}
              {...editor.register('prompt')}
              aria-invalid={!!errors.prompt}
              aria-describedby={errors.prompt ? 'task-prompt-error' : undefined}
            />
            <FieldError id="task-prompt-error" errors={[errors.prompt]} />
          </Field>
          <section
            className="space-y-1 rounded-xl bg-secondary p-4 text-sm"
            aria-labelledby="manual-review"
          >
            <h2 id="manual-review" className="m-0 text-base font-medium">
              Manual review
            </h2>
            <p className="text-muted-foreground">Tutors review written responses manually.</p>
          </section>
          <p className="text-sm">Required inputs: 1</p>
          {editor.saveError && (
            <p role="alert" className="text-sm text-destructive">
              {editor.saveError}
            </p>
          )}
          <div className="flex flex-wrap gap-3 phone:flex-col">
            <Button
              className="min-h-11"
              type="submit"
              disabled={!editor.hasChanges || editor.saveComplete}
            >
              {editor.busy ? 'Saving...' : 'Save task'}
            </Button>
            <Button
              className="min-h-11"
              type="button"
              variant="outline"
              onClick={editor.openPreview}
            >
              Preview as student
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const { title, prompt } = editor.readDraft();
                setQuestions(
                  addQuestion(
                    { type: 'written_response', title, prompt: '' },
                    {
                      prompt,
                      options: [],
                      keys: [],
                      accepted: [],
                    }
                  )
                );
              }}
            >
              Add question
            </Button>
          </div>
        </fieldset>
      </form>
      {editor.preview && (
        <section
          className="space-y-4 rounded-2xl border border-border bg-card p-5"
          aria-labelledby="written-preview"
        >
          <h2 id="written-preview" className="m-0 text-lg font-semibold">
            Student preview
          </h2>
          <CoreExercise task={{ type: 'written_response', prompt: editor.previewPrompt }} />
          <Button
            type="button"
            className="min-h-11"
            variant="outline"
            onClick={editor.closePreview}
          >
            Back to editor
          </Button>
        </section>
      )}
    </div>
  );
}
