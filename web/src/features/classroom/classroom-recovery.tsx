import { ReleasedSolutions } from './released-solutions';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import { LabelingImage } from '@/features/tasks/labeling-image';
import { classroomImageUrl } from './classroom-api';
import type { ClassroomSnapshot } from './classroom-api';

import { TutorAnswerReview } from './tutor-answer-review';

export function ClassroomRecovery({ online, refresh }: { online: boolean; refresh: () => void }) {
  return (
    <section className="space-y-2 rounded-2xl border border-input bg-card p-4 sm:p-6">
      <p role="status" className="font-semibold">
        Reconnecting to the classroom...
      </p>
      <p className="text-sm text-muted-foreground">Showing the last confirmed lesson state.</p>
      <Button
        variant="outline"
        className="min-h-11 phone:w-full"
        disabled={!online}
        onClick={refresh}
      >
        Retry connection
      </Button>
    </section>
  );
}

type RestoredContentProps = {
  session: ClassroomSnapshot;
  hasDraft?: (itemId: string) => boolean;
  renderProgress?: (item: ClassroomSnapshot['items'][number]) => ReactNode;
  renderTutorFeedback?: (item: ClassroomSnapshot['items'][number]) => ReactNode;
  renderEditor?: (
    item: ClassroomSnapshot['items'][number]
  ) => { content: ReactNode; includesPassage: boolean; includesFeedback?: boolean } | null;
};

export function RestoredContent({
  session,
  renderEditor,
  renderTutorFeedback,
  renderProgress,
  hasDraft,
}: RestoredContentProps) {
  const ended = session.state === 'ended';
  const items = ended ? session.items : session.items.filter((item) => item.active);
  if (!items.length) return null;

  return (
    <section
      aria-label={ended ? 'Recovered lesson record' : 'Current activity'}
      className="space-y-3"
    >
      <h2 className="text-lg font-semibold">
        {ended ? 'Saved lesson activity' : 'Current activity'}
      </h2>
      {items.map((item) => {
        const editor = ended ? null : renderEditor?.(item);
        return (
          <article
            key={item.id}
            className="space-y-3 rounded-2xl border border-input bg-card p-4 sm:p-6"
          >
            {item.task && (
              <>
                <h3 className="font-semibold">{item.task.title}</h3>
                <p className="whitespace-pre-wrap wrap-anywhere">{item.task.prompt}</p>
                {item.task.passage &&
                  !editor?.includesPassage &&
                  (ended || !renderTutorFeedback || item.task.format !== 'fill_blanks') && (
                    <p className="whitespace-pre-wrap wrap-anywhere">{item.task.passage}</p>
                  )}
              </>
            )}
            {item.text && <p className="whitespace-pre-wrap wrap-anywhere">{item.text}</p>}
            {item.link && (
              <a className="break-all underline" href={item.link} target="_blank" rel="noreferrer">
                {item.link}
              </a>
            )}
            {item.hasImage && item.task?.format === 'image_labeling' && (
              <LabelingImage
                src={classroomImageUrl(session.id, item.id)}
                description={item.task.prompt}
                fields={item.task.inputs ?? []}
              />
            )}
            {item.hasImage && item.task?.format !== 'image_labeling' && (
              <Image
                src={classroomImageUrl(session.id, item.id)}
                alt="Shared lesson material"
                crossOrigin="use-credentials"
                unoptimized
                width={640}
                height={400}
                className="h-auto max-w-full rounded-lg"
              />
            )}
            {!ended && session.queue && item.task && item.answers.length === 0 && (
              <p role="status" className="text-sm text-muted-foreground">
                Waiting for a confirmed answer.
              </p>
            )}
            {renderProgress?.(item)}
            {editor?.content}
            {!ended && renderTutorFeedback && item.task?.inputs?.length ? (
              <TutorAnswerReview item={item} />
            ) : null}
            {!editor &&
              (ended || !renderTutorFeedback || !item.task?.inputs?.length) &&
              item.answers.length > 0 && (
                <dl className="space-y-2">
                  {item.answers.map((answer) => (
                    <div key={answer.inputId}>
                      <dt className="font-medium">{answer.label}</dt>
                      <dd className="wrap-anywhere whitespace-pre-wrap text-sm">
                        {answer.text ?? answer.choices.map((choice) => choice.label).join(', ')}
                      </dd>
                      <dd className="text-sm text-muted-foreground">
                        Saved revision {answer.revision}
                        {item.automaticFeedback || answer.correctness === null
                          ? ''
                          : answer.correctness
                            ? ' - Correct'
                            : ' - Incorrect'}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            {!ended && renderTutorFeedback?.(item)}
            {!editor?.includesFeedback && (
              <ReleasedSolutions item={item} editing={Boolean(editor && hasDraft?.(item.id))} />
            )}
            {item.feedback.map((feedback) => (
              <div key={feedback.id}>
                <p className="text-sm font-medium">
                  Tutor feedback -{' '}
                  {item.answers.find((answer) => answer.inputId === feedback.inputId)?.label} -
                  revision {feedback.revision}
                  {ended &&
                    item.answers.some(
                      (answer) =>
                        answer.inputId === feedback.inputId && answer.revision > feedback.revision
                    ) &&
                    ' (earlier answer)'}
                </p>
                <p className="wrap-anywhere whitespace-pre-wrap text-sm">{feedback.comment}</p>
              </div>
            ))}
          </article>
        );
      })}
    </section>
  );
}
