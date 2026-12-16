import { Effect } from "effect"
import { expect, it } from "vitest"
import { renderDeleteAccountVerificationEmail } from "./components/auth/email/delete-account-verification"
import { renderChangeEmailConfirmationEmail } from "./components/auth/email/change-email-confirmation"
import { renderEmailChangedEmail } from "./components/auth/email/email-changed"
import { renderPasswordChangedEmail } from "./components/auth/email/password-changed"
import { renderNewDeviceEmail } from "./components/auth/email/new-device"
import { renderOrganizationInvitationEmail } from "./components/auth/email/organization-invitation"

const url = "https://example.org/action?token=test&next=home"
const email = "member@example.org"
const supportEmail = "support@example.org"

it("confirms permanent deletion with a 24-hour link and optional account", async () => {
  const html = await Effect.runPromise(
    renderDeleteAccountVerificationEmail({ url })
  )
  expect(html).toContain("Account deletion requested")
  expect(html).toContain("Confirm account deletion")
  expect(html).toContain("This action cannot be undone.")
  expect(html).toContain("Delete my account")
  expect(html).toContain("Your account will remain active.")
  expect(html).toContain("This link expires in 24 hours.")
  expect(
    html.split('href="https://example.org/action?token=test&amp;next=home"')
  ).toHaveLength(3)
  expect(html).not.toMatch(/Account:|<script|~props|~static|Powered by/u)
  const custom = await Effect.runPromise(
    renderDeleteAccountVerificationEmail({
      url,
      email,
      expirationHours: 0,
      localization: {
        ACCOUNT: "User:",
        THIS_LINK_EXPIRES_IN_HOURS: "Hours: {expirationHours}"
      }
    })
  )
  expect(custom).toContain("User:")
  expect(custom).toContain(email)
  expect(custom).toContain("Hours: 0")
})

it("shows only supplied addresses when requesting approval", async () => {
  const html = await Effect.runPromise(
    renderChangeEmailConfirmationEmail({ url, newEmail: email })
  )
  expect(html).toContain("Approve email change")
  expect(html).toContain("New email:")
  expect(html).toContain(email)
  expect(html).not.toContain("Current email:")
  expect(html).toContain("This link expires in 60 minutes.")
  expect(html).toContain("Your email address will stay the same.")
  const custom = await Effect.runPromise(
    renderChangeEmailConfirmationEmail({
      url,
      currentEmail: email,
      newEmail: "new@example.org",
      expirationMinutes: 0,
      localization: { CURRENT_EMAIL: "Before:" }
    })
  )
  expect(custom).toMatch(
    /Before:.*member@example.org.*New email:.*new@example.org/su
  )
  expect(custom).toContain("This link expires in 0 minutes.")
})

it("renders escaped changes with a single optional revert action and support link", async () => {
  const html = await Effect.runPromise(
    renderEmailChangedEmail({
      oldEmail: "<script>",
      newEmail: email,
      revertURL: url,
      supportEmail,
      localization: { PREVIOUS_EMAIL: "Before:" }
    })
  )
  expect(html).toMatch(
    /Before:.*&lt;script&gt;.*New email:.*member@example.org/su
  )
  expect(html).toContain('href="mailto:support@example.org"')
  expect(
    html.split('href="https://example.org/action?token=test&amp;next=home"')
  ).toHaveLength(2)
  expect(html).not.toMatch(/<script|expires|copy and paste/u)
})

it("shows localized password change details and rejects unsafe links", async () => {
  const html = await Effect.runPromise(
    renderPasswordChangedEmail({
      email,
      timestamp: "10:00",
      secureAccountURL: new URL("java\tscript:alert(1)").href,
      supportEmail: "bad@example.org?bcc=test",
      localization: { CHANGED_AT: "When" }
    })
  )
  expect(html).toContain('href="mailto:member@example.org"')
  expect(html).toMatch(/When:.*10:00/su)
  expect(html).not.toMatch(/javascript:|mailto:bad/u)
})

it("shows device rows in order with branding, localization and recovery", async () => {
  const html = await Effect.runPromise(
    renderNewDeviceEmail({
      userEmail: email,
      deviceInfo: {
        browser: "Chrome",
        os: "macOS",
        location: "London",
        ipAddress: "192.0.2.1",
        timestamp: "10:00"
      },
      secureAccountLink: url,
      supportEmail,
      appName: "A & B",
      poweredBy: true,
      colors: { dark: { muted: "#123456" } },
      classNames: { codeBlock: "details" },
      localization: { TIME: "When" }
    })
  )
  const text = html.replaceAll(/<[^>]*>/gu, "")
  expect(text).toContain(
    "Device details:Browser: ChromeOperating System: macOSLocation: LondonIP Address: 192.0.2.1When: 10:00"
  )
  for (const value of [
    "#123456",
    "details",
    "Email sent by A &amp; B.",
    "Powered by",
    "Secure my account",
    'href="mailto:member@example.org"',
    'href="mailto:support@example.org"'
  ])
    expect(html).toContain(value)
})

it("omits optional notification details, links and expiry by default", async () => {
  for (const render of [
    renderNewDeviceEmail,
    renderPasswordChangedEmail,
    renderEmailChangedEmail
  ]) {
    const html = await Effect.runPromise(render({}))
    expect(html).toContain(
      "please contact support immediately to secure your account."
    )
    expect(html).not.toMatch(
      /href=|expires|copy and paste|Device details|Changed at:|Previous email:|\{\w+\}|<script|~props/u
    )
  }
})

it("renders a 48-hour invitation or localized inviter, organization and role without expiry", async () => {
  const html = await Effect.runPromise(
    renderOrganizationInvitationEmail({ url })
  )
  expect(html).toContain("Someone")
  expect(html).toContain("Accept invitation")
  expect(html).toContain("This invitation expires in 48 hours.")
  expect(html).not.toMatch(/\{\w+\}|mailto:/u)
  const custom = await Effect.runPromise(
    renderOrganizationInvitationEmail({
      url,
      inviterName: "Jane",
      inviterEmail: email,
      organizationName: "A & B",
      organizationLogoURL: { light: "/day.png", dark: "/night.png" },
      role: "admin",
      expirationHours: 0,
      localization: {
        INVITED_TO_JOIN_ORGANIZATION:
          "{role}: {inviterName} ({inviterEmail}) → {organizationName}"
      }
    })
  )
  expect(custom).toMatch(
    /admin: .*Jane.*mailto:member@example.org.*→ A &amp; B/su
  )
  expect(custom).toContain('src="/day.png"')
  expect(custom).toContain('src="/night.png"')
  expect(custom).not.toContain("expires")
})
