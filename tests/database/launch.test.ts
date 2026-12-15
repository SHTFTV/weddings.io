import { PGlite } from "@electric-sql/pglite"
import { readFileSync, readdirSync } from "node:fs"
import { beforeAll, afterAll, test, expect, vi } from "vitest"
import { Route as signup } from "@/routes/api/public/launch-notify.signup"
import { Route as confirm } from "@/routes/api/public/launch-notify.confirm"

// Real route handlers, SQL functions and React mail template. The Supabase
// transport, unsubscribe-token store and queue are local test doubles.
const db = new PGlite()
const queue: Array<{html:string, to:string, text:string}> = []
let unavailable = false
const client = {
  from(table:string) {
    return {
      select() { return this }, eq() { return this },
      async insert() { return {error:null} },
      async maybeSingle() {
        if (table === "suppressed_emails") return { data:null, error: unavailable ? {message:"offline"} : null }
        if (table === "email_unsubscribe_tokens") return {data:{token:"fixture",used_at:null}}
        throw Error("Unexpected lookup")
      }
    }
  },
  async rpc(name:string, args:any) {
    if (name === "enqueue_email") {
      expect(args.queue_name).toBe("transactional_emails")
      expect(args.payload.to.endsWith("@example.invalid")).toBe(true)
      queue.push(args.payload)
      return {error:null}
    }
    const query = name === "launch_notify_confirm"
      ? db.query("select launch_notify_confirm($1) as result",[args.p_token])
      : db.query("select launch_notify_subscribe($1,$2,$3,$4) as result",[args.p_email,args.p_source,args.p_ip_hash,args.p_user_agent])
    return {data:(await query).rows[0].result}
  }
}
vi.mock("@supabase/supabase-js", () => ({ createClient: () => client }))
beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL","https://example.invalid")
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY","fixture")
  vi.stubGlobal("fetch", () => { throw Error("External requests disabled") })
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create function public.has_role(uuid,text) returns boolean language sql as $$select false$$;`)
  for (const file of readdirSync("supabase/migrations").sort().filter(f=>/^2026071405(2335|3037)|automation_launch/.test(f)))
    await db.exec(readFileSync("supabase/migrations/"+file,"utf8"))
  await db.exec("set role service_role")
})
afterAll(async()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();await db.close()})
async function post(route:any, body:object) {
  const request = new Request("https://weddings.io/api/public/launch-notify/" + (route===signup?"signup":"confirm"),
    {method:"POST",body:JSON.stringify(body)})
  return (await route.options.server.handlers.POST({request})).json()
}
test("signup, rendered confirmation link, confirmation, replay, opt-out and suppression",async()=>{
  const email="test@example.invalid"
  expect((await post(signup,{email})).status).toBe("confirmation_queued")
  expect(queue[0].to).toBe(email)
  const url=queue[0].html.match(/https:\/\/weddings.io\/launch\/confirm\?token=[a-f0-9]+/)?.[0]
  expect(url).toBeTruthy()
  expect(queue[0].text).toContain(url)
  const token=new URL(url!).searchParams.get("token")
  expect((await post(signup,{email})).error).toBe("rate_limited")
  expect((await post(confirm,{token})).already_confirmed).toBe(false)
  expect((await post(confirm,{token})).already_confirmed).toBe(true)
  expect((await post(signup,{email})).status).toBe("already_confirmed")
  await db.query("select launch_notify_unsubscribe_by_email($1)",[email])
  expect((await post(confirm,{token})).error).toBe("invalid_token")
  expect((await post(signup,{email})).status).toBe("suppressed")
  expect(queue).toHaveLength(1)
})
test("suppression outage stops delivery", async()=>{
  unavailable=true
  const before=queue.length
  try { expect((await post(signup,{email:"blocked@example.invalid"})).error).toBe("queue_unavailable") }
  finally { unavailable=false }
  expect(queue).toHaveLength(before)
})
test("expired tokens fail and a replacement invalidates the previous link", async()=>{
  const request="select launch_notify_subscribe('expired@example.invalid')->>'confirmation_token' as token"
  const token=(await db.query(request)).rows[0].token
  await db.exec("update launch_notify_subscribers set confirmation_sent_at=now()-interval '2 days' where email='expired@example.invalid'")
  expect((await post(confirm,{token})).ok).toBe(false)
  const replacement=(await db.query(request)).rows[0].token
  expect((await post(confirm,{token})).ok).toBe(false)
  expect((await post(confirm,{token:replacement})).ok).toBe(true)
})
test("browser roles cannot issue or retrieve confirmation tokens",async()=>{
  for(const role of ["anon","authenticated"]) {
    const r=await db.query("select has_function_privilege($1,'launch_notify_subscribe(text,text,text,text)','execute') as allowed",[role])
    expect(r.rows[0].allowed).toBe(false)
  }
})
