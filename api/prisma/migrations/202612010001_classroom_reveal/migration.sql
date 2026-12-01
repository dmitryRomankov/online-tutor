SET ROLE tutor_owner;

ALTER TABLE public.session_active_items
  ADD COLUMN activation_revision integer NOT NULL DEFAULT 1 CHECK (activation_revision > 0);
GRANT UPDATE (activation_revision) ON public.session_active_items TO tutor_app;

CREATE FUNCTION private.notify_classroom_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE session_id uuid; change_kind text;
BEGIN
  IF TG_TABLE_NAME = 'session_active_items' THEN
    session_id := NEW.session_id;
    change_kind := 'item';
  ELSIF TG_TABLE_NAME = 'response_revisions' THEN
    SELECT item.session_id INTO session_id
    FROM public.responses response
    JOIN public.session_items item ON item.id = response.session_item_id
    WHERE response.id = NEW.response_id;
    change_kind := 'answer';
  ELSE
    session_id := NEW.id;
    change_kind := 'ended';
  END IF;
  IF session_id IS NOT NULL THEN
    PERFORM pg_notify('classroom_changes', json_build_object('sessionId', session_id, 'kind', change_kind)::text);
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION private.notify_classroom_change() FROM PUBLIC;
CREATE TRIGGER classroom_active_item_changed AFTER INSERT OR UPDATE ON public.session_active_items
  FOR EACH ROW EXECUTE FUNCTION private.notify_classroom_change();
CREATE TRIGGER classroom_answer_committed AFTER INSERT ON public.response_revisions
  FOR EACH ROW EXECUTE FUNCTION private.notify_classroom_change();
CREATE TRIGGER classroom_ended AFTER UPDATE OF state_code ON public.sessions
  FOR EACH ROW WHEN (OLD.state_code IS DISTINCT FROM NEW.state_code AND NEW.state_code = 'ended')
  EXECUTE FUNCTION private.notify_classroom_change();

RESET ROLE;
