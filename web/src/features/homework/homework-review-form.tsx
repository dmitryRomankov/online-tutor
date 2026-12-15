'use client';

import { ChangeEvent, SubmitEvent, useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/features/auth/auth-provider';
import { homeworkApi, HomeworkApiError } from './api';
import type { HomeworkInput } from './api';
import { homeworkKey, useHomeworkSession } from './useHomework';

export function HomeworkReviewForm({
  id,
  revisionId,
  input,
}: {
  id: string;
  revisionId: string;
  input: HomeworkInput;
}) {
  const fieldId = useId();
  const { user } = useAuth();
  const cache = useQueryClient();
  const [comment, setComment] = useState('');
  const attempt = useRef<{ id: string; comment: string }>(undefined);

  const review = useMutation({
    mutationFn: (request: { id: string; comment: string }) =>
      homeworkApi.review(id, input.itemId, input.id, request.id, {
        revisionId,
        expectedRevision: input.revision,
        comment: request.comment,
      }),
    onSuccess: async () => {
      attempt.current = undefined;
      setComment('');
      await cache.invalidateQueries({ queryKey: homeworkKey(user?.id) });
    },
  });

  useHomeworkSession(review.error);

  const handleCommentChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setComment(event.target.value);
    if (review.isError) review.reset();
  };

  const handleSubmitReview = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = comment.trim();
    if (!text || review.isPending) return;
    if (attempt.current?.comment !== text) {
      attempt.current = { id: crypto.randomUUID(), comment: text };
    }
    review.mutate(attempt.current);
  };

  const error =
    review.error instanceof HomeworkApiError
      ? review.error.message
      : 'Feedback could not be confirmed. Retry to save it.';

  return (
    <form onSubmit={handleSubmitReview}>
      <Field data-invalid={review.isError || undefined}>
        <FieldLabel htmlFor={fieldId}>Tutor feedback</FieldLabel>
        <Textarea
          id={fieldId}
          value={comment}
          maxLength={2000}
          disabled={review.isPending}
          aria-invalid={review.isError}
          aria-describedby={review.isError ? `${fieldId}-error` : undefined}
          onChange={handleCommentChange}
        />
        {review.isError && <FieldError id={`${fieldId}-error`}>{error}</FieldError>}
        <Button type="submit" className="self-start" disabled={!comment.trim() || review.isPending}>
          {review.isPending ? 'Saving feedback...' : review.isError ? 'Retry save' : 'Save feedback'}
        </Button>
      </Field>
    </form>
  );
}
