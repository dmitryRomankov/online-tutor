SET ROLE tutor_owner;

ALTER TABLE public.response_revisions
  ADD COLUMN activation_revision integer CHECK (activation_revision > 0);

COMMENT ON COLUMN public.response_revisions.activation_revision IS
  'Activation at the time of a live autosave. Null for homework and historical revisions.';
RESET ROLE;
