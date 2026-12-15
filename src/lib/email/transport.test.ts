import { afterEach, expect, it, vi } from "vitest"
import { mailEndpoint, sendQueuedEmail } from "./transport.server"

const options = { apiKey: "test", sendUrl: new URL("https://mail.example.test/send") }
const message = { message_id: "test-message" }
afterEach(() => { vi.unstubAllGlobals() })
it("requires HTTPS and excludes embedded credentials", () => {
  expect(mailEndpoint("http://mail.example.test")).toBeUndefined()
  expect(mailEndpoint("https://user@mail.example.test")).toBeUndefined()
})
it("rejects a delivery without a receipt", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})))
  await expect(sendQueuedEmail(message, options)).rejects.toThrow("Missing delivery receipt")
})
it("preserves rate limits for the queue", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 429, headers: { "Retry-After": "90" } })))
  await expect(sendQueuedEmail(message, options)).rejects.toMatchObject({status:429, retryAfterSeconds:90})
})
it("sends the idempotency key and rejects redirects", async () => {
  const mock = vi.fn(async () => Response.json({ id: "accepted" }))
  vi.stubGlobal("fetch", mock)
  await sendQueuedEmail(message, options)
  expect(mock).toHaveBeenCalledWith(options.sendUrl, expect.objectContaining({
    redirect: "error", headers: expect.objectContaining({ "Idempotency-Key": message.message_id })
  }))
})
