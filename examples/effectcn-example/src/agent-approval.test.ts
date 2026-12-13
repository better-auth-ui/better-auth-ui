import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, test } from "vitest"

const component = fileURLToPath(
  new URL("components/auth/agent-auth/agent-approval.ts", import.meta.url)
)
const fixture = `
import { Effect } from 'effect'
import { BrowserHost } from 'effect/ui/html'
import * as MessageLog from 'effect/ui/MessageLog'
const log = MessageLog.makeMemory()
window.readApprovalHistory = () => JSON.stringify(log.entries())
import { AuthSettings } from '@better-auth-ui/effect-ui'
import { createAgentAuthClientAdapter } from '@better-auth-ui/core/plugins/agent-auth'
import { makeAgentApproval } from ${JSON.stringify(component)}
const calls = window.calls = []
const mode = new URLSearchParams(location.search).get('mode')
const client = {
  getSession: async () => ({data: mode === 'guest' ? null : {session:{userId:'u'},user:{id:'u',name:'Example user'}},error:null}),
  agent: {
    list:async()=>({agents:[]}),
    get:async()=>({agent_id:'agent',host_id:'example',name:'Example agent',agent_capability_grants:['read','write'].map(capability=>({capability,status:'pending',reason:'Example reason',constraints:{limit:1}}))}),
    approveCapability:async({fetchOptions,...body})=>{ calls.push(body); if(body.action==='approve' && body.capabilities.includes('write') && !body.webauthn_response) throw {error:{error:'webauthn_required',webauthn_options:{challenge:'synthetic-challenge'}}} }
  }, capability:{list:async()=>({capabilities:[{name:'write',approval_strength:'webauthn'}]})}
}
const adapter = createAgentAuthClientAdapter(client, mode === 'unconfigured' ? {} : {authenticateWithPasskey: async()=>({proof:'synthetic-only'})})
const Approval = makeAgentApproval({adapter})
Effect.runFork(Effect.scoped(BrowserHost.mountEffect(Approval, {}, document.querySelector('main')).pipe(Effect.andThen(Effect.never), Effect.provideService(MessageLog.MessageLog, log), Effect.provide(AuthSettings.layer({authClient:client})))))
`

test("mounted consent sends only the explicit decision and never downgrades passkey approval", async () => {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    plugins: [
      {
        name: "approval-fixture",
        enforce: "pre",
        load: (id) => (id === import.meta.filename ? fixture : null)
      }
    ],
    build: {
      write: false,
      lib: { entry: import.meta.filename, formats: ["es"] }
    }
  })
  if (!Array.isArray(result) || !result[0]?.output[0])
    throw new Error("Missing fixture")
  const script = result[0].output[0].code
  const browser = await chromium.launch({
    executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3000)
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main></main>" })
    )
    const open = async (query: string) => {
      await page.goto(`http://fixture.test/?${query}`)
      await page.addScriptTag({ type: "module", content: script })
    }
    const calls = () =>
      page.evaluate((): unknown => Reflect.get(window, "calls"))
    const query =
      "agent_id=agent&approval_id=approval&code=synthetic-code&user_code=ignored"
    await open("code=synthetic-code")
    await page
      .getByText("This approval link is missing the agent identifier.")
      .waitFor()
    expect(await calls()).toStrictEqual([])
    await open(query)
    await page.getByText("Passkey required").waitFor()
    await page.getByText("Example reason", { exact: false }).first().waitFor()
    expect(await calls()).toStrictEqual([])
    await page.getByRole("checkbox", { name: "read" }).uncheck()
    await page.getByRole("checkbox", { name: "write" }).uncheck()
    const allow = page.getByRole("button", { name: "Allow selected" })
    expect(await allow.isDisabled()).toBe(true)
    await page.getByRole("checkbox", { name: "write" }).check()
    await allow.click()
    await page.getByText("Access approved", { exact: true }).waitFor()
    const body = {
      agent_id: "agent",
      approval_id: "approval",
      user_code: "synthetic-code",
      action: "approve",
      capabilities: ["write"],
      ttl: undefined,
      reason: undefined
    }
    expect(await calls()).toStrictEqual([
      body,
      { ...body, webauthn_response: { proof: "synthetic-only" } }
    ])
    const history = await page.evaluate<string>("window.readApprovalHistory()")
    expect(history).toContain("ObserveAgentApproval")
    for (const privateValue of [
      "synthetic-code",
      "synthetic-only",
      "synthetic-challenge",
      "Example agent",
      "Example reason",
      "Example user"
    ]) {
      expect(history).not.toContain(privateValue)
    }
    await open("agent_id=agent&user_code=fallback")
    await page.getByRole("button", { name: "Deny", exact: true }).click()
    await page.getByText("Access denied", { exact: true }).waitFor()
    expect(await calls()).toStrictEqual([
      {
        agent_id: "agent",
        approval_id: undefined,
        user_code: "fallback",
        action: "deny",
        capabilities: undefined,
        ttl: undefined,
        reason: undefined
      }
    ])
    await open(`${query}&mode=unconfigured`)
    await allow.click()
    await page
      .getByText("We could not update this request. Try again.")
      .waitFor()
    expect(await calls()).toStrictEqual([
      { ...body, capabilities: ["read", "write"] }
    ])
    expect(
      await page.getByText("Access approved", { exact: true }).count()
    ).toBe(0)
    await open(`${query}&mode=guest`)
    await page.waitForURL("**/auth/sign-in?redirectTo=*")
    expect(new URL(page.url()).searchParams.get("redirectTo")).toBe(
      `/?${query}&mode=guest`
    )
  } finally {
    await browser.close()
  }
}, 30_000)
