export class WebhookError extends Error {
  constructor(public code: string) { super(code) }
}

export async function verifyWebhookRequest<T>({ req, secret, parser }: {
  req: Request, secret: string, parser: (body: string) => T
}) {
  const timestamp = req.headers.get('x-weddings-timestamp')
  const signature = req.headers.get('x-weddings-signature')
  if (!timestamp) throw new WebhookError('missing_timestamp')
  if (!/^\d{13}$/.test(timestamp)) throw new WebhookError('invalid_timestamp')
  if (Math.abs(Date.now() - Number(timestamp)) > 300000) throw new WebhookError('stale_timestamp')
  if (!secret || !signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) throw new WebhookError('invalid_signature')
  const body = await req.text()
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const bytes = Uint8Array.from(signature.slice(7).match(/../g)!, pair => parseInt(pair, 16))
  if (!await crypto.subtle.verify('HMAC', key, bytes, encoder.encode(timestamp + '.' + body))) {
    throw new WebhookError('invalid_signature')
  }
  try { return { payload: parser(body) } }
  catch { throw new WebhookError('invalid_payload') }
}

export function parseEmailWebhookPayload(body: string) {
  const event = JSON.parse(body)
  if (typeof event?.run_id !== 'string' || !event.run_id.trim() ||
      typeof event.data?.email !== 'string' || !event.data.email ||
      typeof event.data.action_type !== 'string' || !Object.hasOwn(event.data, 'action_type')) {
    throw new Error('Invalid email event')
  }
  return event
}
