import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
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
};

export const exerciseCardGrid =
  'grid gap-4 lg:grid-cols-3 lg:grid-rows-[auto_auto]';

export const exerciseCardAction =
  'group rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring lg:row-span-2 lg:grid lg:grid-rows-subgrid';

export function ExercisePreviewCard({ format: code, labelId }: { format: TaskType; labelId: string }) {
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
        <CardTitle
          id={labelId}
          className="flex items-center justify-between gap-2"
        >
          {title}
          <ArrowRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-full space-y-2 rounded-md bg-muted p-3 text-sm">
          {children}
        </div>
      </CardContent>
    </Card>
  );
}
