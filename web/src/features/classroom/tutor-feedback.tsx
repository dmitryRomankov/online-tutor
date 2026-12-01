'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Field, FieldLabel } from '@/components/ui/field';
import { useScheduleAuth } from '@/features/schedule/schedule-queries';
import { classroomErrorMessage } from './classroom-api';
import { publishFeedback } from './feedback-api';
import type { FeedbackPublication } from './feedback-api';
import type { Activity } from './answer-drafts';

type Props = {
  sessionId: string;
  item: Activity;
  activationRevision: number;
  blocked: boolean;
  sync: () => Promise<unknown>;
};

type Review = { inputId: string; revision: number; text: string };

export function TutorFeedback({ sessionId, item, activationRevision, blocked, sync }: Props) {
  const [review, setReview] = useState<Review>();
  const [comment, setComment] = useState('');
  const [confirm, setConfirm] = useState(false);
  const mutation = useMutation({
    mutationFn: (request: FeedbackPublication) => publishFeedback(sessionId, item.id, request),
    onSettled: () => sync(),
    onSuccess: (_, request) => {
      if (request.written) {
        setReview(undefined);
        setComment('');
      }
      setConfirm(false);
    },
    retry: false,
  });

  useScheduleAuth(mutation.error);

  const format = item.task?.format;
  const automatic = format === 'single_choice' || format === 'fill_blanks';
  if (!automatic && format !== 'written_response') return null;

  const prior = mutation.variables?.written;
  const published = prior && item.feedback.some((entry) => entry.id === prior.id);
  const released = Boolean(item.automaticFeedback);
  const disabled = blocked || mutation.isPending;
  const error = mutation.error && !published && !released;
  const answer = item.answers.find((entry) => entry.text?.trim());

  function submit() {
    if (!review) return;
    const text = comment.trim();
    const id =
      prior?.comment === text &&
      prior?.reviewedRevision === review.revision &&
      prior?.inputId === review.inputId
        ? prior.id
        : crypto.randomUUID();
    mutation.mutate({
      activationRevision,
      written: { id, inputId: review.inputId, reviewedRevision: review.revision, comment: text },
    });
  }

  return (
    <section
      aria-label="Feedback controls"
      className="space-y-3 rounded-lg border border-input p-3"
    >
      {automatic &&
        (released || mutation.isSuccess ? (
          <p role="status" className="text-sm font-medium">
            Feedback released
          </p>
        ) : confirm ? (
          <>
            <p className="text-sm">
              Release correct answers and results for this activity? The student can keep editing.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() => {
                  setConfirm(false);
                  mutation.reset();
                }}
                className="min-h-11 phone:w-full"
              >
                Cancel
              </Button>
              <Button
                disabled={disabled}
                onClick={() => mutation.mutate({ activationRevision })}
                className="min-h-11 phone:w-full"
              >
                {mutation.isPending ? 'Publishing…' : error ? 'Retry release' : 'Confirm release'}
              </Button>
            </div>
          </>
        ) : (
          <Button
            disabled={disabled}
            onClick={() => setConfirm(true)}
            className="min-h-11 phone:w-full"
          >
            Release feedback
          </Button>
        ))}
      {!automatic &&
        (review && !published ? (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <p className="text-sm font-medium">Reviewing saved revision {review.revision}</p>
            <p className="wrap-anywhere whitespace-pre-wrap text-sm text-muted-foreground">
              {review.text}
            </p>
            <Field>
              <FieldLabel htmlFor="live-tutor-comment">Tutor comment</FieldLabel>
              <Textarea
                id="live-tutor-comment"
                value={comment}
                maxLength={2000}
                disabled={mutation.isPending}
                onChange={(event) => setComment(event.target.value)}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => {
                  setReview(undefined);
                  setComment('');
                  mutation.reset();
                }}
                className="min-h-11 phone:w-full"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={disabled || !comment.trim()}
                className="min-h-11 phone:w-full"
              >
                {mutation.isPending
                  ? 'Publishing…'
                  : error
                    ? 'Retry publication'
                    : 'Publish comment'}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {(published || mutation.isSuccess) && (
              <p role="status" className="text-sm font-medium">
                Comment published
              </p>
            )}
            <Button
              disabled={disabled || !answer?.text}
              onClick={() => {
                if (!answer?.text) return;
                setComment('');
                setReview({
                  inputId: answer.inputId,
                  revision: answer.revision,
                  text: answer.text,
                });
                mutation.reset();
              }}
              className="min-h-11 phone:w-full"
            >
              Write feedback
            </Button>
          </>
        ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {classroomErrorMessage(mutation.error)}
        </p>
      )}
    </section>
  );
}
