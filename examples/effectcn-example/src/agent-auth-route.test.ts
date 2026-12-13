import { chromium } from "playwright"
import { build } from "vite"
import { expect, it } from "vitest"
import { bindAgentApprovalRoute } from "./components/auth/agent-auth/approval-route"

const registration = {
  id: "agentAuth",
  viewPaths: { auth: { agentApproval: "review-agent" } },
  views: { auth: { agentApproval: "synthetic-view" } }
} as const
const target =
  "/auth/review-agent?agent_id=agent&approval_id=approval&user_code=synthetic-123"
const options = {
  signInPath: "/auth/sign-in",
  twoFactorPath: "/auth/two-factor"
}
const origin = "https://fixture.test"
const signIn = (value: string) =>
  new URL(
    `${options.signInPath}?${new URLSearchParams({ redirectTo: value })}`,
    origin
  )

it("admits only the configured route, origin, query and exact sign-in envelope", () => {
  const binding = bindAgentApprovalRoute(registration, options)
  expect(binding.viewFor(new URL(target, origin), origin)).toBe(
    "synthetic-view"
  )
  expect(
    binding.viewFor(new URL(target, "https://other.test"), origin)
  ).toBeUndefined()
  expect(
    binding.viewFor(
      new URL(target.replace("review-agent", "agent-approval"), origin),
      origin
    )
  ).toBeUndefined()
  expect(binding.returnTarget(signIn(target), origin)).toBe(target)
  for (const bad of [
    `//other.test${target}`,
    origin + target,
    `/auth/../auth${target.slice(5)}`,
    `${target}#`,
    `${target}&next=/other`,
    `${target}&agent_id=extra`,
    target.replace("agent_id=agent", "agent_id="),
    target.replace("synthetic-123", "a%0Ab"),
    target.replace("/auth/", "/auth/%2f")
  ])
    expect(binding.returnTarget(signIn(bad), origin)).toBeUndefined()
  for (const suffix of ["&next=extra", "&redirectTo=again", "#"])
    expect(
      binding.returnTarget(new URL(signIn(target).href + suffix), origin)
    ).toBeUndefined()
  expect(() =>
    bindAgentApprovalRoute(
      { ...registration, viewPaths: { auth: { agentApproval: "../other" } } },
      options
    )
  ).toThrow("Invalid Agent Auth route configuration")
})

it("consumes a browser sign-in return only on SignedIn or confirmed 2FA, without putting the query in challenge state", async () => {
  const entry = import.meta.filename
  const fixture = `
 import { Effect } from 'effect'
 import { BrowserHost } from 'effect/ui/html'
 import { AuthSettings } from '@better-auth-ui/effect-ui'
 import { makeAgentApproval } from './components/auth/agent-auth/agent-approval'
 import { bindAgentApprovalRoute } from './components/auth/agent-auth/approval-route'
 export { bindAgentApprovalRoute }
 export function mountGuest() {
   const config = ${JSON.stringify(registration)}
   const Approval = makeAgentApproval({adapter:{getApproval:()=>{throw new Error('guest should never read approval')}}})
   const route = bindAgentApprovalRoute({...config, views:{auth:{agentApproval:Approval}}}, ${JSON.stringify(options)})
   const View = route.viewFor(new URL(location.href), location.origin)
   const authClient = {getSession:async()=>({data:null,error:null})}
   Effect.runFork(Effect.scoped(BrowserHost.mountEffect(View,{signInPath:'/auth/sign-in'},document.querySelector('main')).pipe(Effect.andThen(Effect.never),Effect.provide(AuthSettings.layer({authClient})))))
 }
 `
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    plugins: [
      {
        name: "approval-route-fixture",
        enforce: "pre",
        load: (id) => (id === entry ? fixture : null)
      }
    ],
    build: {
      write: false,
      lib: { entry, name: "AgentRoutes", formats: ["iife"] }
    }
  })
  if (!Array.isArray(result) || !result[0]?.output[0])
    throw new Error("Missing browser bundle")
  const browser = await chromium.launch({
    executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  })
  try {
    const page = await browser.newPage()
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main></main>" })
    )
    for (const scenario of ["signed-in", "confirmed", "abandoned"]) {
      await page.goto(`${origin}${target}`)
      await page.addScriptTag({ content: result[0].output[0].code })
      await page.evaluate("AgentRoutes.mountGuest()")
      await page.waitForURL(signIn(target).href)
      await page.addScriptTag({ content: result[0].output[0].code })
      await page.evaluate(
        (input) => {
          const binding = (
            window as Window &
              typeof globalThis & {
                AgentRoutes: {
                  bindAgentApprovalRoute: typeof bindAgentApprovalRoute
                }
              }
          ).AgentRoutes.bindAgentApprovalRoute(
            input.registration,
            input.options
          )
          const pending = binding.captureSignIn(window)
          if (!pending) throw new Error("Expected local continuation")
          if (input.scenario !== "signed-in") {
            const complete = pending.beginChallenge()
            if (!complete) throw new Error("Expected challenge")
            if (input.scenario === "abandoned") complete.discard()
            const button = document.createElement("button")
            button.textContent = "Confirm synthetic challenge"
            button.addEventListener("click", complete.confirmed)
            document.body.append(button)
          } else {
            pending.signedIn()
          }
        },
        { registration, options, scenario }
      )
      const challenge = origin + options.twoFactorPath
      const destination = origin + target
      if (scenario === "signed-in") await page.waitForURL(destination)
      expect(page.url()).toBe(
        scenario === "signed-in" ? destination : challenge
      )
      expect(await page.evaluate((): unknown => history.state)).toBeNull()
      if (scenario !== "signed-in") await page.getByRole("button").click()
      if (scenario === "confirmed") await page.waitForURL(destination)
      expect(page.url()).toBe(
        scenario === "abandoned" ? challenge : destination
      )
    }
  } finally {
    await browser.close()
  }
})
