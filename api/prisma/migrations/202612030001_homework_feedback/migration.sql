SET ROLE tutor_owner;

CREATE VIEW public.submitted_homework_feedback AS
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
       CASE tv.type_code
         WHEN 'single_choice' THEN ARRAY(
           SELECT c.label FROM private.task_choice_keys k
           JOIN public.task_choices c ON c.id = k.choice_id
           WHERE k.input_id = i.id ORDER BY c.position
         )
         WHEN 'fill_blanks' THEN ARRAY(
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
WHERE hr.submitted_at IS NOT NULL
  AND tv.type_code IN ('single_choice', 'fill_blanks', 'written_response');

REVOKE ALL ON public.submitted_homework_feedback FROM PUBLIC;
GRANT SELECT ON public.submitted_homework_feedback TO tutor_app;

RESET ROLE;
