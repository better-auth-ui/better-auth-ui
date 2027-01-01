import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "multi-session",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "switch-account-submenu.ts",
    "manage-accounts.ts",
    "multi-session-options.ts"
  ],
  diagnosticFiles: [
    "app-layers",
    "switch-account-submenu",
    "manage-accounts",
    "multi-session-options",
    "install-smoke"
  ],
  smoke: `import { ManageAccounts, SwitchAccountSubmenu, multiSessionLayer, multiSessionPlugin, readMultiSessionOptions } from "@/components/auth/multi-session-plugin"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { betterAuth } from "better-auth"
import { createAuthClient } from "better-auth/client"
import { multiSessionClient } from "better-auth/client/plugins"
import { applySetCookies } from "better-auth/cookies"
import { getMigrations } from "better-auth/db/migration"
import { multiSession } from "better-auth/plugins"
import { Effect, Layer, Option, Redacted } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"

// The installed consumer has no Bun-specific ambient types.
const sqlite = "bun:sqlite"
const { Database } = await import(sqlite)
using database = new Database(":memory:")
const baseURL = "http://127.0.0.1:3000"
const config = {
  database, baseURL,
  secret: crypto.randomUUID(),
  emailAndPassword: { enabled: true },
  plugins: [multiSession()],
  logger: { disabled: true }
}
await (await getMigrations(config)).runMigrations()
const auth = betterAuth(config)
const jar = new Headers()
const requests: string[] = []
const authClient = createAuthClient({
  baseURL,
  plugins: [multiSessionClient()],
  fetchOptions: {
    customFetchImpl: async (input, init) => {
      const request = new Request(input, init)
      const { origin, pathname } = new URL(request.url)
      requests.push(pathname)
      if (origin !== baseURL || pathname.includes("/account-settings")) throw new Error("Unexpected endpoint")
      request.headers.set("origin", baseURL)
      const cookie = jar.get("cookie")
      if (cookie) request.headers.set("cookie", cookie)
      const response = await auth.handler(request)
      applySetCookies(jar, response.headers.getSetCookie())
      return response
    }
  }
})
for (const name of ["Alex", "Sam"]) {
  const { error } = await authClient.signUp.email({ name, email: name.toLowerCase() + "@example.com", password: crypto.randomUUID() })
  if (error) throw new Error("Could not create disposable account")
}
const sessions = await auth.api.listDeviceSessions({ headers: jar })
if (sessions.length !== 2) throw new Error("Expected two device sessions")
function checkState(state: unknown) {
  const serialized = JSON.stringify(state)
  if (sessions.some(({ session }) => serialized.includes(session.token))) throw new Error("Session token exposed in UI state")
}
const button = (name: string) => HtmlLocator.role("button", { name })
const accounts = multiSessionLayer(authClient)

// Real SQLite requests can outlive a Play step's scheduler drain.
function awaitEvent(root: { readonly emitted: readonly { readonly _tag: string }[] }, index: number, expected: "AccountChanged" | "SignedOut") {
  return Effect.gen(function* () {
    yield* TestHost.settle.pipe(Effect.repeat({ until: () => root.emitted.length > index, times: 20 }))
    if (root.emitted[index]?._tag !== expected) throw new Error("Expected " + expected)
  })
}

for (const enabled of [false, true]) {
  const plugins = enabled ? [multiSessionPlugin()] : []
  await Effect.scoped(Effect.gen(function* () {
    const options = readMultiSessionOptions(yield* AuthSettings)
    if (Option.isSome(options) !== enabled) throw new Error("Incorrect Multi Session registration")
    if (Option.isNone(options)) {
      const before = requests.length
      const managePlay = yield* HtmlPlay.make(ManageAccounts, {})
      const switchPlay = yield* HtmlPlay.make(SwitchAccountSubmenu, {})
      yield* managePlay.expect(HtmlLocator.role("heading")).toBeAbsent()
      yield* switchPlay.expect(HtmlLocator.role("button")).toBeAbsent()
      if (requests.length !== before) throw new Error("Unregistered components requested sessions")
      return
    }

    const binding = options.value
    const switchPlay = yield* HtmlPlay.make(binding.SwitchAccountSubmenu, { className: "installed-switch" })
    yield* switchPlay.expect(Locator.className("installed-switch")).toExist()
    yield* switchPlay.click(button("Switch Account"))
    yield* switchPlay.expect(HtmlLocator.role("menuitem", { name: /Sam/u })).toHaveAttribute("aria-disabled", "true")
    const model = switchPlay.root.model()
    if (model?._tag !== "Ready") throw new Error("Missing session choices")
    checkState(Redacted.value(model.sessions))
    yield* switchPlay.click(HtmlLocator.role("menuitem", { name: /Alex/u }))
    yield* awaitEvent(switchPlay.root, 0, "AccountChanged")
    checkState(switchPlay.root.log())

    const managePlay = yield* HtmlPlay.make(binding.ManageAccounts, { className: "installed-accounts" })
    yield* managePlay.expect(Locator.className("installed-accounts")).toExist()
    yield* managePlay.expect(button("Options for Sam")).toExist()
    yield* managePlay.click(button("Sign Out of Alex"))
    yield* awaitEvent(managePlay.root, 0, "AccountChanged")
    yield* managePlay.expect(button("Sign Out of Sam")).toExist()
    yield* managePlay.expect(button("Options for Alex")).toBeAbsent()
    const remaining = yield* Effect.promise(() => auth.api.listDeviceSessions({ headers: jar }))
    if (remaining.length !== 1 || remaining[0]?.user.name !== "Sam") throw new Error("Active session did not fall back")
    yield* managePlay.click(button("Sign Out of Sam"))
    yield* awaitEvent(managePlay.root, 1, "SignedOut")
    checkState(managePlay.root.log())
    if (managePlay.root.emitted.at(-1)?._tag !== "SignedOut") throw new Error("Final revoke failed")
    if (yield* Effect.promise(() => auth.api.getSession({ headers: jar }))) throw new Error("Session still active")
  })).pipe(Effect.provide(Layer.mergeAll(TestHost.layer(), accounts, AuthSettings.layer({ authClient, plugins }))), Effect.runPromise)
}
if (requests.some(path => path.includes("/account-settings"))) throw new Error("Private endpoint requested")
`
})
