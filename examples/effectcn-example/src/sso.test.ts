import {
  AuthSettings,
  SignInEmail,
  SignInUsername
} from "@better-auth-ui/effect-ui"
import { magicLinkPlugin } from "@better-auth-ui/core/plugins/magic-link"
import { emailOtpPlugin } from "@better-auth-ui/core/plugins/email-otp"
import { getSsoFallbackEmail } from "@better-auth-ui/core/plugins/sso"
import { Effect, Option, Redacted } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ssoFixture } from "../server/sso-fixture"
import { readSsoOptions, ssoPlugin } from "./components/auth/sso-plugin"
import { emailOtpFromSettings } from "./components/auth/email-otp/email-otp"
import { magicLinkFromSettings } from "./components/auth/magic-link/magic-link"
import { discoverSso } from "./components/auth/sso/discovery"
import { ssoSignInFromSettings } from "./components/auth/sso/email-first-sign-in"
import { organizationSsoFromSettings } from "./components/auth/sso/organization-sso-providers"
import {
  AccessDenied,
  manageSso,
  type ManagementOptions,
  ProviderAction
} from "./components/auth/sso/providers"

let fixture: ReturnType<typeof ssoFixture>
const scope = { userId: "alex", organizationId: "alpha" }
const redirected: string[] = []
const navigation = {
  origin: "https://app.test",
  redirectTo: "/settings?welcome=1",
  providerOrigins: ["https://idp.test"],
  navigate: (url: string) => {
    redirected.push(url)
  }
}
beforeEach(() => {
  fixture = ssoFixture()
  redirected.length = 0
  const store = new Map<string, string>()
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => store.get(key),
    setItem: (key: string, value: string) => store.set(key, value)
  })
})
afterEach(() => {
  fixture.close()
  vi.unstubAllGlobals()
})
const discover = (email: string, options = navigation) =>
  discoverSso(fixture.authClient, {
    ...options,
    email,
    signal: new AbortController().signal
  })
const manage = (action: typeof ProviderAction.Type) =>
  manageSso(fixture.authClient, {
    scope,
    action,
    signal: new AbortController().signal,
    onDnsRecord: () => {}
  })

const read = (plugins: ReturnType<typeof ssoPlugin>[]) =>
  AuthSettings.pipe(
    Effect.map(readSsoOptions),
    Effect.provide(
      AuthSettings.layer({ authClient: fixture.authClient, plugins })
    ),
    Effect.runSync
  )

it("only registers explicitly and respects disabled discovery", () => {
  expect(read([])).toStrictEqual(Option.none())
  expect(
    Option.getOrThrow(
      read([ssoPlugin({ emailFirst: false, path: "enterprise" })])
    )
  ).toMatchObject({ emailFirst: false, path: "enterprise" })
})
it("opens password fallback only for 404 and keeps the submitted email", async () => {
  expect(await discover("a@unknown.test")).toBe("fallback")
  expect(getSsoFallbackEmail()).toBe("a@unknown.test")
  for (const email of ["a@pending.test", "a@offline.test"]) {
    expect(await discover(email)).toBe("failed")
  }
  expect(getSsoFallbackEmail()).toBe("")
  expect(redirected).toStrictEqual([])
})
it.each(["magic link", "email OTP"])(
  "initializes %s from a discovery miss unless an email is supplied",
  async (method) => {
    expect(await discover("a@unknown.test")).toBe("fallback")
    await Effect.gen(function* () {
      const MagicLink = Option.getOrThrow(yield* magicLinkFromSettings)
      const EmailOtp = Option.getOrThrow(yield* emailOtpFromSettings)
      const email = Locator.attr("name", "email")
      for (const initial of [undefined, "explicit@example.test", ""]) {
        const props =
          initial === undefined ? {} : { initialEmail: Redacted.make(initial) }
        const scene =
          method === "magic link"
            ? yield* HtmlScene.make(MagicLink, props)
            : yield* HtmlScene.make(EmailOtp, props)
        scene.expect(email).toHaveValue(initial ?? "a@unknown.test")
      }
      const SignIn = Option.getOrThrow(
        yield* ssoSignInFromSettings(fixture.authClient, navigation)
      )
      const scene = yield* HtmlScene.make(SignIn, {})
      scene.expect(email).toExist()
      scene.expect(Locator.attr("value", "a@unknown.test")).toBeAbsent()
    }).pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient: fixture.authClient,
          plugins: [magicLinkPlugin(), emailOtpPlugin(), ssoPlugin()]
        })
      ),
      Effect.scoped,
      Effect.runPromise
    )
  }
)

it("renders the configured fallback and lets the user start over", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const SignIn = Option.getOrThrow(
          yield* ssoSignInFromSettings(fixture.authClient, navigation)
        )
        const play = yield* HtmlPlay.make(SignIn, {})
        const password = Locator.attr("name", "password")
        yield* play.expect(password).toBeAbsent()
        yield* play.type(HtmlLocator.label("Email"), "a@unknown.test")
        yield* play.click(
          HtmlLocator.role("button", { name: "Continue with email" })
        )
        yield* play.expect(password).toExist()
        yield* play.expect(Locator.attr("href", "/auth/magic-link")).toExist()
        yield* play.expect(Locator.attr("href", "/auth/email-otp")).toExist()
        expect(getSsoFallbackEmail()).toBe("a@unknown.test")
        yield* play.click(
          HtmlLocator.role("button", { name: "Use a different email" })
        )
        yield* play.expect(password).toBeAbsent()
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(SignInEmail.toLayer(() => Effect.never)),
      Effect.provide(SignInUsername.toLayer(() => Effect.never)),
      Effect.provide(
        AuthSettings.layer({
          authClient: fixture.authClient,
          plugins: [ssoPlugin(), magicLinkPlugin(), emailOtpPlugin()]
        })
      )
    )
  ))
it.each([
  [navigation.redirectTo, "https://app.test/settings?welcome=1"],
  ["https://foreign.test/", "https://app.test/"],
  ["/a/..//foreign.test", "https://app.test/"]
])("simulates a provider round trip for %s", async (redirectTo, expected) => {
  expect(await discover("a@work.test", { ...navigation, redirectTo })).toBe(
    "redirected"
  )
  expect(redirected).toStrictEqual(["https://idp.test/authorize"])
  const response = fixture.returnFromProvider(redirected[0])
  expect(response.status).toBe(302)
  expect(response.headers.get("location")).toBe(expected)
  expect(fixture.returnFromProvider(redirected[0]).status).toBe(400)
})
it("blocks an untrusted provider origin", async () => {
  expect(
    await discover("a@work.test", { ...navigation, providerOrigins: [] })
  ).toBe("failed")
  expect(redirected).toStrictEqual([])
})
it("renders verified and pending providers only for the active organization", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const Providers = Option.getOrThrow(
          yield* organizationSsoFromSettings(fixture.authClient, {
            scope,
            onDnsRecord: () => {}
          })
        )
        const play = yield* HtmlPlay.make(Providers, {})
        yield* play.expect(Locator.text("work")).toExist()
        yield* play.expect(Locator.text("foreign")).toBeAbsent()
        yield* play
          .expect(HtmlLocator.role("button", { name: "Verify domain" }))
          .toExist()
        fixture.actor.organizationId = "beta"
        yield* play.click(HtmlLocator.role("button", { name: "Verify domain" }))
        yield* play.expect(Locator.text("work")).toBeAbsent()
        yield* play.expect(HtmlLocator.role("alert")).toExist()
        expect(fixture.writes).toStrictEqual([])
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(
        AuthSettings.layer({
          authClient: fixture.authClient,
          plugins: [ssoPlugin()]
        })
      )
    )
  ))
it("manages only active organization providers and verifies after DNS publication", async () => {
  const providerId = "new"
  const rows = await manage(
    ProviderAction.Register({
      providerId,
      domain: "new.test",
      issuer: "https://idp.test",
      clientId: "demo",
      clientSecret: Redacted.make("fixture")
    })
  )
  expect(rows).toContainEqual({
    providerId,
    domain: "new.test",
    verified: false
  })
  expect(rows).toHaveLength(3)
  const updated = await manage(
    ProviderAction.Update({ providerId, domain: "edited.test" })
  )
  expect(updated).toContainEqual({
    providerId,
    domain: "edited.test",
    verified: false
  })
  const onDnsRecord = vi.fn<ManagementOptions["onDnsRecord"]>()
  await manageSso(fixture.authClient, {
    scope,
    signal: new AbortController().signal,
    action: ProviderAction.Request({ providerId }),
    onDnsRecord
  })
  expect(onDnsRecord).toHaveBeenCalledOnce()
  await expect(
    manage(ProviderAction.Verify({ providerId }))
  ).rejects.toMatchObject({ status: 400 })
  expect(await discover("a@edited.test")).toBe("failed")
  fixture.dns.add(providerId)
  expect(await manage(ProviderAction.Verify({ providerId }))).toContainEqual({
    providerId,
    domain: "edited.test",
    verified: true
  })
  expect(await manage(ProviderAction.Delete({ providerId }))).toHaveLength(2)
  expect(fixture.writes).toStrictEqual([
    "sso/register",
    "sso/update-provider",
    "sso/verify-domain",
    "sso/delete-provider"
  ])
})
it.each(["domain change", "provider recreation"])(
  "requires fresh DNS proof after a %s",
  async (change) => {
    const providerId = "pending"
    const verify = ProviderAction.Verify({ providerId })
    fixture.dns.add(providerId)
    expect(await manage(verify)).toContainEqual({
      providerId,
      domain: "pending.test",
      verified: true
    })

    const domain =
      change === "domain change" ? "replacement.test" : "pending.test"
    if (change === "domain change") {
      await manage(ProviderAction.Update({ providerId, domain }))
    } else {
      await manage(ProviderAction.Delete({ providerId }))
      await manage(
        ProviderAction.Register({
          providerId,
          domain,
          issuer: "https://idp.test",
          clientId: "demo",
          clientSecret: Redacted.make("fixture")
        })
      )
    }

    const writes = [...fixture.writes]
    await expect(manage(verify)).rejects.toMatchObject({ status: 400 })
    expect(fixture.writes).toStrictEqual(writes)
    expect(await discover(`a@${domain}`)).toBe("failed")
    expect(redirected).toStrictEqual([])

    fixture.dns.add(providerId)
    expect(await manage(verify)).toContainEqual({
      providerId,
      domain,
      verified: true
    })
    expect(await discover(`a@${domain}`)).toBe("redirected")
    expect(redirected).toStrictEqual(["https://idp.test/authorize"])
  }
)

it("rejects foreign IDs, switched memberships and unprivileged actors without writes", async () => {
  await expect(
    manage(ProviderAction.Delete({ providerId: "foreign" }))
  ).rejects.toThrow(AccessDenied)
  for (const change of [
    { organizationId: "beta" },
    { userId: "other" },
    { role: "member" }
  ]) {
    Object.assign(fixture.actor, scope, { role: "owner" }, change)
    await expect(manage(ProviderAction.List())).rejects.toThrow(AccessDenied)
    await expect(
      manage(ProviderAction.Delete({ providerId: "work" }))
    ).rejects.toThrow(AccessDenied)
  }
  expect(fixture.writes).toStrictEqual([])
})
