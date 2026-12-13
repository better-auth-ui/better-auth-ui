import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, it } from "vitest"

it("mounts only on registration and sends each fresh response on its email request alone", async () => {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(
          new URL("stories/captcha/fixture.ts", import.meta.url)
        ),
        name: "CaptchaFixture",
        formats: ["iife"]
      }
    }
  })
  if (!globalThis.Array.isArray(result) || !result[0])
    throw new Error("Missing browser bundle")
  const script = result[0].output[0].code
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3000)
    await page.route("**/*", (route) => route.abort())
    const openSignIn = async (mode: "disabled" | "enabled") => {
      await page.goto("about:blank")
      await page.setContent(
        `<body data-mode="${mode}"><button>Unmount</button><main></main></body>`
      )
      await page.addScriptTag({ content: script })
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true })
      const send = () => button("Sign In").click()
      const events = () => page.locator("output").textContent()
      await page
        .getByLabel("Email", { exact: true })
        .fill("synthetic@example.test")
      await page
        .getByLabel("Password", { exact: true })
        .fill("synthetic-password")
      return { button, send, events }
    }
    const plain = await openSignIn("disabled")
    expect(await plain.button("First").count()).toBe(0)
    await plain.send()
    await expect.poll(plain.events).toBe("plain,session")
    const { button, send, events } = await openSignIn("enabled")
    for (const cancel of ["Expire", "Error"]) {
      await button("First").click()
      await button(cancel).click()
      await send()
      await page.getByRole("alert").waitFor()
      expect(await events()).toBe("")
    }
    await button("First").click()
    await send()
    await page.getByText("Invalid email or password").waitFor()
    expect(await events()).toBe("rejected,reset")
    await send()
    await page
      .getByText("Invalid email or password")
      .waitFor({ state: "hidden" })
    expect(await events()).toBe("rejected,reset")
    await button("Second").click()
    await send()
    await expect.poll(events).toBe("rejected,reset,accepted,reset,session")
    await button("Unmount").click()
    await expect
      .poll(events)
      .toBe("rejected,reset,accepted,reset,session,disposed")
    await page.goto("about:blank")
    await page.setContent(
      '<body data-mode="multiple"><button>Unmount</button><main></main></body>'
    )
    await page.addScriptTag({ content: script })
    const registration = page.getByRole("form", { name: "Sign Up" })
    const link = page.locator("main")
    const otp = page.locator("aside")
    for (const form of [link, otp, registration]) {
      await form.locator('input[name="email"]').fill("synthetic@example.test")
    }
    await link.getByText("First").click()
    await otp.locator('[type="submit"]').click()
    await otp.getByRole("alert").waitFor()
    expect(await events()).toBe("")
    await otp.getByText("Second").click()
    await link.locator('[type="submit"]').click()
    await expect.poll(events).toBe("request-password-reset,reset,disposed")
    await otp.locator('[type="submit"]').click()
    const sent =
      "request-password-reset,reset,disposed,send-verification-otp,reset"
    await expect.poll(events).toBe(sent)
    await otp.getByText("First").click()
    await otp.locator("input:visible").first().pressSequentially("123456")
    const verified = `${sent},email-otp,reset`
    await expect.poll(events).toBe(verified)
    await registration.locator('[name="name"]').fill("Example")
    await registration.locator('[name="password"]').fill("synthetic-password")
    await registration.getByText("First").click()
    await registration.locator('[type="submit"]').click()
    await expect.poll(events).toBe(`${verified},email,reset`)
    await page.getByText("Unmount").click()
    await expect.poll(events).toBe(`${verified},email,reset,disposed,disposed`)
  } finally {
    await browser.close()
  }
}, 30_000)
