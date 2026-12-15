import { createHmac, timingSafeEqual } from "node:crypto"

export class WebhookError extends Error {
  constructor(public code: string) { super(code) }
}

export async function verifyWebhookRequest<T>({ req, secret, parser }: {
  req: Request
  secret: string
  parser: (body: string) => T
}) {
  const stamp = req.headers.get("x-weddings-timestamp")
  const signature = req.headers.get("x-weddings-signature")
  if (!stamp) throw new WebhookError("missing_timestamp")
  if (!/^\d{13}$/.test(stamp)) throw new WebhookError("invalid_timestamp")
  if (Math.abs(Date.now() - Number(stamp)) > 300_000) throw new WebhookError("stale_timestamp")
  if (!secret || !signature || !/^sha256=[a-f0-9]{64}$/.test(signature))
    throw new WebhookError("invalid_signature")
  const reader = req.body?.getReader()
  if (!reader) throw new WebhookError("invalid_payload")
  const parts: Uint8Array[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > 1024 * 1024) {
      await reader.cancel()
      throw new WebhookError("body_too_large")
    }
    parts.push(value)
  }
  const body = Buffer.concat(parts)
  const expected = createHmac("sha256", secret).update(stamp + ".").update(body).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex")))
    throw new WebhookError("invalid_signature")
  try { return { payload: parser(body.toString("utf8")) } }
  catch { throw new WebhookError("invalid_payload") }
}

export function parseEmailWebhookPayload(body: string) {
  const p = JSON.parse(body)
  if (p?.type !== "auth" || typeof p.run_id !== "string" ||
      typeof p.data?.email !== "string" || typeof p.data.action_type !== "string")
    throw new WebhookError("invalid_payload")
  return p
}

export function mailEndpoint(raw?: string) {
  if (!raw) return
  const url = new URL(raw)
  if (url.protocol === "https:" && !url.username && !url.password) return url
}

export async function sendQueuedEmail(payload: Record<string, unknown>, options: {
  apiKey: string
  sendUrl: URL
}) {
  const id = payload.idempotency_key || payload.message_id
  if (!id || typeof id !== "string") throw new Error("Missing delivery identifier")
  const response = await fetch(options.sendUrl, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + options.apiKey, "Content-Type": "application/json", "Idempotency-Key": id },
    body: JSON.stringify(payload)
  })
  if (!response.ok) {
    const delay = Number(response.headers.get("retry-after"))
    throw Object.assign(new Error("Mail transport HTTP " + response.status), {
      status: response.status, retryAfterSeconds: Number.isFinite(delay) && delay > 0 ? delay : 60
    })
  }
  const receipt = await response.json()
  if (!receipt?.id || typeof receipt.id !== "string") throw new Error("Missing delivery receipt")
}
