import sharp from "sharp"
import { chromium, type Page, type Locator } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { startExample } from "../server/example"

const forms = [
  {
    path: "sign-up",
    title: "Sign Up",
    height: 634,
    placeholders: ["Name", "m@example.com", "username", "Password"],
    actions: [
      "Sign Up",
      "Continue with Magic Link",
      "Continue with Email Code",
      "Continue with GitHub"
    ],
    footer: "Already have an account? Sign In"
  },
  {
    path: "magic-link",
    title: "Sign In",
    height: 440.25,
    placeholders: ["m@example.com"],
    actions: [
      "Send Magic Link",
      "Continue with Password",
      "Continue with Email Code",
      "Continue with Passkey",
      "Continue with GitHub"
    ],
    footer: "Need to create an account? Sign Up"
  },
  {
    path: "verify-email",
    title: "Verify Email",
    height: 224.25,
    placeholders: ["m@example.com"],
    actions: ["Send code"],
    footer: "Already verified your email? Sign In"
  }
]

async function pixels(card: Locator) {
  return sharp(await card.screenshot({ animations: "disabled" }))
    .removeAlpha()
    .raw()
    .toBuffer()
}

async function setViewport(
  page: Page,
  {
    width,
    scheme
  }: { readonly width: number; readonly scheme: "light" | "dark" }
) {
  await page.setViewportSize({ width, height: 900 })
  await page.emulateMedia({ colorScheme: scheme })
  await page.evaluate(async (dark) => {
    document.documentElement.classList.toggle("dark", dark)
    await document.fonts.ready
  }, scheme === "dark")
}

function unexpectedDelivery(): never {
  throw new Error("Unexpected email delivery")
}

async function compareCards(card: Locator, target: Locator) {
  expect(await target.boundingBox()).toStrictEqual(await card.boundingBox())
  const actual = await pixels(card)
  const expected = await pixels(target)
  expect(actual).toHaveLength(expected.length)
  let different = 0
  for (let i = 0; i < actual.length; i += 3) {
    if (
      actual[i] !== expected[i] ||
      actual[i + 1] !== expected[i + 1] ||
      actual[i + 2] !== expected[i + 2]
    )
      different++
  }
  expect.soft(different).toBe(0)
  return different
}

async function checkPasswordToggle(card: Locator) {
  const password = card.getByLabel("Password", { exact: true })
  await password.press("Tab")
  await card.page().keyboard.press("Space")
  await expect.poll(() => password.getAttribute("type")).toBe("text")
  await card.page().keyboard.press("Enter")
  await expect.poll(() => password.getAttribute("type")).toBe("password")
}

async function checkCodeLink(card: Locator) {
  const code = card.getByRole("link", { name: "Continue with Email Code" })
  expect(await code.getAttribute("href", { timeout: 3000 })).toMatch(
    /^\/auth\/email-otp(?:\?|$)/u
  )
}

it.each(forms)(
  "matches the public $path card",
  async (form) => {
    const example = await startExample({
      database: "fixture",
      port: 0,
      emailOtpEntry: {
        overrideDefaultEmailVerification: true,
        receive: unexpectedDelivery
      },
      magicLinkOptions: { receive: unexpectedDelivery }
    })
    onTestFinished(async () => {
      await example.close()
    })

    // Serve fixture GETs under localhost so the browser sees the same passkey
    // affordance as the example, without connecting to a WebAuthn provider.
    const origin = example.origin.replace("127.0.0.1", "localhost")
    const browser = await chromium.launch({
      executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
    })
    onTestFinished(() => browser.close())

    const page = await browser.newPage()
    const submissions: string[] = []
    await page.route("**/*", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort()
      if (request.method() === "GET") {
        const response = await route.fetch({
          url: request.url().replace(origin, example.origin),
          maxRedirects: 0
        })
        return route.fulfill({ response })
      }
      if (url.pathname.startsWith("/api/auth/")) submissions.push(url.pathname)
      return route.abort()
    })

    await page.goto(`${origin}/auth/${form.path}`)
    const card = page.locator('[data-slot="card"]').first()
    const email = card.getByLabel("Email", { exact: true })
    await email.waitFor({ timeout: 5000 })
    await page.evaluate(() => document.fonts.ready)

    const reference =
      process.env["PUBLIC_FORMS_REFERENCE"] === "http://localhost:3000"
        ? await browser.newPage({ serviceWorkers: "block" })
        : undefined
    if (reference) {
      await reference.route("**/*", (route) => {
        const request = route.request()
        return request.method() === "GET" &&
          new URL(request.url()).origin === "http://localhost:3000"
          ? route.continue()
          : route.abort()
      })
      await reference.routeWebSocket("**/*", (ws) => ws.close())
      await reference.goto(`http://localhost:3000/auth/${form.path}`)
      await reference.waitForLoadState("networkidle", { timeout: 10_000 })
    }
    for (const width of [320, 390, 1440])
      for (const scheme of ["light", "dark"] as const) {
        await setViewport(page, { width, scheme })
        const box = await card.boundingBox()
        expect(box).toMatchObject({
          width: Math.min(384, width - 32),
          height: form.height
        })
        if (reference) {
          await setViewport(reference, { width, scheme })
          const target = reference.locator('[data-slot="card"]').first()
          const different = await compareCards(card, target)
          process.stdout.write(
            `${form.path} ${width} ${scheme}: ${different} different card pixels\n`
          )
        }
      }
    const title = card.locator('[data-slot="card-title"]')
    expect(await title.innerText()).toBe(form.title)
    const inputs = card.locator("input")
    const placeholders = await inputs.evaluateAll((elements) =>
      elements.map((input) => input.getAttribute("placeholder"))
    )
    expect(placeholders).toStrictEqual(form.placeholders)
    const actions = await card
      .locator("button, a")
      .evaluateAll((elements) =>
        elements
          .filter((action) => action.getBoundingClientRect().height === 32)
          .map((action) => action.textContent.trim())
      )
    expect(actions).toStrictEqual(form.actions)
    expect(await card.locator("p").allTextContents()).toContain(form.footer)
    const footer = card.locator("p a")
    const destination = form.path === "magic-link" ? "sign-up" : "sign-in"
    expect(await footer.getAttribute("href")).toMatch(
      new RegExp(`^/auth/${destination}(?:\\?|$)`, "u")
    )

    const first = inputs.first()
    await first.press("Enter")
    expect(
      await first.evaluate(
        (input: HTMLInputElement) => input.validity.valueMissing
      )
    ).toBe(true)
    await email.fill("invalid")
    await email.press("Enter")
    expect(
      await email.evaluate(
        (input: HTMLInputElement) => input.validity.typeMismatch
      )
    ).toBe(true)
    expect(submissions).toStrictEqual([])

    if (form.path === "sign-up") {
      await checkPasswordToggle(card)
      await checkCodeLink(card)
    } else if (form.path === "magic-link") {
      await checkCodeLink(card)
    }
  },
  45_000
)
