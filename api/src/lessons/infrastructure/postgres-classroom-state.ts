import type { Pool, PoolClient } from 'pg';
import type { UserIdentity } from '../../auth/application/authentication.js';
import type {
  ClassroomItem,
  ClassroomQueueItem,
  ClassroomSnapshot,
  ClassroomStateRepository,
} from '../application/classroom-state.js';
import type { ImageAsset } from '../application/lesson-images.js';
import { ScheduleError } from '../application/schedule.js';

const participant = `
  FROM public.sessions s
  JOIN public.tutor_students link ON link.id = s.tutor_student_id
  JOIN public.users tutor ON tutor.id = link.tutor_id
  JOIN public.users student ON student.id = link.student_id`;
const membership = `s.id = $1 AND $2::uuid = CASE WHEN $3 = 'TUTOR' THEN tutor.id ELSE student.id END`;
const connected = `link.ended_at IS NULL AND tutor.retired_at IS NULL AND student.retired_at IS NULL`;

const header = `
  SELECT s.id, s.state_code AS state, (${connected}) AS connected,
         s.scheduled_start AS "scheduledStart", s.duration_minutes AS "durationMinutes",
         COALESCE(active.activation_revision, 0) AS "activationRevision",
         COALESCE(v.title, 'Lesson') AS title,
         CASE WHEN $3 = 'TUTOR' THEN concat_ws(' ', student.name, student.lastname)
              ELSE concat_ws(' ', tutor.name, tutor.lastname) END AS "participantName",
         CASE WHEN v.id IS NOT NULL THEN json_build_object(
           'id', v.id, 'number', v.version_no, 'title', v.title,
           'activityCount', CASE WHEN $3 = 'TUTOR' THEN
             (SELECT count(*) FROM public.lesson_items li WHERE li.lesson_version_id = v.id)
           END
         ) END AS version
  ${participant}
  LEFT JOIN public.session_content pin ON pin.session_id = s.id
  LEFT JOIN public.session_active_items active ON active.session_id = s.id
  LEFT JOIN LATERAL (
    SELECT id, version_no, title FROM public.lesson_versions
    WHERE lesson_id = s.planned_lesson_id AND published_at IS NOT NULL
      AND (id = pin.lesson_version_id OR s.state_code = 'scheduled')
    ORDER BY version_no DESC LIMIT 1
  ) v ON true
  WHERE ${membership}`;

const revealedItems = `
  SELECT c.session_item_id AS id, c.position, c.kind_code AS kind, c.is_active AS active,
         c.text_content AS text, c.link_url AS link,
         COALESCE(c.asset_id, task.image_asset_id) IS NOT NULL AS "hasImage",
         CASE WHEN task.id IS NOT NULL THEN json_build_object(
           'title', task.title, 'prompt', task.prompt, 'passage', task.passage,
           'format', task.type_code, 'inputs', COALESCE(inputs.fields, '[]'::json)
         )::jsonb || CASE WHEN task.question_set THEN '{"questionSet":true}'::jsonb ELSE '{}'::jsonb END END AS task,
         CASE WHEN solutions.released THEN solutions.fields END AS "automaticFeedback",
         CASE WHEN $2 AND c.is_active THEN solutions.fields END AS "tutorAnswerKey",
         COALESCE(responses.answers, '[]'::json) AS answers,
         COALESCE(comments.feedback, '[]'::json) AS feedback
  FROM public.classroom_revealed_content c
  LEFT JOIN public.task_versions task ON task.id = c.task_version_id
  LEFT JOIN LATERAL (
    SELECT json_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', field.id, 'label', field.label, 'kind', field.kind_code, 'position', field.position,
      'marker', CASE WHEN field.marker_x IS NOT NULL THEN json_build_object('x',field.marker_x,'y',field.marker_y) END,
      'choices', COALESCE((SELECT json_agg(json_build_object('id', choice.id, 'label', choice.label)
                                          ORDER BY choice.position)
        FROM public.task_input_choices allowed
        JOIN public.task_choices choice ON choice.id = allowed.choice_id
        WHERE allowed.input_id = field.id), '[]'::json)
    )) ORDER BY field.position) AS fields
    FROM public.task_inputs field WHERE field.task_version_id = task.id
  ) inputs ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(bool_or(release.session_item_id IS NOT NULL), false) AS released,
      json_agg(jsonb_strip_nulls(jsonb_build_object('inputId', field.id, 'solutions',
      CASE WHEN field.kind_code = 'text' THEN
        (SELECT json_agg(key.accepted_text ORDER BY key.variant_no)
         FROM private.task_text_keys key WHERE key.input_id = field.id)
      ELSE
        (SELECT json_agg(choice.label ORDER BY key.expected_position NULLS LAST,choice.position)
         FROM private.task_choice_keys key JOIN public.task_choices choice ON choice.id = key.choice_id
         WHERE key.input_id = field.id)
      END,
      'correctChoiceIds', CASE WHEN field.kind_code <> 'text' THEN
        (SELECT json_agg(key.choice_id ORDER BY key.expected_position NULLS LAST, key.choice_id) FROM private.task_choice_keys key WHERE key.input_id = field.id)
      END
    )) ORDER BY field.position) AS fields
    FROM public.task_inputs field
    LEFT JOIN public.feedback_releases release ON release.session_item_id = c.session_item_id
    WHERE field.task_version_id = task.id AND task.type_code <> 'written_response'
      AND (release.session_item_id IS NOT NULL OR ($2 AND c.is_active))
  ) solutions ON true
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object(
      'inputId', input.id, 'label', input.label, 'revision', answer.revision_no,
      'text', answer.text_value, 'correctness', CASE WHEN result.is_answered THEN result.is_correct END,
      'choices', COALESCE((SELECT json_agg(json_build_object('id', choice.id, 'label', choice.label)
                                          ORDER BY value.position)
        FROM public.response_choice_values value
        JOIN public.task_choices choice ON choice.id = value.choice_id
        WHERE value.response_revision_id = answer.response_revision_id), '[]'::json)
    ) ORDER BY input.position) AS answers
    FROM public.latest_responses answer
    JOIN public.task_inputs input ON input.id = answer.input_id
    LEFT JOIN public.released_live_results result
      ON result.session_item_id = c.session_item_id AND result.response_revision_id = answer.response_revision_id
    WHERE answer.session_item_id = c.session_item_id AND answer.response_revision_id IS NOT NULL
  ) responses ON true
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object('id', comment.comment_id, 'comment', comment.comment,
      'inputId', response.input_id, 'revision', revision.revision_no)
      ORDER BY comment.released_at, comment.comment_id) AS feedback
    FROM public.released_live_comments comment
    JOIN public.response_revisions revision ON revision.id = comment.response_revision_id
    JOIN public.responses response ON response.id = revision.response_id
    WHERE comment.session_id = c.session_id AND response.session_item_id = c.session_item_id
  ) comments ON true
  WHERE c.session_id = $1 ORDER BY c.position`;

const tutorQueue = `
  SELECT item.id, item.kind_code AS kind,
         COALESCE(task.title, NULLIF(left(trim(item.text_content), 72), ''), item.link_url,
           CASE item.kind_code WHEN 'image' THEN 'Image' ELSE 'Lesson item' END) AS title,
         COALESCE(reveal.id = active.session_item_id, false) AS active,
         reveal.id IS NOT NULL AS revealed
  FROM public.session_content pin
  JOIN public.lesson_items item ON item.lesson_version_id = pin.lesson_version_id
  LEFT JOIN public.task_versions task ON task.id = item.task_version_id
  LEFT JOIN public.session_items reveal ON reveal.session_id = pin.session_id AND reveal.lesson_item_id = item.id
  LEFT JOIN public.session_active_items active ON active.session_id = pin.session_id
  WHERE pin.session_id = $1 ORDER BY item.position`;

type Header = Omit<ClassroomSnapshot, 'items' | 'scheduledStart'> & {
  connected: boolean;
  scheduledStart: Date;
};

export class PostgresClassroomState implements ClassroomStateRepository {
  constructor(private readonly pool?: Pool) {}

  async snapshot(actor: UserIdentity, id: string) {
    return this.read(async (client) => {
      const {
        rows: [room],
      } = await client.query<Header>(header, [id, actor.id, actor.role]);
      if (!room) return undefined;
      const showItems = room.state === 'ended' || (room.state === 'active' && room.connected);
      const tutorReview = actor.role === 'TUTOR' && room.state === 'active' && room.connected;
      const rows = showItems
        ? (await client.query<ClassroomItem>(revealedItems, [id, tutorReview])).rows
        : [];
      const items = rows.map(({ automaticFeedback, tutorAnswerKey, ...item }) => ({
        ...item,
        ...(automaticFeedback ? { automaticFeedback } : {}),
        ...(tutorAnswerKey ? { tutorAnswerKey } : {}),
      }));
      const state = { ...room, scheduledStart: room.scheduledStart.toISOString(), items };
      if (actor.role !== 'TUTOR' || room.state !== 'active' || !room.connected) return state;
      const { rows: queue } = await client.query<ClassroomQueueItem>(tutorQueue, [id]);
      const {
        rows: [live],
      } = await client.query<{
        studentPresence: 'connected' | 'disconnected';
        taskProgress: ClassroomSnapshot['taskProgress'] | null;
      }>(
        `SELECT CASE WHEN EXISTS (
           SELECT 1 FROM private.classroom_presence
           WHERE session_id = $1 AND expires_at > statement_timestamp()
         ) THEN 'connected' ELSE 'disconnected' END AS "studentPresence",
         (SELECT json_build_object('itemId', active.session_item_id, 'answered', progress.answered_inputs,
           'required', progress.required_inputs, 'percent', progress.answered_percent)
          FROM public.session_active_items active
          JOIN public.live_task_progress progress ON progress.session_item_id = active.session_item_id
          WHERE active.session_id = $1 AND progress.required_inputs > 0) AS "taskProgress"`,
        [id]
      );
      return {
        ...state,
        queue,
        studentPresence: live.studentPresence,
        taskProgress: live.taskProgress ?? undefined,
      };
    });
  }

  async image(actor: UserIdentity, id: string, itemId: string) {
    return this.read(async (client) => {
      const {
        rows: [asset],
      } = await client.query<ImageAsset>(
        `SELECT a.object_key AS "objectKey", a.media_type AS "mediaType"
         ${participant}
         JOIN public.classroom_revealed_content c ON c.session_id = s.id AND c.session_item_id = $4
         LEFT JOIN public.task_versions task ON task.id = c.task_version_id
         JOIN public.assets a ON a.id = COALESCE(c.asset_id, task.image_asset_id)
         WHERE ${membership} AND (s.state_code = 'ended' OR (s.state_code = 'active' AND ${connected}))`,
        [id, actor.id, actor.role, itemId]
      );
      return asset;
    });
  }

  private async read<T>(query: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined;
    try {
      client = await this.pool?.connect();
      if (!client) throw new ScheduleError('schedule_unavailable');
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const result = await query(client);
      await client.query('COMMIT');
      return result;
    } catch {
      await client?.query('ROLLBACK').catch(() => {});
      throw new ScheduleError('schedule_unavailable');
    } finally {
      client?.release();
    }
  }
}
