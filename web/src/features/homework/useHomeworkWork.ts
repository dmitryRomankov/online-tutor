'use client';

import { answerValue, sameAnswer, asText, type AnswerValue } from '@/features/tasks/answer-value';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { homeworkDraftPrefix } from '@/lib/homework-draft-storage';
import { useAuth } from '@/features/auth/auth-provider';
import { HomeworkApiError, homeworkApi } from './api';
import type {
  AnswerEdit,
  HomeworkDetail,
  HomeworkInput,
  HomeworkSubmission,
  HomeworkWork,
} from './api';
import { homeworkKey, useHomeworkSession } from './useHomework';

const stored = z.object({
  drafts: z.record(
    z.string(),
    z.object({
      value: answerValue,
      base: z.number().int().nonnegative(),
      phase: z.enum(['failed', 'conflict']).optional(),
      request: z
        .object({
          revisionId: z.uuid(),
          clientEventId: z.uuid(),
          expectedRevision: z.number().int().nonnegative(),
          value: answerValue,
        })
        .optional(),
    })
  ),
  submission: z
    .object({ revisionId: z.uuid(), expectedRevisions: z.array(z.number().int().nonnegative()) })
    .optional(),
});
type Drafts = z.infer<typeof stored>['drafts'];
const inputKey = (input: HomeworkInput) => `${input.itemId}:${input.id}`;

function load(key: string, editable: boolean): z.infer<typeof stored> {
  try {
    if (editable) return stored.parse(JSON.parse(sessionStorage.getItem(key) ?? '{"drafts":{}}'));
  } catch {
    // Server-confirmed answers are still available when storage is blocked or stale.
  }
  return { drafts: {} };
}

export function useHomeworkWork(assignment: HomeworkDetail, work: HomeworkWork) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const key = `${homeworkDraftPrefix}${user?.id}:${assignment.id}:${work.revisionId}`;
  const detailKey = [...homeworkKey(user?.id), assignment.id];
  const [initial] = useState(() => load(key, work.editable));
  const [drafts, setDrafts] = useState(initial.drafts);
  const [attempt, setAttempt] = useState<HomeworkSubmission | undefined>(initial.submission);
  const [submitting, setSubmitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<unknown>();
  useHomeworkSession(error);

  const pending = useRef(initial.drafts);
  const submission = useRef(initial.submission);
  const queue = useRef<Promise<boolean> | undefined>(undefined);
  const submittingNow = useRef(false);
  const mounted = useRef(false);
  const current = useRef(work);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const previous = new Map(current.current.inputs.map((input) => [inputKey(input), input]));
    current.current = {
      ...work,
      inputs: work.inputs.map((input) => {
        const known = previous.get(inputKey(input));
        return known && known.revision > input.revision ? known : input;
      }),
    };
  }, [work]);

  function persist() {
    try {
      if (Object.keys(pending.current).length || submission.current) {
        sessionStorage.setItem(
          key,
          JSON.stringify({ drafts: pending.current, submission: submission.current })
        );
      } else sessionStorage.removeItem(key);
    } catch {
      // The network save remains usable if session storage is unavailable.
    }
  }

  const removeLockedStorage = useEffectEvent(() => {
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* Storage unavailable. */
    }
  });
  useEffect(() => {
    if (!work.editable) removeLockedStorage();
  }, [key, work.editable]);

  function replaceDraft(id: string, draft?: Drafts[string]) {
    if (!mounted.current) return;
    const next = { ...pending.current };
    if (draft) next[id] = draft;
    else delete next[id];
    pending.current = next;
    persist();
    setDrafts(next);
  }

  function change(input: HomeworkInput, raw: AnswerValue) {
    if (!current.current.editable || submittingNow.current || submission.current) return;
    const id = inputKey(input);
    const value = raw === '' ? null : raw;
    const draft = pending.current[id];
    replaceDraft(id, draft ? { ...draft, value } : { value, base: input.revision });
    setNotice('');
  }

  function updateDetail(detail: HomeworkDetail) {
    if (!mounted.current) return;
    if (detail.work) current.current = detail.work;
    cache.setQueryData(detailKey, detail);
    void cache.invalidateQueries({ queryKey: homeworkKey(user?.id), exact: true });
  }

  async function reload() {
    const detail = await homeworkApi.detail(assignment.id);
    updateDetail(detail);
    return detail;
  }

  function acknowledge(input: HomeworkInput, result: { revision: number; value: AnswerValue }) {
    const merge = (item: HomeworkInput) =>
      inputKey(item) === inputKey(input) && item.revision <= result.revision
        ? { ...item, ...result }
        : item;
    current.current = { ...current.current, inputs: current.current.inputs.map(merge) };
    cache.setQueryData<HomeworkDetail>(detailKey, (detail) =>
      detail?.work
        ? { ...detail, work: { ...detail.work, inputs: detail.work.inputs.map(merge) } }
        : detail
    );
  }

  async function saveOne(input: HomeworkInput, draft: Drafts[string]) {
    const id = inputKey(input);
    if (!draft.request && draft.base !== input.revision) {
      replaceDraft(id, { ...draft, phase: 'conflict' });
      return false;
    }
    const request: AnswerEdit = draft.request ?? {
      revisionId: work.revisionId,
      clientEventId: crypto.randomUUID(),
      expectedRevision: draft.base,
      value: draft.value,
    };
    replaceDraft(id, { ...draft, request });
    try {
      const result = await homeworkApi.save(assignment.id, input.itemId, input.id, request);
      if (!mounted.current) return false;
      acknowledge(input, { revision: result.revision, value: result.value });
      const latest = pending.current[id];
      if (latest && sameAnswer(latest.value, request.value)) replaceDraft(id);
      else if (latest) replaceDraft(id, { value: latest.value, base: result.revision });
      return true;
    } catch (failure) {
      if (!mounted.current) return false;
      const latest = pending.current[id];
      const rejected = failure instanceof HomeworkApiError && failure.status < 500;
      const conflict = rejected && failure.status === 409;
      if (latest)
        replaceDraft(id, {
          ...latest,
          request: rejected ? undefined : request,
          phase: conflict ? 'conflict' : 'failed',
        });
      setError(failure);
      if (conflict) await reload().catch(() => {});
      return false;
    }
  }

  function flush() {
    if (queue.current) return queue.current;
    if (!current.current.editable || submission.current) return Promise.resolve(false);
    setSaving(true);
    const flushQueue = async () => {
      while (mounted.current && current.current.editable) {
        const input = current.current.inputs.find((item) => {
          const draft = pending.current[inputKey(item)];
          return draft && !draft.phase;
        });
        if (!input) return Object.keys(pending.current).length === 0;
        if (!(await saveOne(input, pending.current[inputKey(input)]))) return false;
      }
      return false;
    };
    queue.current = flushQueue().finally(() => {
      queue.current = undefined;
      if (mounted.current) setSaving(false);
    });
    return queue.current;
  }

  const autosave = useEffectEvent(() => {
    void flush();
  });
  useEffect(() => {
    if (
      !work.editable ||
      submitting ||
      attempt ||
      saving ||
      !Object.values(drafts).some((draft) => !draft.phase)
    )
      return;
    const timeout = window.setTimeout(() => autosave(), 450);
    return () => window.clearTimeout(timeout);
  }, [work.editable, drafts, saving, submitting, attempt]);

  function resolve(input: HomeworkInput, action: 'retry' | 'mine' | 'saved') {
    const id = inputKey(input);
    const draft = pending.current[id];
    if (!draft || submittingNow.current) return;
    if (action === 'saved') replaceDraft(id);
    else if (action === 'mine') {
      replaceDraft(id, { value: draft.value, base: input.revision });
    } else replaceDraft(id, { ...draft, phase: undefined });
  }

  function setSubmission(value?: HomeworkSubmission) {
    if (!mounted.current) return;
    submission.current = value;
    persist();
    setAttempt(value);
  }

  async function sendSubmission(request: HomeworkSubmission) {
    try {
      const detail = await homeworkApi.submit(assignment.id, request);
      setSubmission();
      updateDetail(detail);
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure);
      const detail = await reload().catch(() => undefined);
      if (!mounted.current) return;
      if (
        detail?.submittedAt ||
        (failure instanceof HomeworkApiError && failure.status < 500 && detail)
      ) {
        if (
          detail?.submittedAt &&
          detail.work?.inputs.some(
            (input, index) => input.revision !== request.expectedRevisions[index]
          )
        ) {
          setNotice('Homework was submitted with different answers in another tab.');
        } else if (!detail?.submittedAt) {
          setNotice(
            failure instanceof HomeworkApiError ? failure.message : 'Submission was not confirmed.'
          );
        }
        setSubmission();
      } else setNotice('Submission could not be confirmed. Retry to check and finish submitting.');
    }
  }

  async function submit() {
    if (submittingNow.current || !current.current.editable) return;
    submittingNow.current = true;
    setSubmitting(true);
    setNotice('');
    try {
      if (submission.current) {
        await sendSubmission(submission.current);
        return;
      }
      if (!(await flush())) {
        if (mounted.current) setNotice('Resolve unsaved answers before submitting.');
        return;
      }
      if (!mounted.current || !current.current.editable) return;
      if (
        current.current.inputs.some(
          (input) =>
            input.required &&
            (Array.isArray(input.value) ? !input.value.length : !asText(input.value).trim())
        )
      ) {
        setNotice('Complete all required answers before submitting.');
        return;
      }
      const request = {
        revisionId: work.revisionId,
        expectedRevisions: current.current.inputs.map((input) => input.revision),
      };
      setSubmission(request);
      await sendSubmission(request);
    } finally {
      submittingNow.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  return { drafts, saving, submitting, attempt, notice, change, resolve, submit };
}
