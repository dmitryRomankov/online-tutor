import type { ReactNode } from 'react';
import { ArrowRight, ChevronDown, Circle, Square } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { taskFormatLabels, type TaskType } from './api';

const examples = {
  single_choice: {
    description: 'Students select one answer from a list.',
    preview: (
      <>
        <p>She ___ to work every day.</p>
        <ul className="space-y-1">
          {['go', 'goes', 'going'].map((choice) => (
            <li key={choice} className="flex items-center gap-2">
              <span
                className="size-3 rounded-full border border-muted-foreground"
                aria-hidden="true"
              />
              {choice}
            </li>
          ))}
        </ul>
      </>
    ),
  },
  fill_blanks: {
    description: 'Students type missing words directly into a sentence.',
    preview: (
      <p className="leading-8">
        She{' '}
        <span className="inline-block h-7 w-12 rounded-md border border-input bg-background align-middle">
          <span className="sr-only">blank</span>
        </span>{' '}
        to work every day.
      </p>
    ),
  },
  written_response: {
    description: 'Students answer an open-ended prompt in their own words.',
    preview: (
      <>
        <p>Describe your morning routine.</p>
        <div className="h-16 rounded-md border border-input bg-background" aria-hidden="true" />
      </>
    ),
  },
  multiple_selection: {
    description: 'Choose every correct option.',
    preview: (
      <>
        <p>Select the past-tense verbs.</p>
        <div className="flex flex-wrap gap-3">
          {['went', 'go', 'saw'].map((choice) => (
            <span key={choice} className="inline-flex items-center gap-1">
              <Square className="size-3 shrink-0" aria-hidden="true" />
              {choice}
            </span>
          ))}
        </div>
      </>
    ),
  },
  true_false: {
    description: 'Decide whether each statement is true.',
    preview: (
      <>
        <p>The past tense of go is went.</p>
        <div className="flex flex-wrap gap-3">
          {['True', 'False'].map((choice) => (
            <span key={choice} className="inline-flex items-center gap-1">
              <Circle className="size-3 shrink-0" aria-hidden="true" />
              {choice}
            </span>
          ))}
        </div>
      </>
    ),
  },
  matching: {
    description: 'Pair each prompt with an answer.',
    preview: (
      <>
        {['Bonjour', 'Merci'].map((label) => (
          <p key={label} className="flex flex-wrap items-center justify-between gap-2">
            {label}
            <span className="inline-flex items-center gap-1 rounded border bg-background px-2">
              Choose a match
              <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
            </span>
          </p>
        ))}
      </>
    ),
  },
  categorization: {
    description: 'Sort items into categories.',
    preview: (
      <>
        {['Apple', 'Carrot'].map((label) => (
          <p key={label} className="flex flex-wrap items-center justify-between gap-2">
            {label}
            <span className="inline-flex items-center gap-1 rounded border bg-background px-2">
              Choose a category
              <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
            </span>
          </p>
        ))}
      </>
    ),
  },
  word_ordering: {
    description: 'Drag words into the correct order.',
    preview: (
      <>
        <p>Put the words in order.</p>
        <div className="flex flex-wrap gap-2">
          {['home', 'I', 'walked'].map((word) => (
            <span key={word} className="rounded border bg-background px-2">
              {word}
            </span>
          ))}
        </div>
      </>
    ),
  },
  error_correction: {
    description: 'Rewrite a sentence to correct it.',
    preview: (
      <>
        <p>She go to work every day.</p>
        <div className="h-8 rounded border bg-background" />
      </>
    ),
  },
  image_labeling: {
    description: 'Name the numbered parts of an image.',
    preview: (
      <>
        <p>Label the picture.</p>
        <div className="flex flex-wrap gap-3">
          {[1, 2].map((number) => (
            <span key={number} className="inline-flex items-center gap-2">
              Marker {number}
              <span className="h-6 w-12 rounded border bg-background" aria-hidden="true" />
            </span>
          ))}
        </div>
      </>
    ),
  },
};

export const taskFormatGroups = [
  {
    title: 'Choice and classification',
    formats: ['single_choice', 'multiple_selection', 'true_false', 'matching', 'categorization'],
  },
  {
    title: 'Writing and ordering',
    formats: ['fill_blanks', 'written_response', 'word_ordering', 'error_correction'],
  },
  { title: 'Image labeling', formats: ['image_labeling'] },
] as const satisfies readonly { title: string; formats: readonly TaskType[] }[];

export const exerciseCardGrid = 'grid gap-4 lg:grid-cols-3 lg:grid-rows-[auto_auto]';

export const exerciseCardAction =
  'group rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring lg:row-span-2 lg:grid lg:grid-rows-subgrid';

export function ExercisePreviewCard({
  format: code,
  labelId,
}: {
  format: TaskType;
  labelId: string;
}) {
  return (
    <ActivityPreviewCard
      labelId={labelId}
      title={taskFormatLabels[code]}
      description={examples[code].description}
    >
      {examples[code].preview}
    </ActivityPreviewCard>
  );
}

export function ActivityPreviewCard({
  labelId,
  title,
  description,
  children,
}: {
  labelId: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card className="h-full shadow-none transition-colors group-hover:border-ring group-hover:bg-accent/50 lg:row-span-2 lg:grid lg:grid-rows-subgrid">
      <CardHeader>
        <CardTitle id={labelId} className="flex items-center justify-between gap-2">
          {title}
          <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-full space-y-2 rounded-md bg-muted p-3 text-sm">{children}</div>
      </CardContent>
    </Card>
  );
}
