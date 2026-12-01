import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type {
  AnswerEdit,
  AnswerReceipt,
  AnswerTarget,
  ClassroomAnswerRepository,
} from '../application/classroom-answers.js';
import { LessonError } from '../application/lessons.js';

const choiceId = z.uuid();
const findInput = `
  SELECT s.state_code AS state, s.tutor_student_id AS "linkId",
    input.kind_code AS kind, task.type_code AS format
  FROM public.sessions s
  JOIN public.tutor_students link ON link.id = s.tutor_student_id
  JOIN public.session_items item ON item.session_id = s.id
  JOIN public.session_content pin ON pin.session_id = s.id
  JOIN public.lesson_items lesson ON lesson.id = item.lesson_item_id
    AND lesson.lesson_version_id = pin.lesson_version_id
  JOIN public.task_versions task ON task.id = lesson.task_version_id
  JOIN public.task_inputs input ON input.task_version_id = task.id
  WHERE s.id = $1 AND item.id = $2 AND input.id = $3 AND link.student_id = $4`;

type SavedEvent = AnswerReceipt & { activationRevision: number | null };

export class PostgresClassroomAnswers implements ClassroomAnswerRepository {
  constructor(private readonly pool?: Pool) {}

  async save(studentId: string, target: AnswerTarget, edit: AnswerEdit) {
    const client = await this.pool?.connect().catch(() => undefined);
    if (!client) throw new LessonError('unavailable');
    try {
      await client.query('BEGIN');
      const receipt = await this.commitAnswer(client, studentId, target, edit);
      await client.query('COMMIT');
      return receipt;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error instanceof LessonError) throw error;
      if (error && typeof error === 'object' && 'code' in error && error.code === '23514') {
        throw new LessonError('answer_inactive');
      }
      throw new LessonError('unavailable');
    } finally {
      client.release();
    }
  }

  private async commitAnswer(
    client: PoolClient,
    studentId: string,
    target: AnswerTarget,
    edit: AnswerEdit
  ): Promise<AnswerReceipt> {
    const { sessionId, itemId, inputId } = target;
    const {
      rows: [input],
    } = await client.query<{
      state: string;
      linkId: string;
      kind: string;
      format: string;
    }>(findInput, [sessionId, itemId, inputId, studentId]);
    if (!input) throw new LessonError('not_found');
    const value = normalizeAnswer(input.kind, input.format, edit.value);
    const replay = await readReceipt(client, target, edit, value);
    if (replay) return replay;
    if (input.state !== 'active') throw new LessonError('answer_inactive');

    // End and reveal take these same locks. Recheck the receipt after waiting.
    await client.query('SELECT private.require_link($1)', [input.linkId]);
    const {
      rows: [session],
    } = await client.query<{ state: string }>(
      'SELECT state_code AS state FROM public.sessions WHERE id = $1 FOR UPDATE',
      [sessionId]
    );
    const concurrentReplay = await readReceipt(client, target, edit, value);
    if (concurrentReplay) return concurrentReplay;
    if (session.state !== 'active') throw new LessonError('answer_inactive');

    const { rowCount } = await client.query(
      `SELECT 1 FROM public.session_active_items
       WHERE session_id = $1 AND session_item_id = $2 AND activation_revision = $3`,
      [sessionId, itemId, edit.activationRevision]
    );
    if (!rowCount) throw new LessonError('answer_inactive');
    if (input.kind === 'single_choice' && value !== null) {
      const allowed = await client.query(
        'SELECT 1 FROM public.task_input_choices WHERE input_id = $1 AND choice_id = $2',
        [inputId, value]
      );
      if (!allowed.rowCount) throw new LessonError('invalid_answer');
    }
    return insertRevision(client, target, edit, value, input.kind === 'single_choice');
  }
}

function normalizeAnswer(kind: string, format: string, value: string | null) {
  if (kind === 'single_choice' && format === 'single_choice') {
    if (value === null || choiceId.safeParse(value).success) return value?.toLowerCase() ?? null;
  } else if (kind === 'text' && (format === 'fill_blanks' || format === 'written_response')) {
    if (value === null || value.length <= (format === 'fill_blanks' ? 500 : 5000)) {
      return value === '' ? null : value;
    }
  }
  throw new LessonError('invalid_answer');
}

async function readReceipt(
  client: PoolClient,
  { itemId, inputId }: AnswerTarget,
  edit: AnswerEdit,
  value: string | null
) {
  const {
    rows: [event],
  } = await client.query<SavedEvent>(
    `SELECT revision.client_event_id AS "clientEventId", revision.revision_no AS revision,
       revision.activation_revision AS "activationRevision",
       COALESCE(revision.text_value, choice.choice_id::text) AS value
     FROM public.responses answer
     JOIN public.response_revisions revision ON revision.response_id = answer.id
     LEFT JOIN public.response_choice_values choice
       ON choice.response_revision_id = revision.id AND choice.position = 1
     WHERE answer.session_item_id = $1 AND answer.input_id = $2 AND revision.client_event_id = $3`,
    [itemId, inputId, edit.clientEventId]
  );
  if (!event) return undefined;
  if (
    event.value !== value ||
    event.revision !== edit.expectedRevision + 1 ||
    event.activationRevision !== edit.activationRevision
  ) {
    throw new LessonError('answer_event_conflict');
  }
  return { clientEventId: event.clientEventId, revision: event.revision, value: event.value };
}

async function insertRevision(
  client: PoolClient,
  { itemId, inputId }: AnswerTarget,
  edit: AnswerEdit,
  value: string | null,
  isChoice: boolean
): Promise<AnswerReceipt> {
  const {
    rows: [current],
  } = await client.query<{ id: string; revision: number }>(
    `SELECT answer.id, COALESCE(max(revision.revision_no), 0) AS revision
     FROM public.responses answer
     LEFT JOIN public.response_revisions revision ON revision.response_id = answer.id
     WHERE answer.session_item_id = $1 AND answer.input_id = $2
     GROUP BY answer.id`,
    [itemId, inputId]
  );
  if ((current?.revision ?? 0) !== edit.expectedRevision) throw new LessonError('answer_conflict');
  const answer =
    current ??
    (
      await client.query<{ id: string }>(
        'INSERT INTO public.responses(session_item_id, input_id) VALUES ($1, $2) RETURNING id',
        [itemId, inputId]
      )
    ).rows[0];
  const revision = edit.expectedRevision + 1;
  const {
    rows: [saved],
  } = await client.query<{ id: string }>(
    `INSERT INTO public.response_revisions
       (response_id, revision_no, client_event_id, text_value, activation_revision)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [answer.id, revision, edit.clientEventId, isChoice ? null : value, edit.activationRevision]
  );
  if (isChoice && value !== null) {
    await client.query('INSERT INTO public.response_choice_values VALUES ($1, $2, 1)', [
      saved.id,
      value,
    ]);
  }
  return { clientEventId: edit.clientEventId, revision, value };
}
