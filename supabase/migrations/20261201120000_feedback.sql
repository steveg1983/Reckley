-- Feedback: what a person told the owner about the app.
--
-- The owner's ruling (1 Dec 2026): a way for a visitor or a user to send
-- feedback, kept in a table and read from a desk on the owner's own machine
-- (`npm run feedback:desk`), not sent by email. A table needs no mail service,
-- and a message cannot be lost because one failed to send.
--
-- One row per message:
--
--   * `user_id` is the account that sent it WHEN THERE WAS ONE. The form is
--     open to somebody who is not signed in (the public demo and the public
--     pages offer it), so it is nullable. A message sent from an account is
--     DELETED WITH THE ACCOUNT: the privacy policy says that deleting an
--     account removes every row the person owns, and a message they wrote is
--     one.
--   * `contact` is an address the person chose to leave so they could be
--     answered. It is optional and nothing is sent to it by the app.
--   * `page` is the app path they said they were on. Text for the owner to
--     read; nothing follows it.
--   * No IP address is kept.
--
-- Nobody but the server reads or writes it. RLS is on with no policy, and the
-- browser roles hold no grant: the app writes through POST /api/feedback/submit
-- and never reads a message back, so one visitor's words can never be shown to
-- another. The bounds below repeat the ones the endpoint checks
-- (api/_lib/feedback.ts), for a row that arrives some other way.

DO $$
BEGIN
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'wrong_base_missing_users: public.users does not exist.'
      USING ERRCODE = 'P0001',
            HINT = 'Apply the migrations in order with `npm run db:migrate`.';
  END IF;
  IF to_regclass('public.feedback') IS NOT NULL THEN
    RAISE EXCEPTION 'feedback_table_already_exists: this migration has already been applied and must not run twice.'
      USING ERRCODE = 'P0001',
            HINT = 'If something needs changing, write a new migration for it.';
  END IF;
END
$$;

CREATE TABLE public.feedback (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  user_id      uuid REFERENCES public.users(id) ON DELETE CASCADE,
  message      text NOT NULL,
  page         text,
  contact      text,
  app_version  text,
  user_agent   text,
  -- The desk's own bookkeeping: new until the owner has read it, done once
  -- there is nothing left to do about it.
  status       text NOT NULL DEFAULT 'new',
  status_at    timestamptz,

  CONSTRAINT feedback_message_bounds CHECK (char_length(message) BETWEEN 3 AND 4000),
  CONSTRAINT feedback_page_bounds CHECK (page IS NULL OR (page LIKE '/%' AND char_length(page) <= 300)),
  CONSTRAINT feedback_contact_bounds CHECK (contact IS NULL OR char_length(contact) <= 320),
  CONSTRAINT feedback_app_version_bounds CHECK (app_version IS NULL OR char_length(app_version) <= 80),
  CONSTRAINT feedback_user_agent_bounds CHECK (user_agent IS NULL OR char_length(user_agent) <= 300),
  CONSTRAINT feedback_status_known CHECK (status IN ('new', 'read', 'done'))
);

CREATE INDEX feedback_newest_idx ON public.feedback (created_at DESC);

COMMENT ON TABLE public.feedback IS
  'Messages sent to the owner through the feedback form, signed in or not. Written by POST /api/feedback/submit, read by the feedback desk on the owner''s machine. Server-only: RLS on, no policy, no grant to the browser roles. No IP address is kept.';

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.feedback FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.feedback TO service_role;
