# Weddings.io mail cutover

Keep this migration off production until the mail service and database are ready.

- Configure server-only EMAIL_SEND_URL and EMAIL_SEND_KEY for an approved HTTPS adapter. It must accept the queue JSON, authenticate the bearer token, deduplicate by Idempotency-Key, honor suppression and unsubscribe data, and return a JSON object containing a nonempty string id after acceptance. A missing receipt is a failed delivery.
- Use distinct EMAIL_WEBHOOK_SECRET and EMAIL_PREVIEW_KEY values. Send version 1 auth events to /api/email/auth/webhook and suppression events to /api/email/suppression. Sign the millisecond timestamp, a dot and the raw body with HMAC-SHA256. Set x-weddings-timestamp and x-weddings-signature (sha256= followed by lowercase hex). Allow five minutes of clock skew.
- Confirm Supabase URL and server credentials. Update the authenticated queue worker to /api/email/queue/process and transactional callers to /api/email/transactional/send. Check database overrides for guest upload alerts and apply the new fallback migration. Keep old and new workers from running together.
- Verify a controlled password reset, duplicate webhook, unsubscribe, bounce and queue receipt before switching production. If any fail, retain the previous worker and preserve queued messages. No delivery service is provisioned by this branch.
