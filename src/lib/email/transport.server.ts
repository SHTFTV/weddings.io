// HTTPS relay accepting a JSON email and an Idempotency-Key.
export async function sendQueuedEmail(message: Record<string, unknown>, key: string, endpoint: string) {
  const url = new URL(endpoint)
  if (url.protocol !== 'https:' || url.username || url.password || !key) throw new Error('Invalid mail configuration')
  const { from, to, subject, html, text, unsubscribe_token } = message
  const id = message.idempotency_key || message.message_id
  if (!from || !to || !subject || !id || (!html && !text)) throw new Error('Incomplete queued message')
  const headers = unsubscribe_token ? {
    'List-Unsubscribe': '<https://weddings.io/email/unsubscribe?token=' + encodeURIComponent(String(unsubscribe_token)) + '>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  } : undefined
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': String(id) },
    body: JSON.stringify({ from, to, subject, html, text, headers }),
  })
  if (!response.ok) {
    throw Object.assign(new Error('Mail relay returned ' + response.status), {
      status: response.status, retryAfterSeconds: Number(response.headers.get('retry-after')) || 60,
    })
  }
}
