CREATE FUNCTION public.delete_meta_instagram_data(p_instagram_user_id text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, private
AS $$
DECLARE deleted_accounts integer;
BEGIN
  IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'service role required';
  END IF;
  IF p_instagram_user_id IS NULL OR p_instagram_user_id !~ '^[0-9]{1,32}$' THEN
    RAISE EXCEPTION 'invalid Instagram user id';
  END IF;
  DELETE FROM private.meta_instagram_accounts WHERE instagram_user_id = p_instagram_user_id;
  GET DIAGNOSTICS deleted_accounts = ROW_COUNT;
  RETURN deleted_accounts;
END; $$;
REVOKE ALL ON FUNCTION public.delete_meta_instagram_data(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_meta_instagram_data(text) TO service_role;
