import { expect, it } from "vitest"
import { Effect } from "effect"
import { HtmlScene, HtmlLocator } from "effect/ui/html/testing"
import { flowSignInFromSettings } from "../src/mount-email-otp-flows"
import { signInFromSettings } from "../src/components/auth/sign-in-with-username"
import {
  launcherChallengeSource,
  launcherDestination,
  launcherSessionRedirect,
  launcherResult
} from "../src/launcher-auth"
import { twoFactorDestinationAfterSignIn } from "../src/auth-redirect"
import { readInvitationSignInReturn } from "../src/invitation-auth-route"
import { createExampleClient, exampleAuthRoot } from "../src/two-factor-root"

const page = (path: string) => new URL(path, "https://example.test")
const element = (dataset: DOMStringMap) => ({ dataset }) as HTMLElement

it("renders working entry and verification links on the launcher sign-in page", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const root = exampleAuthRoot(
          element({ exampleLauncher: "true" }),
          createExampleClient(undefined, true)
        )
        expect(root.emailOtp?.signInHref).toBe("/auth/email-otp")
        const SignIn = yield* flowSignInFromSettings.pipe(
          Effect.provide(root.settings)
        )
        const scene = yield* HtmlScene.make(SignIn, { exampleLayout: true })
        const Form = yield* signInFromSettings.pipe(
          Effect.provide(root.settings)
        )
        const formScene = yield* HtmlScene.make(Form, { exampleLayout: true })
        formScene
          .expect(
            HtmlLocator.role("link", { name: "Continue with Magic Link" })
          )
          .toHaveAttribute("href", "/auth/magic-link")
        formScene
          .expect(
            HtmlLocator.role("link", { name: "Continue with Email Code" })
          )
          .toHaveAttribute("href", "/auth/email-otp")
        scene
          .expect(HtmlLocator.role("link", { name: "Verify Email" }))
          .toHaveAttribute("href", "/auth/verify-email")
      })
    )
  ))

it("enables OTP entry, recovery, verification and magic links only for the marked launcher", () => {
  const client = createExampleClient()
  const legacy = exampleAuthRoot(element({}), client)
  expect(legacy.emailOtp).toBeUndefined()
  expect(legacy.magicLink).toBeUndefined()
  const launcher = exampleAuthRoot(element({ exampleLauncher: "true" }), client)
  expect(launcher.emailOtp?.signInHref).toBe("/auth/email-otp")
  expect(launcher.emailOtpFlows?.recovery).toBeDefined()
  expect(launcher.emailOtpFlows?.verification).toBeDefined()
  expect(launcher.magicLink?.href).toBe("/auth/magic-link")
})

it("bridges security and validated invitation returns into the existing MFA continuation", () => {
  const signIn = page("/auth/sign-in?redirectTo=/settings/security")
  expect(
    twoFactorDestinationAfterSignIn(launcherChallengeSource(signIn), true)
  ).toBe("security")
  const href = "/auth/accept-invitation"
  const target = `${href}?invitationId=Example_1`
  signIn.searchParams.set("redirectTo", target)
  expect(
    readInvitationSignInReturn(launcherChallengeSource(signIn, href), href)
  ).toBe(target)
})

it("continues through the redirect page after signing in", () => {
  const redirect = page("/auth/redirect?redirectTo=%2Fsettings%2Fsecurity")
  const signIn = page(launcherSessionRedirect(redirect, "SignIn"))
  expect(signIn.pathname).toBe("/auth/sign-in")
  expect(launcherDestination(signIn)).toBe(redirect.pathname + redirect.search)
  expect(launcherSessionRedirect(redirect, "Continue")).toBe(
    "/settings/security"
  )
})

it("preserves legacy guarded security continuations and rejects redirect loops", () => {
  const redirect = page("/auth/redirect?next=/settings/security")
  expect(launcherSessionRedirect(redirect, "Continue")).toBe(
    "/settings/security"
  )
  expect(
    launcherSessionRedirect(
      page("/auth/redirect?redirectTo=/auth/redirect"),
      "Continue"
    )
  ).toBe("/")
})

it("keeps local returns on password and email OTP routes", () => {
  for (const path of ["sign-in", "sign-up", "email-otp", "magic-link"]) {
    const url = page(`/auth/${path}`)
    expect(launcherDestination(url)).toBe("/settings/account")
    url.searchParams.set(
      "redirectTo",
      "https://example.test/settings/security?tab=a#details"
    )
    expect(launcherDestination(url)).toBe("/settings/security?tab=a#details")
  }
})

it("does not navigate offsite or accept ambiguous destinations", () => {
  for (const target of [
    "//other.test",
    "https://other.test",
    "/a/..//other.test",
    String.raw`/\other.test`,
    "data:text/plain,not-local",
    decodeURIComponent("javascript%3Avoid(0)")
  ]) {
    const url = page("/auth/sign-in")
    url.searchParams.set("redirectTo", target)
    expect(launcherDestination(url)).toBe("/")
    url.pathname = "/auth/redirect"
    expect(launcherSessionRedirect(url, "Continue")).toBe("/")
  }
  expect(
    launcherDestination(page("/auth/sign-in?redirectTo=/a&redirectTo=/b"))
  ).toBe("/")
})

it("classifies callback and error actions without displaying arbitrary query text", () => {
  expect(
    launcherResult(
      page("/auth/callback?result=verified&redirectTo=/settings/account")
    )
  ).toMatchObject({ intent: "success", href: "/settings/account" })
  expect(
    launcherResult(page("/auth/error?error=invalid_token&flow=password_reset"))
  ).toMatchObject({ intent: "danger", href: "/auth/forgot-password" })
  expect(
    launcherResult(page("/auth/error?error=email_not_verified"))
  ).toMatchObject({ intent: "warning", href: "/auth/verify-email" })
  expect(
    launcherResult(page("/auth/error?error=untrusted-input"))
  ).not.toStrictEqual(
    expect.objectContaining({
      title: expect.stringContaining("untrusted-input")
    })
  )
  expect(
    launcherResult(page("/auth/callback?redirectTo=/a/..//other.test")).href
  ).toBe("/")
})
