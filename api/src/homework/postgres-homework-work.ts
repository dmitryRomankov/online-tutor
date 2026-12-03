import type { PoolClient } from 'pg';
import type { UserIdentity } from '../auth/application/authentication.js';
import { HomeworkError } from './homework.js';
import type {
  AnswerEdit,
  AnswerTarget,
  HomeworkInput,
  HomeworkWork,
  Submission,
} from './homework.js';

type Attempt = { id: string; linkId: string; linked: boolean; submittedAt: Date | null };
type InputRow = HomeworkInput & { responseId: string | null };

async function findAttempt(
  client: PoolClient,
  actor: Pick<UserIdentity, 'id' | 'role'>,
  id: string
) {
  return (
    await client.query<Attempt>(
      `SELECT rev.id, link.id AS "linkId", link.ended_at IS NULL AS linked, rev.submitted_at AS "submittedAt"
     FROM public.homework_assignments a JOIN public.tutor_students link ON link.id=a.tutor_student_id
     JOIN LATERAL (SELECT id, submitted_at FROM public.homework_revisions WHERE assignment_id=a.id
       ORDER BY revision_no DESC LIMIT 1) rev ON true
     WHERE a.id=$1 AND $2::uuid=CASE WHEN $3='STUDENT' THEN link.student_id ELSE link.tutor_id END`,
      [id, actor.id, actor.role]
    )
  ).rows[0];
}

async function inputs(client: PoolClient, id: string, revisionId: string, target?: AnswerTarget) {
  return (
    await client.query<InputRow>(
      `SELECT i.id, hi.id AS "itemId", i.kind_code AS kind, v.type_code AS format, i.label, i.required,
        lr.response_id AS "responseId", coalesce(lr.revision_no,0) AS revision,
        coalesce(lr.text_value, selected.choice_id::text) AS value,
        coalesce((SELECT json_agg(json_build_object('id', c.id, 'label', c.label) ORDER BY c.position)
          FROM public.task_input_choices ic JOIN public.task_choices c ON c.id=ic.choice_id
          WHERE ic.input_id=i.id), '[]'::json) AS choices
     FROM public.homework_items hi JOIN public.task_versions v ON v.id=hi.task_version_id
     JOIN public.task_inputs i ON i.task_version_id=v.id
     LEFT JOIN public.latest_responses lr ON lr.homework_revision_id=$2
       AND lr.homework_item_id=hi.id AND lr.input_id=i.id
     LEFT JOIN public.response_choice_values selected ON selected.response_revision_id=lr.response_revision_id
       AND selected.position=1
     WHERE hi.assignment_id=$1 AND ($3::uuid IS NULL OR hi.id=$3)
       AND ($4::uuid IS NULL OR i.id=$4)
     ORDER BY hi.position, i.position, i.id`,
      [id, revisionId, target?.itemId ?? null, target?.inputId ?? null]
    )
  ).rows;
}

export async function homeworkWork(
  client: PoolClient,
  actor: UserIdentity,
  id: string
): Promise<HomeworkWork | null> {
  const attempt = await findAttempt(client, actor, id);
  if (!attempt || (actor.role === 'TUTOR' && !attempt.submittedAt)) return null;
  return {
    revisionId: attempt.id,
    editable: actor.role === 'STUDENT' && attempt.linked && !attempt.submittedAt,
    inputs: (await inputs(client, id, attempt.id)).map(
      ({ id, itemId, kind, format, label, required, revision, value, choices }) => ({
        id,
        itemId,
        kind,
        format,
        label,
        required,
        revision,
        value,
        choices,
      })
    ),
  };
}

function conflict() {
  return new HomeworkError(
    409,
    'homework_conflict',
    'Homework has changed. Refresh before continuing.'
  );
}
function locked() {
  return new HomeworkError(409, 'homework_locked', 'This homework can no longer be edited.');
}
async function studentAttempt(
  client: PoolClient,
  studentId: string,
  id: string,
  revisionId: string
) {
  const attempt = await findAttempt(client, { id: studentId, role: 'STUDENT' }, id);
  if (!attempt) throw new HomeworkError(404, 'homework_missing', 'Homework is unavailable.');
  if (attempt.id !== revisionId) throw conflict();
  return attempt;
}
async function lockAttempt(client: PoolClient, attempt: Attempt) {
  if (!attempt.linked) throw locked();
  await client.query('SELECT private.require_link($1)', [attempt.linkId]);
  const {
    rows: [current],
  } = await client.query<{ submittedAt: Date | null }>(
    'SELECT submitted_at AS "submittedAt" FROM public.homework_revisions WHERE id=$1 FOR UPDATE',
    [attempt.id]
  );
  return current.submittedAt;
}

function normalize(input: InputRow, value: string | null) {
  if (!['single_choice', 'fill_blanks', 'written_response'].includes(input.format)) throw locked();
  if (input.kind === 'text') {
    if (input.format === 'fill_blanks' && value && value.length > 500)
      throw new HomeworkError(400, 'homework_invalid', 'Use at most 500 characters for a blank.');
    return value?.trim() ? value : null;
  }
  if (value === null || input.choices.some((choice) => choice.id === value)) return value;
  throw new HomeworkError(400, 'homework_invalid', 'Choose an option for this question.');
}

async function replay(
  client: PoolClient,
  responseId: string | null,
  edit: AnswerEdit,
  value: string | null
) {
  if (!responseId) return;
  const {
    rows: [receipt],
  } = await client.query<{
    clientEventId: string;
    revision: number;
    value: string | null;
  }>(
    `SELECT rr.client_event_id AS "clientEventId", rr.revision_no AS revision,
      coalesce(rr.text_value, cv.choice_id::text) AS value
     FROM public.response_revisions rr LEFT JOIN public.response_choice_values cv
       ON cv.response_revision_id=rr.id AND cv.position=1
     WHERE rr.response_id=$1 AND rr.client_event_id=$2`,
    [responseId, edit.clientEventId]
  );
  if (receipt && (receipt.revision !== edit.expectedRevision + 1 || receipt.value !== value))
    throw conflict();
  return receipt;
}

export async function saveHomeworkAnswer(
  client: PoolClient,
  studentId: string,
  target: AnswerTarget,
  edit: AnswerEdit
) {
  const attempt = await studentAttempt(client, studentId, target.id, edit.revisionId);
  const findInput = async () => {
    const [found] = await inputs(client, target.id, attempt.id, target);
    if (!found) throw new HomeworkError(404, 'homework_missing', 'Homework input is unavailable.');
    return found;
  };
  let input = await findInput();
  const value = normalize(input, edit.value);
  const prior = await replay(client, input.responseId, edit, value);
  if (prior) return prior;
  const submittedAt = attempt.submittedAt ?? (await lockAttempt(client, attempt));
  input = await findInput();
  const confirmed = await replay(client, input.responseId, edit, value);
  if (confirmed) return confirmed;
  if (submittedAt) throw locked();
  if (input.revision !== edit.expectedRevision) throw conflict();
  const responseId =
    input.responseId ??
    (
      await client.query<{ id: string }>(
        'INSERT INTO public.responses(input_id,homework_revision_id,homework_item_id) VALUES($1,$2,$3) RETURNING id',
        [input.id, attempt.id, input.itemId]
      )
    ).rows[0].id;
  const revision = input.revision + 1;
  const {
    rows: [saved],
  } = await client.query<{ id: string }>(
    'INSERT INTO public.response_revisions(response_id,revision_no,client_event_id,text_value) VALUES($1,$2,$3,$4) RETURNING id',
    [responseId, revision, edit.clientEventId, input.kind === 'text' ? value : null]
  );
  if (input.kind !== 'text' && value !== null) {
    await client.query('INSERT INTO public.response_choice_values VALUES($1,$2,1)', [
      saved.id,
      value,
    ]);
  }
  return { clientEventId: edit.clientEventId, revision, value };
}

export async function submitHomework(
  client: PoolClient,
  studentId: string,
  id: string,
  submission: Submission
) {
  const attempt = await studentAttempt(client, studentId, id, submission.revisionId);
  const submittedAt = attempt.submittedAt ?? (await lockAttempt(client, attempt));
  const answers = await inputs(client, id, attempt.id);
  if (
    answers.length !== submission.expectedRevisions.length ||
    answers.some((answer, index) => answer.revision !== submission.expectedRevisions[index])
  )
    throw conflict();
  if (submittedAt) return;
  if (answers.some((answer) => answer.required && !answer.value?.trim())) {
    throw new HomeworkError(
      422,
      'homework_incomplete',
      'Complete all required answers before submitting.'
    );
  }
  await client.query(
    'UPDATE public.homework_revisions SET submitted_at=clock_timestamp() WHERE id=$1',
    [attempt.id]
  );
}
