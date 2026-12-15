-- Trigger to notify admins when a new alert row is inserted.
-- Posts to a public webhook route which fans out to Slack and email.
CREATE OR REPLACE FUNCTION public.guest_upload_alerts_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cfg_url text;
BEGIN
  SELECT notify_webhook_url INTO cfg_url
  FROM public.guest_upload_alert_config WHERE id = 1;

  -- Fixed same-origin dispatch route (bypasses site auth via /api/public/*).
  IF cfg_url IS NULL OR cfg_url = '' THEN
    cfg_url := 'https://weddings.io/api/public/hooks/guest-upload-alert';
  END IF;

  BEGIN
    PERFORM net.http_post(
      url := cfg_url,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-alert-source', 'guest_upload_alerts_trigger'
      ),
      body := jsonb_build_object(
        'id', NEW.id,
        'alert_type', NEW.alert_type,
        'uploader_ip_hash', NEW.uploader_ip_hash,
        'event_id', NEW.event_id,
        'event_count', NEW.event_count,
        'window_start', NEW.window_start,
        'window_end', NEW.window_end,
        'details', NEW.details,
        'created_at', NEW.created_at
      )
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'guest_upload_alerts_notify: http_post failed: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guest_upload_alerts_notify() FROM PUBLIC;
