import { afterEach, expect, it, vi } from "vitest"
import { Route } from "@/routes/api/public/launch-notify.signup"

const { rpc, enqueueTemplateEmail } = vi.hoisted(() => ({ rpc: vi.fn(), enqueueTemplateEmail: vi.fn() }))
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }))
vi.mock("@/lib/email/enqueueTemplate.server", () => ({ enqueueTemplateEmail }))
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks() })
const email = "example@example.com"
async function submit(data: object) {
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.invalid")
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture")
  rpc.mockResolvedValue({ data })
  const request = new Request("https://weddings.io/api/public/launch-notify/signup", {
    method: "POST", body: JSON.stringify({ email })
  })
  const route = Route.options as unknown as { server: { handlers: { POST: (ctx: { request: Request }) => Promise<Response> } } }
  return route.server.handlers.POST({ request })
}
it("does not claim success without a confirmation token", async () => {
  expect((await submit({ok:true, email})).status).toBe(503)
  expect(enqueueTemplateEmail).not.toHaveBeenCalled()
})
it("returns a retryable error if enqueue fails", async () => {
  enqueueTemplateEmail.mockResolvedValue({success:false, reason:"enqueue_failed"})
  expect((await submit({ok:true, email, confirmation_token:"fixture"})).status).toBe(503)
})
it("reports only queued when the message is accepted", async () => {
  enqueueTemplateEmail.mockResolvedValue({success:true, queued:true, message_id:"fixture"})
  const res = await submit({ok:true, email, confirmation_token:"fixture"})
  expect(await res.json()).toEqual({ok:true, status:"confirmation_queued"})
})
it("does not requeue confirmed users", async () => {
  const res = await submit({ok:true, status:"already_confirmed"})
  expect(await res.json()).toEqual({ok:true, status:"already_confirmed"})
  expect(enqueueTemplateEmail).not.toHaveBeenCalled()
})
