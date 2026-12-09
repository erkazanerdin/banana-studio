CREATE OR REPLACE FUNCTION public.save_user_provider_preferences(p_user_id uuid, p_preferences jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE
  item record;
  preference_count integer;
  v_role text;
BEGIN
  v_role := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  IF v_role IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  IF jsonb_typeof(p_preferences) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid preferences';
  END IF;
  SELECT count(*) INTO preference_count FROM jsonb_object_keys(p_preferences);
  IF preference_count > 16 THEN
    RAISE EXCEPTION 'invalid preferences';
  END IF;

  FOR item IN SELECT key, value #>> '{}' AS provider FROM jsonb_each(p_preferences) LOOP
    IF item.key NOT IN (
      'gpt-image-2.5-sunburst','gemini-3-pro-image-preview','gemini-nano-banana-2.1',
      'anthropic/claude-opus-5.5','gpt-6.1-sol','gemini-3.8-flash',
      'seedance-2.0','seedance-2.5','minimax-h3'
    ) OR item.provider NOT IN ('auto','openai','openrouter','anthropic','gemini','fal','evolink','hermes') THEN
      RAISE EXCEPTION 'invalid provider route';
    END IF;
    IF item.provider <> 'auto' AND NOT (
      (item.key='gpt-image-2.5-sunburst' AND item.provider IN ('openai','openrouter','fal','hermes'))
      OR (item.key IN ('gemini-3-pro-image-preview','gemini-nano-banana-2.1') AND item.provider IN ('fal','gemini','openrouter','hermes'))
      OR (item.key='anthropic/claude-opus-5.5' AND item.provider IN ('anthropic','openrouter'))
      OR (item.key='gpt-6.1-sol' AND item.provider IN ('openai','openrouter'))
      OR (item.key='gemini-3.8-flash' AND item.provider IN ('gemini','openrouter'))
      OR (item.key IN ('seedance-2.0','seedance-2.5') AND item.provider IN ('evolink','fal','openrouter'))
      OR (item.key='minimax-h3' AND item.provider='fal')
    ) THEN
      RAISE EXCEPTION 'provider does not serve model';
    END IF;
    INSERT INTO private.user_provider_preferences(user_id,model,provider,updated_at)
    VALUES (p_user_id,item.key,item.provider,now())
    ON CONFLICT (user_id,model) DO UPDATE SET provider=EXCLUDED.provider,updated_at=now();
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.save_user_provider_preferences(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_user_provider_preferences(uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
