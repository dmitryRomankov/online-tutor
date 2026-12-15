SET ROLE tutor_owner;

CREATE OR REPLACE VIEW public.submitted_homework_feedback AS
SELECT hr.id AS homework_revision_id, hi.id AS homework_item_id, i.id AS input_id,
       lr.revision_no AS answer_revision,
       CASE WHEN tv.type_code = 'written_response' THEN
              CASE WHEN EXISTS (
                SELECT 1 FROM public.homework_feedback_comments f
                WHERE f.response_revision_id = lr.response_revision_id
              ) THEN 'reviewed' ELSE 'awaiting_review' END
            WHEN NOT coalesce(e.is_answered, false) THEN 'unanswered'
            WHEN e.is_correct THEN 'correct'
            ELSE 'incorrect' END AS outcome,
       CASE WHEN i.kind_code <> 'text' THEN ARRAY(
           SELECT c.label FROM private.task_choice_keys k
           JOIN public.task_choices c ON c.id = k.choice_id
           WHERE k.input_id = i.id ORDER BY k.expected_position NULLS LAST,c.position
         )
         WHEN tv.type_code <> 'written_response' THEN ARRAY(
           SELECT k.accepted_text FROM private.task_text_keys k
           WHERE k.input_id = i.id ORDER BY k.variant_no
         )
         ELSE ARRAY[]::text[]
       END AS solutions
FROM public.homework_revisions hr
JOIN public.homework_items hi ON hi.assignment_id = hr.assignment_id
JOIN public.task_versions tv ON tv.id = hi.task_version_id
JOIN public.task_inputs i ON i.task_version_id = tv.id
LEFT JOIN public.latest_responses lr ON lr.homework_revision_id = hr.id
  AND lr.homework_item_id = hi.id AND lr.input_id = i.id
LEFT JOIN private.response_evaluations e ON e.response_revision_id = lr.response_revision_id
WHERE hr.submitted_at IS NOT NULL;

REVOKE ALL ON public.submitted_homework_feedback FROM PUBLIC;
GRANT SELECT ON public.submitted_homework_feedback TO tutor_app;

CREATE OR REPLACE VIEW private.response_evaluations AS
SELECT lr.response_id,lr.response_revision_id,lr.is_answered,
 CASE WHEN tv.type_code='written_response' THEN NULL
      WHEN NOT lr.is_answered THEN false
      WHEN i.kind_code='text' THEN EXISTS(SELECT 1 FROM private.task_text_keys k WHERE k.input_id=i.id AND lower(private.trim_answer(k.accepted_text))=lower(private.trim_answer(lr.text_value)))
      WHEN tv.type_code='word_ordering' THEN
        (SELECT array_agg(c.label ORDER BY cv.position)
         FROM public.response_choice_values cv JOIN public.task_choices c ON c.id=cv.choice_id
         WHERE cv.response_revision_id=lr.response_revision_id)
        = (SELECT array_agg(c.label ORDER BY k.expected_position)
           FROM private.task_choice_keys k JOIN public.task_choices c ON c.id=k.choice_id
           WHERE k.input_id=i.id)
      ELSE (SELECT count(*) FROM public.response_choice_values cv WHERE cv.response_revision_id=lr.response_revision_id)=(SELECT count(*) FROM private.task_choice_keys k WHERE k.input_id=i.id)
           AND NOT EXISTS(SELECT 1 FROM public.response_choice_values cv LEFT JOIN private.task_choice_keys k ON k.input_id=i.id AND k.choice_id=cv.choice_id
             WHERE cv.response_revision_id=lr.response_revision_id AND (k.choice_id IS NULL OR (i.kind_code='ordered_choices' AND k.expected_position<>cv.position)))
 END AS is_correct
FROM public.latest_responses lr JOIN public.task_inputs i ON i.id=lr.input_id JOIN public.task_versions tv ON tv.id=i.task_version_id;

RESET ROLE;
