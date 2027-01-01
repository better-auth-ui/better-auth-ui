import { Effect } from "effect"
import { expect, it } from "vitest"
import { renderMagicLinkEmail } from "./components/auth/email/magic-link"
import { renderOtpEmail } from "./components/auth/email/otp"

const url = "https://example.org/sign-in?a=1&b=2"

it("renders a five-minute magic link with a copyable fallback", async () => {
  const html = await Effect.runPromise(renderMagicLinkEmail({ url }))
  expect(html).toMatch(/^<!doctype html>.*<\/html>$/su)
  expect(html.split("Sign in to your account")).toHaveLength(4)
  expect(html).toContain("Click the button below to sign in to your account.")
  expect(
    html.split('href="https://example.org/sign-in?a=1&amp;b=2"')
  ).toHaveLength(3)
  expect(html).toContain("Or copy and paste this URL into your browser:")
  expect(html).toContain(">https://example.org/sign-in?a=1&amp;b=2</a>")
  expect(html).toContain("This link expires in 5 minutes.")
  expect(html).not.toMatch(/<script|~props|mailto:|Powered by|Email sent by/u)
})

it("localizes all three branded magic link labels and hides disabled expiry", async () => {
  const html = await Effect.runPromise(
    renderMagicLinkEmail({
      url: new URL("java\tscript:alert(1)").href,
      appName: "A & B",
      email: "user@example.org",
      expirationMinutes: 0,
      darkMode: false,
      localization: {
        SIGN_IN_TO_APP_NAME: "Entrar a {appName}",
        CLICK_BUTTON_TO_SIGN_IN: "Cuenta: {emailAddress}.",
        IF_YOU_DIDNT_REQUEST_THIS_EMAIL: "Ignora este mensaje."
      }
    })
  )
  expect(html.split("Entrar a A &amp; B")).toHaveLength(4)
  expect(html).toContain('href="mailto:user@example.org"')
  expect(html).toContain("Cuenta: <a")
  expect(html).toContain("Ignora este mensaje.")
  expect(html).not.toMatch(/javascript:|expires|@media/u)
})

it("renders an OTP preview and centered code without a sign-in link", async () => {
  const html = await Effect.runPromise(
    renderOtpEmail({ verificationCode: "012345" })
  )
  expect(html).toMatch(/^<!doctype html>.*<\/html>$/su)
  expect(html).toContain("Your verification code is 012345")
  expect(html).toContain("Verify your email")
  expect(html).toContain(
    "We need to verify your email address before you can access your account. Enter the code below in your open browser window."
  )
  expect(html).toContain(">012345</p>")
  expect(html).toMatch(/letter-spacing:\s*0\.1em/u)
  expect(html).toMatch(/line-height:\s*36px/u)
  expect(html).toMatch(/font-size:\s*36px/u)
  expect(html).toMatch(/padding:\s*24px;/u)
  expect(html).toMatch(/margin:\s*12px 0 16px/u)
  expect(html).toContain("This code expires in 10 minutes.")
  expect(html).not.toMatch(
    /<script|~props|href=|copy and paste|Powered by|Email sent by/u
  )
})

it("brands and localizes OTP content including zero expiry and escaped codes", async () => {
  const html = await Effect.runPromise(
    renderOtpEmail({
      verificationCode: "<script>",
      appName: "Marca",
      email: "user@example.org",
      expirationMinutes: 0,
      poweredBy: true,
      colors: { light: { muted: "#123456" }, dark: { muted: "#abcdef" } },
      classNames: { codeBlock: "my-code" },
      head: { title: "Acceso" },
      localization: {
        YOUR_VERIFICATION_CODE_IS_CODE: "Código: {verificationCode}",
        VERIFY_YOUR_EMAIL: "Verificar",
        WE_NEED_TO_VERIFY_YOUR_EMAIL_ADDRESS: "{appName}: {email}.",
        THIS_CODE_EXPIRES_IN_MINUTES: "Minutos: {expirationMinutes}.",
        EMAIL_SENT_BY: "De {appName}."
      }
    })
  )
  for (const text of [
    "Código: &lt;script&gt;",
    ">&lt;script&gt;</p>",
    "Verificar",
    "Marca: <a",
    'href="mailto:user@example.org"',
    "Minutos: 0.",
    "De Marca.",
    "my-code",
    "#123456",
    "#abcdef",
    ">Acceso</title>",
    "Powered by"
  ])
    expect(html).toContain(text)
  expect(html).not.toContain("<script>")
})
