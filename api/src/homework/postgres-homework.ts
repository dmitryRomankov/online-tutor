import { saveHomeworkReview } from './postgres-homework-review.js';
import { homeworkWork, saveHomeworkAnswer, submitHomework } from './postgres-homework-work.js';
import type { Pool, PoolClient } from 'pg';
import type { UserIdentity } from '../auth/application/authentication.js';
import { taskTypes } from '../tasks/application/tasks.js';
import { HomeworkError } from './homework.js';
import type {
  AnswerEdit,
  AnswerTarget,
  AssignmentInput,
  Submission,
  ReviewInput,
  HomeworkDetail,
  HomeworkFeedbackInput,
  HomeworkRepository,
  HomeworkSummary,
} from './homework.js';

const selection = `
  SELECT a.id, a.title, a.due_at AS "dueAt", a.created_at AS "createdAt",
    latest.submitted_at AS "submittedAt", coalesce(latest.submitted_late,false) AS "submittedLate",
    concat_ws(' ', other.name, other.lastname) AS "participantName",
    CASE latest.status WHEN 'awaiting_review' THEN 'submitted'
      WHEN 'reviewed' THEN 'reviewed' WHEN 'returned' THEN 'returned'
      ELSE CASE WHEN a.due_at < clock_timestamp() THEN 'overdue' ELSE 'assigned' END END AS status
  FROM public.homework_assignments a
  JOIN public.tutor_students link ON link.id=a.tutor_student_id
  JOIN public.users other ON other.id=CASE WHEN $2='TUTOR' THEN link.student_id ELSE link.tutor_id END
  LEFT JOIN LATERAL (
    SELECT status, submitted_at, submitted_late FROM public.homework_revision_status WHERE assignment_id=a.id
    ORDER BY revision_no DESC LIMIT 1
  ) latest ON true
  WHERE $1::uuid=CASE WHEN $2='TUTOR' THEN link.tutor_id ELSE link.student_id END`;

export class PostgresHomework implements HomeworkRepository {
  constructor(private readonly pool?: Pool) {}

  list(actor: UserIdentity) {
    return this.run(
      async (client) =>
        (
          await client.query<HomeworkSummary>(`${selection} ORDER BY a.created_at DESC, a.id`, [
            actor.id,
            actor.role,
          ])
        ).rows
    );
  }

  detail(actor: UserIdentity, id: string) {
    return this.transaction((client) => this.find(client, actor, id), true);
  }

  saveAnswer(studentId: string, target: AnswerTarget, edit: AnswerEdit) {
    return this.transaction((client) => saveHomeworkAnswer(client, studentId, target, edit));
  }

  submit(actor: UserIdentity, id: string, input: Submission) {
    return this.transaction(async (client) => {
      await submitHomework(client, actor.id, id, input);
      const assignment = await this.find(client, actor, id);
      if (!assignment) throw new HomeworkError(404, 'homework_missing', 'Homework is unavailable.');
      return assignment;
    });
  }

  review(actor: UserIdentity, target: AnswerTarget, commentId: string, input: ReviewInput) {
    return this.transaction(async (client) => {
      await saveHomeworkReview(client, actor.id, target, commentId, input);
      const detail = await this.find(client, actor, target.id);
      if (!detail) throw new HomeworkError(404, 'homework_missing', 'Homework is unavailable.');
      return detail;
    });
  }

  assign(actor: UserIdentity, input: AssignmentInput) {
    return this.transaction(async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('homework:' || $1, 0))", [
        input.id,
      ]);
      const prior = await this.find(client, actor, input.id);
      return prior ? this.replay(client, prior, input) : this.insert(client, actor, input);
    });
  }

  private transaction<T>(action: (client: PoolClient) => Promise<T>, readOnly = false) {
    return this.run(async (client) => {
      await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      try {
        const result = await action(client);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      }
    });
  }

  image(actor: UserIdentity, id: string, itemId: string) {
    return this.run(async (client) => {
      const {
        rows: [image],
      } = await client.query<{ objectKey: string; mediaType: string }>(
        `SELECT image.object_key AS "objectKey",image.media_type AS "mediaType"
         FROM public.homework_assignments a
         JOIN public.tutor_students link ON link.id=a.tutor_student_id
         JOIN public.homework_items i ON i.assignment_id=a.id
         JOIN public.task_versions v ON v.id=i.task_version_id
         JOIN public.assets image ON image.id=v.image_asset_id
         WHERE a.id=$1 AND i.id=$2
           AND $3::uuid=CASE WHEN $4='STUDENT' THEN link.student_id ELSE link.tutor_id END`,
        [id, itemId, actor.id, actor.role]
      );
      return image;
    });
  }

  private async find(
    client: PoolClient,
    actor: UserIdentity,
    id: string
  ): Promise<HomeworkDetail | undefined> {
    const {
      rows: [assignment],
    } = await client.query<HomeworkSummary>(`${selection} AND a.id=$3`, [actor.id, actor.role, id]);
    if (!assignment) return;
    const { rows: tasks } = await client.query<
      HomeworkDetail['tasks'][number] & { hasImage: boolean }
    >(
      `SELECT hi.id, v.id AS "versionId", v.title, v.prompt, v.passage, v.question_set AS "questionSet", v.image_asset_id IS NOT NULL AS "hasImage",
        ARRAY(SELECT label FROM public.task_choices WHERE task_version_id=v.id ORDER BY position) AS choices
       FROM public.homework_items hi JOIN public.task_versions v ON v.id=hi.task_version_id
       WHERE hi.assignment_id=$1 ORDER BY hi.position`,
      [id]
    );
    const work =
      actor.role === 'STUDENT' || assignment.submittedAt
        ? await homeworkWork(client, actor, id)
        : null;
    const feedback =
      assignment.submittedAt && work
        ? {
            revisionId: work.revisionId,
            inputs: (
              await client.query<HomeworkFeedbackInput>(
                `SELECT homework_item_id AS "itemId", input_id AS "inputId",
                    answer_revision AS "answerRevision", outcome, solutions,
                    coalesce((SELECT json_agg(json_build_object(
                      'id', c.id, 'comment', c.comment, 'createdAt', to_char(c.created_at AT TIME ZONE 'UTC',
                        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ORDER BY c.created_at, c.id)
                      FROM public.homework_feedback_comments c
                      WHERE c.response_revision_id = lr.response_revision_id
                        AND f.outcome IN ('awaiting_review', 'reviewed')), '[]'::json) AS comments
             FROM public.submitted_homework_feedback f
             LEFT JOIN public.latest_responses lr USING (homework_revision_id, homework_item_id, input_id)
             WHERE homework_revision_id = $1
             ORDER BY homework_item_id, input_id`,
                [work.revisionId]
              )
            ).rows,
          }
        : null;
    const canReview =
      actor.role === 'TUTOR' &&
      !!assignment.submittedAt &&
      assignment.status !== 'returned' &&
      (
        await client.query(
          `SELECT 1 FROM public.homework_assignments a JOIN public.tutor_students link
         ON link.id = a.tutor_student_id WHERE a.id = $1 AND link.ended_at IS NULL`,
          [id]
        )
      ).rowCount === 1;
    return {
      ...assignment,
      tasks: tasks.map(({ hasImage, questionSet, ...task }) => ({
        ...task, ...(hasImage ? { hasImage } : {}), ...(questionSet ? { questionSet } : {}),
      })),
      work,
      feedback,
      canReview,
    };
  }

  private async replay(client: PoolClient, prior: HomeworkDetail, input: AssignmentInput) {
    const {
      rows: [row],
    } = await client.query<{ tutor_student_id: string }>(
      'SELECT tutor_student_id FROM public.homework_assignments WHERE id=$1',
      [prior.id]
    );

    if (
      row.tutor_student_id !== input.connectionId ||
      prior.title !== input.title ||
      (prior.dueAt?.toISOString() ?? null) !== input.dueAt ||
      prior.tasks.length !== input.taskVersionIds.length ||
      prior.tasks.some((task, index) => task.versionId !== input.taskVersionIds[index])
    ) {
      throw new HomeworkError(
        409,
        'homework_conflict',
        'This assignment attempt already has different details.'
      );
    }
    return prior;
  }

  private async insert(client: PoolClient, actor: UserIdentity, input: AssignmentInput) {
    const { rowCount } = await client.query(
      `SELECT id FROM public.tutor_students WHERE id=$1 AND tutor_id=$2 AND ended_at IS NULL`,
      [input.connectionId, actor.id]
    );
    if (!rowCount)
      throw new HomeworkError(404, 'homework_missing', 'Choose an active student connection.');
    await client.query('SELECT private.require_link($1)', [input.connectionId]);
    const {
      rows: [deadline],
    } = await client.query<{ valid: boolean }>(
      'SELECT $1::timestamptz IS NULL OR $1::timestamptz > clock_timestamp() AS valid',
      [input.dueAt]
    );
    if (!deadline.valid)
      throw new HomeworkError(400, 'homework_invalid', 'Choose a future deadline.');
    await this.checkVersions(client, actor.id, input.taskVersionIds);
    await client.query(
      'INSERT INTO public.homework_assignments(id,tutor_student_id,title,due_at) VALUES($1,$2,$3,$4)',
      [input.id, input.connectionId, input.title, input.dueAt]
    );
    await client.query(
      `INSERT INTO public.homework_items(assignment_id,task_version_id,position)
       SELECT $1, version_id, position FROM unnest($2::uuid[]) WITH ORDINALITY AS ordered(version_id,position)`,
      [input.id, input.taskVersionIds]
    );
    await client.query(
      'INSERT INTO public.homework_revisions(assignment_id,revision_no) VALUES($1,1)',
      [input.id]
    );
    await client.query(
      `INSERT INTO public.responses(input_id,homework_revision_id,homework_item_id)
       SELECT i.id, r.id, hi.id FROM public.homework_revisions r
       JOIN public.homework_items hi ON hi.assignment_id=r.assignment_id
       JOIN public.task_inputs i ON i.task_version_id=hi.task_version_id
       WHERE r.assignment_id=$1 AND r.revision_no=1`,
      [input.id]
    );
    const assignment = await this.find(client, actor, input.id);
    if (!assignment) throw new Error('Could not load created homework.');
    return assignment;
  }

  private async checkVersions(client: PoolClient, tutorId: string, versions: string[]) {
    await client.query(
      `SELECT t.id FROM public.tasks t JOIN public.task_versions v ON v.task_id=t.id
       WHERE v.id=ANY($1::uuid[]) AND t.owner_id=$2 ORDER BY t.id FOR SHARE OF t`,
      [versions, tutorId]
    );
    const { rowCount } = await client.query(
      `SELECT v.id FROM public.task_versions v JOIN public.tasks t ON t.id=v.task_id
       WHERE v.id=ANY($1::uuid[]) AND t.owner_id=$2 AND t.archived_at IS NULL AND v.type_code=ANY($3::text[])
         AND v.id=(SELECT current.id FROM public.task_versions current WHERE current.task_id=t.id
           AND current.published_at IS NOT NULL ORDER BY current.version_no DESC LIMIT 1)`,
      [versions, tutorId, taskTypes]
    );
    if (rowCount !== versions.length)
      throw new HomeworkError(
        409,
        'homework_tasks_changed',
        'Refresh the task library and select available tasks.'
      );
  }

  private async run<T>(action: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined;
    try {
      client = await this.pool?.connect();
      if (!client) throw new Error('Database unavailable.');
      return await action(client);
    } catch (error) {
      if (error instanceof HomeworkError) throw error;
      const { code, constraint } = (error ?? {}) as { code?: string; constraint?: string };
      if (constraint === 'homework_required_answers')
        throw new HomeworkError(
          422,
          'homework_incomplete',
          'Complete all required answers before submitting.'
        );
      if (['23505', '23503', '23514'].includes(code ?? '')) {
        throw new HomeworkError(
          404,
          'homework_missing',
          'The assignment or student connection is unavailable.'
        );
      }
      throw new HomeworkError(503, 'homework_unavailable', 'Homework is temporarily unavailable.');
    } finally {
      client?.release();
    }
  }
}
