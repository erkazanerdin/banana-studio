CREATE TABLE IF NOT EXISTS public.campaign_review_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id text NOT NULL UNIQUE REFERENCES public.campaign_drafts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  share_token text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  snapshot jsonb NOT NULL,
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'changes_requested')),
  reviewer_name text NOT NULL DEFAULT '',
  review_comment text NOT NULL DEFAULT '',
  review_day smallint CHECK (review_day IS NULL OR review_day BETWEEN 1 AND 14),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.campaign_review_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.campaign_review_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.campaign_review_links TO service_role;
CREATE INDEX IF NOT EXISTS campaign_review_links_owner ON public.campaign_review_links(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS campaign_review_links_token_expiry ON public.campaign_review_links(token_hash, expires_at);

CREATE TABLE IF NOT EXISTS public.campaign_review_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.campaign_review_links(id) ON DELETE CASCADE,
  reviewer_name text NOT NULL CHECK (char_length(reviewer_name) BETWEEN 1 AND 100),
  comment text NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 2000),
  day smallint CHECK (day IS NULL OR day BETWEEN 1 AND 14),
  decision text NOT NULL CHECK (decision IN ('approved', 'changes_requested')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.campaign_review_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.campaign_review_comments FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.campaign_review_comments TO service_role;
CREATE INDEX IF NOT EXISTS campaign_review_comments_link_created ON public.campaign_review_comments(link_id, created_at DESC);
