'use client';

import { sameAnswer, type AnswerValue } from '@/features/tasks/answer-value';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ScheduleApiError } from '@/features/schedule/api';
import { useScheduleAuth } from '@/features/schedule/schedule-queries';
import type { ClassroomSnapshot } from './classroom-api';
import {
  answerIsActive,
  confirmedAnswer,
  draftKey,
  loadDrafts,
  needsConfirmation,
  persistDrafts,
} from './answer-drafts';
import type {
  Activity,
  AnswerDraft,
  AnswerDrafts,
  AnswerInput,
  ConfirmedAnswer,
} from './answer-drafts';
import { saveLiveAnswer } from './live-answer-api';

const delay = 250;
const maxDelay = 700;
type Changes = (drafts: AnswerDrafts) => AnswerDrafts;

export function useLiveAnswerDrafts(
  storageKey: string,
  session: ClassroomSnapshot,
  connected: boolean,
  sync: () => Promise<unknown>
) {
  const [drafts, setDrafts] = useState<AnswerDrafts>({});
  const [receipts, setReceipts] = useState<Record<string, ConfirmedAnswer>>({});
  const [ready, setReady] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [accessError, setAccessError] = useState<unknown>(null);
  const latest = useRef<AnswerDrafts>({});
  const sending = useRef(new Set<string>());
  const mounted = useRef(false);
  const wasConnected = useRef(connected);
  const reconciling = useRef(false);

  useScheduleAuth(accessError);

  const update = useCallback(
    (changes: Changes) => {
      const next = changes(latest.current);
      latest.current = next;
      try {
        persistDrafts(storageKey, next);
      } catch {
        setStorageUnavailable(true);
      }
      setDrafts(next);
    },
    [storageKey]
  );

  useEffect(() => {
    mounted.current = true;
    const hydrate = window.setTimeout(() => {
      try {
        const recovered = loadDrafts(storageKey);
        latest.current = retryInterrupted(recovered);
        setDrafts(latest.current);
      } catch {
        setStorageUnavailable(true);
      }
      setReady(true);
    });
    return () => {
      mounted.current = false;
      window.clearTimeout(hydrate);
    };
  }, [storageKey]);

  const savedAnswer = useCallback(
    (item: Activity | undefined, itemId: string, inputId: string) => {
      const snapshot = confirmedAnswer(item, inputId);
      const receipt = receipts[draftKey(itemId, inputId)];
      return receipt && receipt.revision > snapshot.revision ? receipt : snapshot;
    },
    [receipts]
  );

  const send = useCallback(
    async (key: string) => {
      const entry = latest.current[key];
      if (!entry || entry.phase || sending.current.has(key)) return;
      const request = entry.request ?? {
        clientEventId: crypto.randomUUID(),
        expectedRevision: entry.baseRevision,
        activationRevision: entry.activationRevision,
        value: entry.value,
      };

      sending.current.add(key);
      update((previous) => ({ ...previous, [key]: { ...entry, request } }));

      try {
        const receipt = await saveLiveAnswer(session.id, entry.itemId, entry.inputId, request);
        if (!mounted.current) return;
        setReceipts((previous) => ({ ...previous, [key]: receipt }));
        update((previous) => acknowledge(previous, key, receipt));
      } catch (error) {
        if (!mounted.current) return;
        if (error instanceof ScheduleApiError && (error.status === 401 || error.status === 403)) {
          setAccessError(error);
          void sync();
        }
        const phase = failurePhase(error);
        update((previous) => ({
          ...previous,
          [key]: { ...previous[key], phase, request: phase === 'failed' ? request : undefined },
        }));

        if (phase === 'conflict' || phase === 'inactive') void sync();
      } finally {
        sending.current.delete(key);
      }
    },
    [session.id, sync, update]
  );

  useEffect(() => {
    if (!connected) wasConnected.current = false;
    if (!ready || !connected || reconciling.current) return;
    if (!wasConnected.current) {
      reconciling.current = true;
      const resumeAfterRefresh = () => {
        reconciling.current = false;
        wasConnected.current = true;
        if (mounted.current) update(retryInterrupted);
      };
      void sync().then(resumeAfterRefresh, resumeAfterRefresh);
      return;
    }
    const timers = Object.entries(drafts).flatMap(([key, entry]) => {
      if (entry.phase || sending.current.has(key)) return [];
      if (!entry.request) {
        if (
          !answerIsActive(session, entry) ||
          entry.activationRevision !== session.activationRevision
        )
          return [];
        const item = session.items.find((candidate) => candidate.id === entry.itemId);
        const saved = savedAnswer(item, entry.itemId, entry.inputId);
        if (needsConfirmation(entry, saved)) return [];
        if (saved.revision > entry.baseRevision && sameAnswer(saved.value, entry.value)) {
          return [
            window.setTimeout(() =>
              update((previous) =>
                previous[key] === entry ? withoutDraft(previous, key) : previous
              )
            ),
          ];
        }
      }
      return [
        window.setTimeout(
          () => {
            if (latest.current[key] === entry) void send(key);
          },
          entry.request ? 0 : Math.max(0, entry.due - Date.now())
        ),
      ];
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [connected, drafts, ready, savedAnswer, send, session, sync, update]);

  function change(item: Activity, input: AnswerInput, value: AnswerValue) {
    const key = draftKey(item.id, input.id);
    const previous = latest.current[key];
    const saved = savedAnswer(item, item.id, input.id);
    const now = Date.now();
    const started = previous && previous.due > now ? previous.started : now;
    update((entries) => ({
      ...entries,
      [key]: {
        itemId: item.id,
        inputId: input.id,
        label: input.label,
        value,
        baseRevision: previous?.baseRevision ?? saved.revision,
        activationRevision: previous?.activationRevision ?? session.activationRevision,
        started,
        due: input.kind === 'single_choice' ? now : Math.min(now + delay, started + maxDelay),
        phase: previous?.phase === 'invalid' ? undefined : previous?.phase,
        request: previous?.request,
      },
    }));
  }

  function resume(key: string, item: Activity) {
    const entry = latest.current[key];
    if (!entry || sending.current.has(key)) return;
    const saved = savedAnswer(item, entry.itemId, entry.inputId);
    update((previous) => ({
      ...previous,
      [key]: {
        ...entry,
        phase: undefined,
        baseRevision: entry.request ? entry.baseRevision : saved.revision,
        activationRevision: entry.request ? entry.activationRevision : session.activationRevision,
        due: Date.now(),
      },
    }));
  }

  function discard(key: string) {
    if (!sending.current.has(key)) update((previous) => withoutDraft(previous, key));
  }

  return { drafts, ready, storageUnavailable, savedAnswer, change, resume, discard };
}

function withoutDraft(drafts: AnswerDrafts, key: string) {
  const next = { ...drafts };
  delete next[key];
  return next;
}

function retryInterrupted(drafts: AnswerDrafts): AnswerDrafts {
  return Object.fromEntries(
    Object.entries(drafts).map(([key, entry]) => [
      key,
      entry.phase === 'failed' ? { ...entry, phase: undefined } : entry,
    ])
  );
}

function acknowledge(drafts: AnswerDrafts, key: string, receipt: ConfirmedAnswer) {
  const entry = drafts[key];
  if (sameAnswer(entry.value, receipt.value)) return withoutDraft(drafts, key);
  return {
    ...drafts,
    [key]: { ...entry, baseRevision: receipt.revision, request: undefined },
  };
}

function failurePhase(error: unknown): AnswerDraft['phase'] {
  if (!(error instanceof ScheduleApiError) || error.status >= 500) return 'failed';
  if (error.code === 'answer_inactive' || error.status === 404) return 'inactive';
  if (error.code === 'answer_conflict' || error.code === 'answer_event_conflict') return 'conflict';
  return 'invalid';
}
