CREATE TABLE private.hermes_provider_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  base_url text NOT NULL DEFAULT 'https://hermes.novaglutensiz.com/v1',
  model text NOT NULL DEFAULT 'gpt-5.6-luna',
  ciphertext text,
  nonce text,
  auth_tag text,
  key_version smallint CHECK (key_version IS NULL OR key_version = 1),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((ciphertext IS NULL AND nonce IS NULL AND auth_tag IS NULL AND key_version IS NULL)
      OR (ciphertext IS NOT NULL AND nonce IS NOT NULL AND auth_tag IS NOT NULL AND key_version = 1))
);

REVOKE ALL ON TABLE private.hermes_provider_settings FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE private.hermes_provider_settings ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.get_hermes_provider_settings()
RETURNS TABLE(base_url text, model text, ciphertext text, nonce text, auth_tag text, key_version smallint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  RETURN QUERY SELECT s.base_url, s.model, s.ciphertext, s.nonce, s.auth_tag, s.key_version
    FROM private.hermes_provider_settings AS s WHERE s.singleton;
END;
$$;

CREATE FUNCTION public.save_hermes_provider_settings(
  p_base_url text, p_model text, p_ciphertext text, p_nonce text, p_auth_tag text,
  p_keep_key boolean, p_updated_by uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, private
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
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

ALTER TABLE private.user_provider_preferences DROP CONSTRAINT user_provider_preferences_provider_check;
ALTER TABLE private.user_provider_preferences ADD CONSTRAINT user_provider_preferences_provider_check
  CHECK (provider IN ('auto','openai','openrouter','anthropic','gemini','fal','evolink','hermes'));

CREATE OR REPLACE FUNCTION public.save_user_provider_preferences(p_user_id uuid, p_preferences jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$ DECLARE item record; preference_count integer; BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'service role required'; END IF;
  IF jsonb_typeof(p_preferences) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'invalid preferences'; END IF;
  SELECT count(*) INTO preference_count FROM jsonb_object_keys(p_preferences);
  IF preference_count > 16 THEN RAISE EXCEPTION 'invalid preferences'; END IF;
  FOR item IN SELECT key, value #>> '{}' AS provider FROM jsonb_each(p_preferences) LOOP
    IF item.key NOT IN ('gpt-image-2.5-sunburst','gemini-3-pro-image-preview','gemini-nano-banana-2.1','anthropic/claude-opus-5.5','gpt-6.1-sol','gemini-3.8-flash','seedance-2.0','seedance-2.5','minimax-h3')
      OR item.provider NOT IN ('auto','openai','openrouter','anthropic','gemini','fal','evolink','hermes') THEN RAISE EXCEPTION 'invalid provider route'; END IF;
    IF item.provider <> 'auto' AND NOT (
      (item.key='gpt-image-2.5-sunburst' AND item.provider IN ('openai','openrouter','fal','hermes'))
      OR (item.key IN ('gemini-3-pro-image-preview','gemini-nano-banana-2.1') AND item.provider IN ('fal','gemini','openrouter','hermes'))
      OR (item.key='anthropic/claude-opus-5.5' AND item.provider IN ('anthropic','openrouter'))
      OR (item.key='gpt-6.1-sol' AND item.provider IN ('openai','openrouter'))
      OR (item.key='gemini-3.8-flash' AND item.provider IN ('gemini','openrouter'))
      OR (item.key IN ('seedance-2.0','seedance-2.5') AND item.provider IN ('evolink','fal','openrouter'))
      OR (item.key='minimax-h3' AND item.provider='fal')
    ) THEN RAISE EXCEPTION 'provider does not serve model'; END IF;
    INSERT INTO private.user_provider_preferences(user_id,model,provider,updated_at)
    VALUES (p_user_id,item.key,item.provider,now())
    ON CONFLICT (user_id,model) DO UPDATE SET provider=EXCLUDED.provider,updated_at=now();
  END LOOP;
END; $$;
REVOKE ALL ON FUNCTION public.save_user_provider_preferences(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_user_provider_preferences(uuid, jsonb) TO service_role;
