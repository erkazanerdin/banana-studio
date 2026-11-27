CREATE TABLE private.user_provider_keys (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('openai', 'openrouter', 'anthropic', 'gemini', 'fal', 'evolink', 'youtube')),
  ciphertext text NOT NULL,
  nonce text NOT NULL,
  auth_tag text NOT NULL,
  key_version smallint NOT NULL DEFAULT 1 CHECK (key_version = 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider)
);

REVOKE ALL ON private.user_provider_keys FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.get_user_provider_key(p_user_id uuid, p_provider text)
RETURNS TABLE(provider text, ciphertext text, nonce text, auth_tag text, key_version smallint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  RETURN QUERY
    SELECT k.provider, k.ciphertext, k.nonce, k.auth_tag, k.key_version
    FROM private.user_provider_keys AS k
    WHERE k.user_id = p_user_id AND k.provider = p_provider;
END;
$$;

CREATE FUNCTION public.list_user_provider_keys(p_user_id uuid)
RETURNS TABLE(provider text, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  RETURN QUERY
    SELECT k.provider, k.updated_at
    FROM private.user_provider_keys AS k
    WHERE k.user_id = p_user_id
    ORDER BY k.provider;
END;
$$;

CREATE FUNCTION public.save_user_provider_key(
  p_user_id uuid,
  p_provider text,
  p_ciphertext text,
  p_nonce text,
  p_auth_tag text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  INSERT INTO private.user_provider_keys(user_id, provider, ciphertext, nonce, auth_tag, key_version, updated_at)
  VALUES (p_user_id, p_provider, p_ciphertext, p_nonce, p_auth_tag, 1, now())
  ON CONFLICT (user_id, provider) DO UPDATE
    SET ciphertext = EXCLUDED.ciphertext,
        nonce = EXCLUDED.nonce,
        auth_tag = EXCLUDED.auth_tag,
        key_version = 1,
        updated_at = now();
END;
$$;

CREATE FUNCTION public.delete_user_provider_key(p_user_id uuid, p_provider text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  DELETE FROM private.user_provider_keys AS k
  WHERE k.user_id = p_user_id AND k.provider = p_provider;
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_provider_key(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_user_provider_keys(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_user_provider_key(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_user_provider_key(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_provider_key(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_user_provider_keys(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_user_provider_key(uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_user_provider_key(uuid, text) TO service_role;
