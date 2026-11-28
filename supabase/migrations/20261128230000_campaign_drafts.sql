CREATE TABLE public.campaign_drafts (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready')),
  brief text NOT NULL CHECK (char_length(brief) BETWEEN 1 AND 3000),
  platform text NOT NULL CHECK (char_length(platform) <= 50),
  audience text NOT NULL DEFAULT '' CHECK (char_length(audience) <= 200),
  voice text NOT NULL DEFAULT '' CHECK (char_length(voice) <= 200),
  day_count smallint NOT NULL CHECK (day_count BETWEEN 3 AND 14),
  plan jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX campaign_drafts_owner_updated ON public.campaign_drafts(user_id, updated_at DESC);
ALTER TABLE public.campaign_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.campaign_drafts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.campaign_drafts TO service_role;
