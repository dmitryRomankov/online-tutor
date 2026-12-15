import type { PoolClient } from 'pg';
import type { AnswerValue } from '../application/answer-value.js';

export function answerValueSql(kind: string, revision: string) {
  return `CASE WHEN ${kind} = 'text' THEN to_jsonb(${revision}.text_value)
    ELSE (SELECT CASE WHEN ${kind} = 'single_choice' THEN to_jsonb((array_agg(c.choice_id))[1])
      ELSE jsonb_agg(c.choice_id ORDER BY c.position) END
      FROM public.response_choice_values c WHERE c.response_revision_id = ${revision}.id)
    END`;
}

export async function insertAnswerChoices(
  client: PoolClient,
  revisionId: string,
  value: AnswerValue,
  kind: string
) {
  if (kind === 'text' || value === null) return;
  await client.query(
    `INSERT INTO public.response_choice_values(response_revision_id,choice_id,position)
     SELECT $1,id,position::int FROM unnest($2::uuid[]) WITH ORDINALITY AS choices(id,position)`,
    [revisionId, Array.isArray(value) ? value : [value]]
  );
}
