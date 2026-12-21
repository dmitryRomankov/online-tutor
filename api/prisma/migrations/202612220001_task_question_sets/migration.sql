ALTER TABLE public.task_versions
  ADD COLUMN question_set boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT task_versions_prompt_check,
  ADD CONSTRAINT task_versions_prompt_check CHECK (question_set OR btrim(prompt) <> ''),
  ADD CONSTRAINT task_versions_question_set_check CHECK (
    NOT question_set OR type_code IN ('single_choice','multiple_selection','written_response','error_correction','word_ordering')
  );

CREATE OR REPLACE FUNCTION private.guard_task_version() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE owner_user uuid; input record; expected_kind text; input_count integer; choices integer; keys integer; text_keys integer; ordered_keys integer;
BEGIN
 IF TG_OP='DELETE' THEN PERFORM private.require_task_draft(OLD.id); RETURN OLD; END IF;
 SELECT owner_id INTO owner_user FROM public.tasks WHERE id=NEW.task_id;
 PERFORM private.require_user(owner_user,'TUTOR');
 IF TG_OP='INSERT' THEN
  IF NEW.published_at IS NOT NULL THEN RAISE EXCEPTION 'Create a draft, configure it, then publish' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.published_at IS NOT NULL OR NEW.id<>OLD.id OR NEW.task_id<>OLD.task_id OR NEW.version_no<>OLD.version_no OR NEW.created_at<>OLD.created_at OR NEW.question_set<>OLD.question_set THEN
   RAISE EXCEPTION 'Task identity or published content is immutable' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.image_asset_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.assets WHERE id=NEW.image_asset_id AND owner_id=owner_user) THEN
  RAISE EXCEPTION 'Task image must belong to tutor' USING ERRCODE='23514'; END IF;
 IF NEW.published_at IS NOT NULL THEN
  SELECT count(*) INTO input_count FROM public.task_inputs WHERE task_version_id=NEW.id;
  IF input_count=0 OR (NEW.question_set AND input_count>50) OR (NOT NEW.question_set AND NEW.type_code IN ('single_choice','written_response','multiple_selection','word_ordering','error_correction') AND input_count<>1) THEN
   RAISE EXCEPTION 'Task input count is invalid for format' USING ERRCODE='23514'; END IF;
  expected_kind=CASE WHEN NEW.type_code IN ('fill_blanks','written_response','error_correction','image_labeling') THEN 'text'
    WHEN NEW.type_code='multiple_selection' THEN 'multi_choice' WHEN NEW.type_code='word_ordering' THEN 'ordered_choices' ELSE 'single_choice' END;
  FOR input IN SELECT * FROM public.task_inputs WHERE task_version_id=NEW.id LOOP
   IF input.kind_code<>expected_kind OR ((NEW.type_code='image_labeling') <> (input.marker_x IS NOT NULL)) THEN RAISE EXCEPTION 'Input kind/marker does not match format' USING ERRCODE='23514'; END IF;
   SELECT count(*) INTO choices FROM public.task_input_choices WHERE input_id=input.id;
   SELECT count(*),count(expected_position) INTO keys,ordered_keys FROM private.task_choice_keys WHERE input_id=input.id;
   SELECT count(*) INTO text_keys FROM private.task_text_keys WHERE input_id=input.id;
   IF expected_kind='text' THEN
    IF choices<>0 OR keys<>0 OR (NEW.type_code='written_response' AND text_keys<>0) OR (NEW.type_code<>'written_response' AND text_keys=0) THEN
     RAISE EXCEPTION 'Text/manual answer-key configuration is invalid' USING ERRCODE='23514'; END IF;
   ELSE
    IF text_keys<>0 OR choices=0 OR keys=0 OR (expected_kind='single_choice' AND keys<>1) OR
       (NEW.type_code IN ('single_choice','multiple_selection','word_ordering') AND choices<2) OR
       (expected_kind<>'ordered_choices' AND ordered_keys<>0) THEN RAISE EXCEPTION 'Choice configuration is invalid' USING ERRCODE='23514'; END IF;
    IF expected_kind='ordered_choices' AND (keys<>choices OR ordered_keys<>keys OR (SELECT max(expected_position) FROM private.task_choice_keys WHERE input_id=input.id)<>keys) THEN
     RAISE EXCEPTION 'Ordered key must contain all choices in contiguous order' USING ERRCODE='23514'; END IF;
    IF NEW.type_code='true_false' AND (choices<>2 OR (SELECT count(DISTINCT lower(c.label)) FROM public.task_input_choices ic JOIN public.task_choices c ON c.id=ic.choice_id WHERE ic.input_id=input.id AND lower(c.label) IN ('true','false'))<>2) THEN
     RAISE EXCEPTION 'True/false requires labelled boolean choices' USING ERRCODE='23514'; END IF;
   END IF;
  END LOOP;
  NEW.published_at=clock_timestamp();
 END IF;
 RETURN NEW;
END $$;
