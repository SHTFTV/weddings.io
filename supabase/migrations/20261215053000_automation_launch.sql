-- Both browser-facing handlers call through the server. Only that role can
-- obtain a confirmation token. Never reset an opt-out during signup.
CREATE OR REPLACE FUNCTION public.launch_notify_subscribe(
  p_email text, p_source text DEFAULT 'ppp-launch',
  p_ip_hash text DEFAULT NULL, p_user_agent text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  addr text := lower(trim(p_email));
  src text := coalesce(nullif(trim(p_source), ''), 'ppp-launch');
  subscriber public.launch_notify_subscribers%ROWTYPE;
  secret text;
BEGIN
  IF addr IS NULL OR length(addr) NOT BETWEEN 5 AND 254 OR
     addr !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_email');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(addr,0));
  IF p_ip_hash IS NOT NULL AND (SELECT count(*) FROM public.launch_notify_subscribers
      WHERE ip_hash=p_ip_hash AND created_at >= now()-interval '10 minutes') >= 10 THEN
    RETURN jsonb_build_object('ok',false,'error','rate_limited');
  END IF;
  SELECT * INTO subscriber FROM public.launch_notify_subscribers
    WHERE lower(email)=addr AND source=src FOR UPDATE;
  IF subscriber.unsubscribed_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok',true,'status','suppressed');
  ELSIF subscriber.confirmed THEN
    RETURN jsonb_build_object('ok',true,'status','already_confirmed');
  END IF;
  -- Two independent UUIDs avoid relying on the pgcrypto installation schema.
  secret := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  IF subscriber.id IS NULL THEN
    INSERT INTO public.launch_notify_subscribers
      (email, source, ip_hash, user_agent, confirmed, confirmation_token, confirmation_sent_at)
      VALUES (addr,src,p_ip_hash,left(coalesce(p_user_agent,''),500),false,secret,now());
  ELSE
    IF subscriber.confirmation_sent_at > now()-interval '1 minute' THEN
      RETURN jsonb_build_object('ok',false,'error','rate_limited');
    END IF;
    UPDATE public.launch_notify_subscribers SET confirmation_token=secret,
      confirmation_sent_at=now() WHERE id=subscriber.id;
  END IF;
  RETURN jsonb_build_object('ok',true,'status','pending','confirmation_token',secret,'email',addr);
END;
$$;

CREATE OR REPLACE FUNCTION public.launch_notify_confirm(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  subscriber public.launch_notify_subscribers%ROWTYPE;
BEGIN
  SELECT * INTO subscriber FROM public.launch_notify_subscribers
    WHERE confirmation_token=p_token AND length(p_token)>=20 AND unsubscribed_at IS NULL
      AND confirmation_sent_at > now()-interval '24 hours' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok',false,'error','invalid_token');
  END IF;
  IF NOT subscriber.confirmed THEN
    UPDATE public.launch_notify_subscribers SET confirmed=true,confirmed_at=now()
      WHERE id=subscriber.id;
  END IF;
  RETURN jsonb_build_object('ok',true,'already_confirmed',subscriber.confirmed,'email',subscriber.email);
END;
$$;
REVOKE ALL ON FUNCTION public.launch_notify_subscribe(text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.launch_notify_confirm(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.launch_notify_subscribe(text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.launch_notify_confirm(text) TO service_role;
