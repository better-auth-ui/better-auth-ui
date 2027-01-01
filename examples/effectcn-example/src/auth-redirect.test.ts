import { expect, it } from "vitest"
import { redirectAfterSignIn } from "./auth-redirect"

it("does not enable agent approval redirects in an unregistered host", () => {
  const url = new URL("http://127.0.0.1/auth/sign-in")
  url.searchParams.set("redirectTo", "/auth/agent-approval?agent_id=example")
  expect(redirectAfterSignIn(url, true)).toBe("/settings/account")
  expect(redirectAfterSignIn(url, false)).toBe("/settings/account")
})

it("returns to the exact admin users route only in the fixture", () => {
  const url = new URL("http://127.0.0.1/auth/sign-in?returnTo=%2Fadmin%2Fusers")
  expect(redirectAfterSignIn(url, true)).toBe("/admin/users")
  expect(redirectAfterSignIn(url, false)).toBe("/settings/account")
  url.searchParams.append("extra", "1")
  expect(redirectAfterSignIn(url, true)).toBe("/settings/account")
})

it("only resumes a valid local continuation when enabled by the fixture", () => {
  const destination = "/settings/account?tab=profile#details"
  const next = new URLSearchParams({ next: destination })
  const continuation = `/auth/redirect?${next}`
  const signIn = new URL("http://127.0.0.1/auth/sign-in")
  signIn.searchParams.set("returnTo", continuation)
  expect(redirectAfterSignIn(signIn, false)).toBe("/settings/account")
  expect(redirectAfterSignIn(signIn, true)).toBe(continuation)
})

it("returns only to the exact configured local invitation after sign-in", () => {
  const href = "/auth/join-team"
  const invitation = `${href}?invitationId=Example_1`
  const signIn = new URL("http://127.0.0.1/auth/sign-in")
  signIn.searchParams.set("returnTo", invitation)
  expect(redirectAfterSignIn(signIn, true, href)).toBe(invitation)
  expect(redirectAfterSignIn(signIn, false, href)).toBe("/settings/account")
  expect(redirectAfterSignIn(signIn, true, "/auth/accept-invitation")).toBe(
    "/settings/account"
  )

  for (const value of [
    `//127.0.0.1${invitation}`,
    `http://127.0.0.1${invitation}`,
    `/auth/other/../join-team?invitationId=Example_1`,
    "/auth/accept-invitation?invitationId=Example_1",
    `${invitation}#`,
    `${invitation}&invitationId=Extra`,
    `${invitation}&next=/settings/security`
  ]) {
    signIn.searchParams.set("returnTo", value)
    expect(redirectAfterSignIn(signIn, true, href)).toBe("/settings/account")
  }
  signIn.searchParams.set("returnTo", invitation)
  signIn.searchParams.append("extra", "value")
  expect(redirectAfterSignIn(signIn, true, href)).toBe("/settings/account")
})
