import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import { renderEmailVerificationEmail } from "./components/auth/email/email-verification"
import { renderResetPasswordEmail } from "./components/auth/email/reset-password"

const url = "https://example.org/action?t=abc&next=home"

describe.each([
  [
    "reset",
    renderResetPasswordEmail,
    "Reset your password",
    "Reset password",
    "We received a request to reset the password for your account.",
    "Your password will remain unchanged."
  ],
  [
    "verification",
    renderEmailVerificationEmail,
    "Verify your email address",
    "Verify email address",
    "Click the button below to verify your email address for your account.",
    "Someone else might have typed your email address by mistake."
  ]
] as const)("%s", (name, render, preview, action, intro, notice) => {
  it(`renders a standalone ${name} email without hydration or optional branding`, async () => {
    const html = await Effect.runPromise(render({ url }))
    expect(html).toMatch(
      /^<!doctype html><html.*<head>.*<body .*<\/body><\/html>$/su
    )
    for (const text of [
      preview,
      action,
      intro,
      notice,
      "This link expires in 60 minutes.",
      "Or copy and paste this URL into your browser:",
      "@media (prefers-color-scheme: dark)",
      "#F5F5F5"
    ])
      expect(html).toContain(text)
    expect(
      html.split('href="https://example.org/action?t=abc&amp;next=home"')
    ).toHaveLength(3)
    expect(html).toContain(
      ">https://example.org/action?t=abc&amp;next=home</a>"
    )
    expect(html).not.toMatch(
      /<script|~props|~static|mailto:|<img|Powered by|Email sent by/u
    )
  })

  it(`ignores an extra verificationCode when rendering ${name} email`, async () => {
    const props = { url, verificationCode: "012345" }
    const expected = await Effect.runPromise(render({ url }))
    expect(await Effect.runPromise(render(props))).toBe(expected)
  })

  it(`applies ${name} branding, head and footer overrides`, async () => {
    const html = await Effect.runPromise(
      render({
        url,
        appName: "A & B",
        email: "user@example.org",
        poweredBy: true,
        expirationMinutes: 12,
        logoURL: {
          light: "https://example.org/light",
          dark: "https://example.org/dark"
        },
        classNames: { body: "brand", button: "my-action" },
        colors: { light: { primary: "#123456" }, dark: { primary: "#abcdef" } },
        head: {
          title: "A & B",
          meta: [{ name: "description", content: "Custom" }]
        },
        localization: {
          THIS_LINK_EXPIRES_IN_MINUTES: "Expires: {expirationMinutes}.",
          POWERED_BY_BETTER_AUTH: "By {betterAuth}!"
        }
      })
    )
    for (const text of [
      'href="mailto:user@example.org"',
      'src="https://example.org/light"',
      'src="https://example.org/dark"',
      'alt="A &amp; B"',
      "my-action",
      "brand",
      "#123456",
      "#abcdef",
      ">A &amp; B</title>",
      'content="Custom"',
      "<span>Expires: 12.</span> <span>Email sent by A &amp; B.</span>",
      "By <a",
      ">better-auth</a>!"
    ])
      expect(html).toContain(text)
  })

  it(`escapes ${name} inputs and excludes dangerous links and styles`, async () => {
    const attack = "</style><script>alert(1)</script>"
    const html = await Effect.runPromise(
      render({
        url: new URL("java\tscript:alert(1)").href,
        appName: attack,
        logoURL: "data:text/html,hello",
        email: "user@example.org?bcc=spam",
        colors: {
          dark: { primary: attack },
          light: { background: "red;display:none" }
        },
        head: {
          title: attack,
          meta: [{ name: "test", content: '"><script>' }]
        },
        classNames: { body: '"><script>' },
        localization: { OR_COPY_AND_PASTE_URL: attack }
      })
    )
    expect(html).not.toMatch(
      /<script|javascript:|data:text|mailto:|red;display/u
    )
    expect(html).toContain("&lt;script&gt;")
  })
})

it("localizes reset copy and supports a single logo without expiry or dark mode", async () => {
  const html = await Effect.runPromise(
    renderResetPasswordEmail({
      url,
      logoURL: "https://example.org/logo",
      darkMode: false,
      expirationMinutes: 0,
      localization: {
        RESET_YOUR_PASSWORD: "Contraseña",
        RESET_PASSWORD: "Cambiar",
        WE_RECEIVED_REQUEST_TO_RESET_PASSWORD: "Solicitud.",
        LOGO: "Marca"
      }
    })
  )
  for (const text of ["Contraseña", "Cambiar", "Solicitud.", 'alt="Marca"'])
    expect(html).toContain(text)
  expect(html).not.toMatch(/expires|@media/u)
})

it("localizes verification preview separately from its heading and action", async () => {
  const html = await Effect.runPromise(
    renderEmailVerificationEmail({
      url,
      email: "a@example.org",
      localization: {
        VERIFY_YOUR_EMAIL_ADDRESS: "Tu correo",
        VERIFY_EMAIL_ADDRESS: "Verificar",
        CLICK_BUTTON_TO_VERIFY_EMAIL: "Correo: {emailAddress}."
      }
    })
  )
  expect(html).toContain("Tu correo")
  expect(html.split("Verificar")).toHaveLength(3)
  expect(html).toContain("Correo: <a")
  expect(html).toContain(">a@example.org</a>.")
})
