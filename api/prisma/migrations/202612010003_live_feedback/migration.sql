SET ROLE tutor_owner;

CREATE OR REPLACE FUNCTION private.notify_classroom_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE session_id uuid; change_kind text;
BEGIN
  IF TG_TABLE_NAME = 'session_active_items' THEN
    session_id := NEW.session_id;
    change_kind := 'item';
  ELSIF TG_TABLE_NAME = 'response_revisions' THEN
    SELECT item.session_id,
           CASE WHEN release.session_item_id IS NOT NULL THEN 'feedback' ELSE 'answer' END
    INTO session_id, change_kind
    FROM public.responses response
    JOIN public.session_items item ON item.id = response.session_item_id
    LEFT JOIN public.feedback_releases release ON release.session_item_id = item.id
    WHERE response.id = NEW.response_id;
  ELSIF TG_TABLE_NAME = 'feedback_releases' THEN
    SELECT item.session_id INTO session_id FROM public.session_items item
    WHERE item.id = NEW.session_item_id;
    change_kind := 'feedback';
  ELSIF TG_TABLE_NAME = 'live_feedback_comments' THEN
    SELECT item.session_id INTO session_id
    FROM public.response_revisions revision
    JOIN public.responses response ON response.id = revision.response_id
    JOIN public.session_items item ON item.id = response.session_item_id
    WHERE revision.id = NEW.response_revision_id;
    change_kind := 'feedback';
  ELSE
    session_id := NEW.id;
    change_kind := 'ended';
  END IF;
  IF session_id IS NOT NULL THEN
    PERFORM pg_notify('classroom_changes', json_build_object('sessionId', session_id, 'kind', change_kind)::text);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER classroom_feedback_released AFTER INSERT ON public.feedback_releases
  FOR EACH ROW EXECUTE FUNCTION private.notify_classroom_change();
CREATE TRIGGER classroom_comment_published AFTER INSERT OR UPDATE OF released_at
  ON public.live_feedback_comments FOR EACH ROW WHEN (NEW.released_at IS NOT NULL)
  EXECUTE FUNCTION private.notify_classroom_change();

RESET ROLE;
