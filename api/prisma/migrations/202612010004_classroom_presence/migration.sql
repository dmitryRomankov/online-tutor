SET ROLE tutor_owner;

CREATE TABLE private.classroom_presence (
  session_id uuid NOT NULL REFERENCES public.sessions(id),
  connection_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (session_id, connection_id)
);
CREATE INDEX classroom_presence_expiry_idx ON private.classroom_presence(expires_at);
GRANT SELECT ON private.classroom_presence TO tutor_app;

CREATE FUNCTION private.renew_classroom_presence(room_id uuid, student_id uuid, socket_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  observed_at timestamptz;
  was_connected boolean;
BEGIN
  PERFORM 1 FROM public.sessions room
  JOIN public.tutor_students link ON link.id = room.tutor_student_id
  JOIN public.users student ON student.id = link.student_id
  JOIN public.users tutor ON tutor.id = link.tutor_id
  WHERE room.id = room_id AND room.state_code = 'active'
    AND link.student_id = renew_classroom_presence.student_id AND link.ended_at IS NULL
    AND student.retired_at IS NULL AND tutor.retired_at IS NULL
  FOR UPDATE OF room;
  IF NOT FOUND THEN RETURN false; END IF;

  observed_at := clock_timestamp();
  SELECT EXISTS (
    SELECT 1 FROM private.classroom_presence
    WHERE session_id = room_id AND expires_at > observed_at
  ) INTO was_connected;

  INSERT INTO private.classroom_presence AS presence (session_id, connection_id, expires_at)
  VALUES (room_id, socket_id, observed_at + interval '12 seconds')
  ON CONFLICT (session_id, connection_id) DO UPDATE SET expires_at = EXCLUDED.expires_at
  WHERE presence.expires_at <= observed_at + interval '9 seconds';

  IF NOT was_connected THEN
    PERFORM pg_notify('classroom_changes', json_build_object('sessionId', room_id, 'kind', 'presence')::text);
  END IF;

  DELETE FROM private.classroom_presence WHERE (session_id, connection_id) IN (
    SELECT session_id, connection_id FROM private.classroom_presence
    WHERE expires_at <= observed_at ORDER BY expires_at LIMIT 32 FOR UPDATE SKIP LOCKED
  );
  RETURN true;
END $$;

CREATE FUNCTION private.leave_classroom_presence(room_id uuid, socket_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE observed_at timestamptz;
BEGIN
  PERFORM 1 FROM public.sessions WHERE id = room_id AND state_code = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  observed_at := clock_timestamp();
  DELETE FROM private.classroom_presence
  WHERE session_id = room_id AND connection_id = socket_id AND expires_at > observed_at;
  IF FOUND AND NOT EXISTS (
    SELECT 1 FROM private.classroom_presence WHERE session_id = room_id AND expires_at > observed_at
  ) THEN
    PERFORM pg_notify('classroom_changes', json_build_object('sessionId', room_id, 'kind', 'presence')::text);
  END IF;
END $$;

CREATE FUNCTION private.clear_classroom_presence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  DELETE FROM private.classroom_presence WHERE session_id = NEW.id;
  RETURN NEW;
END $$;

CREATE TRIGGER classroom_presence_closed AFTER UPDATE OF state_code ON public.sessions
FOR EACH ROW WHEN (OLD.state_code = 'active' AND NEW.state_code <> 'active')
EXECUTE FUNCTION private.clear_classroom_presence();

REVOKE ALL ON FUNCTION private.renew_classroom_presence(uuid, uuid, uuid),
  private.leave_classroom_presence(uuid, uuid), private.clear_classroom_presence() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.renew_classroom_presence(uuid, uuid, uuid),
  private.leave_classroom_presence(uuid, uuid) TO tutor_app;

RESET ROLE;
