ALTER TABLE public.authorized_emails
  ADD COLUMN hermes_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.authorized_emails.hermes_enabled IS
  'Admin-controlled permission for this authorized email to use the Hermes image provider.';

CREATE OR REPLACE FUNCTION public.user_has_hermes_access(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    JOIN public.authorized_emails AS a
      ON lower(btrim(a.email)) = lower(btrim(p.email))
    WHERE p.id = p_user_id
      AND a.is_active
      AND a.hermes_enabled
  );
$$;

REVOKE ALL ON FUNCTION public.user_has_hermes_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_has_hermes_access(uuid) TO service_role;
