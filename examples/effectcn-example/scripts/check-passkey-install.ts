import { checkInstall } from "./check-magic-link-install.ts"

await checkInstall({
  name: "passkey",
  guideFiles: [
    "lib/auth.ts",
    "lib/auth-client.ts",
    "app-layers.ts",
    "passkey-sign-in.ts",
    "passkeys-view.ts",
    "passkey-policy.ts",
    "passkey-autofill.ts",
    "passkey-options.ts"
  ],
  diagnosticFiles: [
    "app-layers",
    "passkey-policy",
    "passkey-autofill",
    "passkey-options",
    "install-smoke"
  ],
  smoke: `import { passkeyPlugin } from "@/components/auth/passkey-plugin"
import { PasskeyButton } from "@/components/auth/passkey/passkey-button"
import { Passkeys } from "@/components/auth/security-passkeys/passkeys"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
for (const mode of ["default", "custom", "absent"] as const) {
  const custom = mode === "custom"
  const calls: string[] = []
  const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9", plugins: [passkeyClient()], fetchOptions: {
    customFetchImpl: async (url) => { const path = new URL(String(url)).pathname; calls.push(path); if (!path.endsWith("/passkey/list-user-passkeys")) throw new Error("Unexpected provider request"); return Response.json([]) }
  } })
  const plugins = mode === "absent" ? [] : [passkeyPlugin(custom ? {autoFill:false, localization:{passkey:"Device key", passkeys:"Devices"}} : {})]
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const hidden = yield* HtmlPlay.make(PasskeyButton, {view:"signUp"})
    yield* hidden.expect(HtmlLocator.role("button")).toBeAbsent()
    const button = yield* HtmlPlay.make(PasskeyButton, custom ? {view:"magicLink"} : {})
    if (mode === "absent") yield* button.expect(HtmlLocator.role("button")).toBeAbsent()
    else yield* button.expect(HtmlLocator.role("button", {name:custom ? "Continue with Device key" : "Continue with Passkey"})).toExist()
    const card = yield* HtmlPlay.make(Passkeys, custom ? {className:"installed-passkeys"} : {})
    if (mode === "absent") yield* card.expect(HtmlLocator.role("heading")).toBeAbsent()
    else {
      yield* card.expect(HtmlLocator.role("heading",{name:custom ? "Devices" : "Passkeys"})).toExist()
      if (custom) yield* card.expect(Locator.attr("class",/installed-passkeys/)).toExist()
    }
  }).pipe(Effect.provide(Layer.merge(TestHost.layer(), AuthSettings.layer({authClient,plugins}))))))
  if (calls.length !== (mode === "absent" ? 0 : 1)) throw new Error("Incorrect passkey list request count")
}
`
})
