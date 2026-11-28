-- Supabase sb_secret_ API keys expose the role in the consolidated claims
-- setting. Accept both that format and legacy service_role JWT claims.
CREATE OR REPLACE FUNCTION public.get_hermes_provider_settings()
RETURNS TABLE(base_url text, model text, ciphertext text, nonce text, auth_tag text, key_version smallint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    current_setting('request.jwt.claim.role', true),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_role IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  RETURN QUERY SELECT s.base_url, s.model, s.ciphertext, s.nonce, s.auth_tag, s.key_version
    FROM private.hermes_provider_settings AS s WHERE s.singleton;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_hermes_provider_settings(
  p_base_url text, p_model text, p_ciphertext text, p_nonce text, p_auth_tag text,
  p_keep_key boolean, p_updated_by uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := COALESCE(
    current_setting('request.jwt.claim.role', true),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_role IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  INSERT INTO private.hermes_provider_settings AS current_settings(singleton,base_url,model,ciphertext,nonce,auth_tag,key_version,updated_by,updated_at)
  VALUES (true,p_base_url,p_model,p_ciphertext,p_nonce,p_auth_tag,CASE WHEN p_ciphertext IS NULL THEN NULL ELSE 1 END,p_updated_by,now())
  ON CONFLICT (singleton) DO UPDATE SET base_url=EXCLUDED.base_url, model=EXCLUDED.model,
    ciphertext=CASE WHEN p_keep_key THEN current_settings.ciphertext ELSE EXCLUDED.ciphertext END,
    nonce=CASE WHEN p_keep_key THEN current_settings.nonce ELSE EXCLUDED.nonce END,
    auth_tag=CASE WHEN p_keep_key THEN current_settings.auth_tag ELSE EXCLUDED.auth_tag END,
    key_version=CASE WHEN p_keep_key THEN current_settings.key_version ELSE EXCLUDED.key_version END,
    updated_by=EXCLUDED.updated_by,updated_at=now();
END;
$$;

REVOKE ALL ON FUNCTION public.get_hermes_provider_settings() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_hermes_provider_settings(text,text,text,text,text,boolean,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_hermes_provider_settings() TO service_role;
GRANT EXECUTE ON FUNCTION public.save_hermes_provider_settings(text,text,text,text,text,boolean,uuid) TO service_role;
