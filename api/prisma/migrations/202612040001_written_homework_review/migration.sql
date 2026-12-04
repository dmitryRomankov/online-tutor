SET ROLE tutor_owner;

CREATE FUNCTION private.require_written_homework_feedback() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.response_revisions rr
    JOIN public.responses r ON r.id = rr.response_id
    JOIN public.task_inputs i ON i.id = r.input_id
    JOIN public.task_versions v ON v.id = i.task_version_id
    WHERE rr.id = NEW.response_revision_id AND v.type_code = 'written_response'
      AND nullif(private.trim_answer(rr.text_value), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Feedback requires a written answer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER homework_feedback_written BEFORE INSERT ON public.homework_feedback_comments
FOR EACH ROW EXECUTE FUNCTION private.require_written_homework_feedback();

RESET ROLE;
