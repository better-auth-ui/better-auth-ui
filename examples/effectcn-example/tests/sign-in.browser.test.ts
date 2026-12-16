import { SignInEmail } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Array, Effect, Layer } from "effect"
import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"
import { SignIn } from "../src/components/auth/sign-in"
import { publicNavigationMeta } from "../src/public-navigation-meta"

it.each(["routed", "direct"] as const)(
  "signs in through the %s mount",
  async (kind) => {
    const example = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        const errors: string[] = []
        const inspectorActivity: string[] = []
        page.on("pageerror", (error) => errors.push(error.name))
        page.on("websocket", () => inspectorActivity.push("websocket"))
        page.on("request", (request) => {
          if (/devtools|:4781\//iu.test(request.url()))
            inspectorActivity.push("bridge request")
        })
        const guestSignIn = new URL("/auth/sign-in", example.origin).href
        const signIn =
          kind === "direct" ? `${guestSignIn}?auth-layer=direct` : guestSignIn
        const account = new URL("/settings/account", example.origin).href
        const denied = await page.request.get(account, { maxRedirects: 0 })
        expect(denied.status()).toBe(303)
        expect(denied.headers()["location"]).toBe("/auth/sign-in")
        await page.goto(signIn)
        const marker = page.locator(`meta[name="${publicNavigationMeta.name}"]`)
        expect(await marker.count()).toBe(kind === "routed" ? 1 : 0)
        const email = page.getByLabel("Username", { exact: true })
        const password = page.getByLabel("Password", { exact: true })
        const submit = page.getByRole("button", {
          name: "Sign In",
          exact: true
        })
        await page
          .locator('[data-slot="input-group-addon"]')
          .click({ position: { x: 1, y: 1 } })
        expect(
          await password.evaluate((field) => field === document.activeElement)
        ).toBe(true)
        await submit.click()
        expect(
          await email.evaluate((field) => field === document.activeElement)
        ).toBe(true)
        expect(await page.getByRole("alert").count()).toBe(0)
        await email.fill("invalid@")
        const invalidEmail = page.getByText(
          "Please enter a valid email address",
          { exact: true }
        )
        await invalidEmail.waitFor({ timeout: 4000 })
        await password.focus()
        expect(await invalidEmail.isVisible()).toBe(true)
        await email.fill(fixture.email)
        await invalidEmail.waitFor({ state: "hidden" })
        await submit.click()
        expect(
          await password.evaluate((field) => field === document.activeElement)
        ).toBe(true)
        await password.fill("x")
        const shortPassword = page.getByText("Must be at least 8 characters", {
          exact: true
        })
        await shortPassword.waitFor({ timeout: 4000 })
        await password.fill("incorrect-synthetic-password")
        await shortPassword.waitFor({ state: "hidden" })
        await page.getByRole("button", { name: "Show password" }).click()
        expect(await password.getAttribute("type")).toBe("text")
        await page.getByRole("button", { name: "Hide password" }).click()
        expect(await password.getAttribute("type")).toBe("password")
        const posts: string[] = []
        page.on("request", (request) => {
          const path = new URL(request.url()).pathname
          if (
            request.method() === "POST" &&
            path.startsWith("/api/auth/sign-in/")
          )
            posts.push(path)
        })
        await email.fill("invalid@")
        await submit.click()
        expect(await invalidEmail.isVisible()).toBe(true)
        expect(await submit.isEnabled()).toBe(true)
        expect(posts).toStrictEqual([])
        await email.fill(fixture.email)
        const rejected = page.waitForResponse((response) =>
          response.url().endsWith("/api/auth/sign-in/email")
        )
        await page.getByRole("button", { name: "Sign In", exact: true }).click()
        expect((await rejected).status()).toBe(401)
        const rejection = page.getByRole("alert")
        await rejection.waitFor()
        expect
          .soft(await rejection.textContent())
          .toBe("Invalid email or password")
        expect(page.url()).toBe(signIn)
        expect(
          (await page.request.get(account, { maxRedirects: 0 })).status()
        ).toBe(303)
        await email.fill("fixture.account")
        const usernameRejected = page.waitForResponse((response) =>
          response.url().endsWith("/api/auth/sign-in/username")
        )
        await submit.click()
        expect((await usernameRejected).status()).toBe(401)
        await rejection.waitFor()
        expect
          .soft(await rejection.textContent())
          .toBe("Invalid username or password")
        expect(page.url()).toBe(signIn)
        expect(
          (await page.request.get(account, { maxRedirects: 0 })).status()
        ).toBe(303)
        await email.fill(fixture.email)
        await password.fill(fixture.password)
        await page.getByRole("button", { name: "Sign In", exact: true }).click()
        await page.waitForURL(account)
        await page
          .getByRole("heading", { name: "Account", exact: true })
          .waitFor()
        expect((await page.reload())?.status()).toBe(200)
        await page
          .getByRole("heading", { name: "Account", exact: true })
          .waitFor()
        expect(page.url()).toBe(account)
        expect(errors).toStrictEqual([])
        expect(inspectorActivity).toStrictEqual([])
        expect(posts).toStrictEqual([
          "/api/auth/sign-in/email",
          "/api/auth/sign-in/username",
          "/api/auth/sign-in/email"
        ])
        const freshPage = await browser.newPage()
        await freshPage.goto(account)
        expect(freshPage.url()).toBe(guestSignIn)
      } finally {
        await browser.close()
      }
    } finally {
      await example.close()
    }
  },
  30_000
)

it("shows the real example composition without activating unsupported actions", async () => {
  const example = await startExample({ port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      // Decorated URLs keep the server document and its legacy placeholders.
      const signIn = new URL("/auth/sign-in?view=document", example.origin).href
      await page.goto(signIn)
      const email = page.getByLabel("Username", { exact: true })
      await email.fill(fixture.email)
      await page.getByLabel("Password", { exact: true }).fill(fixture.password)
      const card = page.locator('[data-slot="card"]')
      const actions = card.getByRole("button").or(card.getByRole("link"))
      expect
        .soft(await actions.allTextContents())
        .toEqual([
          "",
          "Sign In",
          "Continue with Magic Link",
          "Continue with Email Code",
          "Continue with Passkey",
          "Continue with GitHub",
          "Forgot password?",
          "Sign Up"
        ])
      expect
        .soft(await card.getByRole("checkbox", { name: "Remember me" }).count())
        .toBe(0)
      expect(await email.getAttribute("type")).toBe("text")
      expect(await email.getAttribute("required")).not.toBeNull()

      const header = page.getByRole("banner")
      const placeholders = [
        header.getByRole("button", { name: "Organization" }),
        ...Array.map(
          ["Magic Link", "Email Code", "Passkey", "GitHub"],
          (method) =>
            card.getByRole("button", { name: `Continue with ${method}` })
        ),
        card.getByRole("link", { name: "Forgot password?" }),
        card.getByRole("link", { name: "Sign Up" })
      ]
      await page.evaluate(() => {
        document.addEventListener(
          "submit",
          (event) => {
            document.body.dataset["submitted"] = "true"
            event.preventDefault()
          },
          { capture: true }
        )
      })
      const requests: string[] = []
      page.on("request", (request) => requests.push(request.method()))
      for (const placeholder of placeholders) {
        expect(await placeholder.count()).toBe(1)
        expect(await placeholder.isVisible()).toBe(true)
        expect(await placeholder.isDisabled()).toBe(true)
        expect(await placeholder.getAttribute("href")).toBeNull()
        expect(await placeholder.getAttribute("tabindex")).toBe("-1")
        const isLink = (await placeholder.getAttribute("role")) === "link"
        expect(await placeholder.getAttribute("type")).toBe(
          isLink ? null : "button"
        )
        await placeholder.dispatchEvent("click")
      }
      expect(
        await page.locator("body").getAttribute("data-submitted")
      ).toBeNull()
      expect(await page.getByRole("menu").count()).toBe(0)
      const account = header.getByRole("button", {
        name: "Account",
        exact: true
      })
      expect(await account.isEnabled()).toBe(true)
      await account.click()
      await page
        .getByRole("menuitem", { name: "Sign Up", exact: true })
        .waitFor()
      await page.keyboard.press("Escape")
      expect(await account.getAttribute("aria-expanded")).toBe("false")
      expect(page.url()).toBe(signIn)
      expect(requests).toStrictEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await example.close()
  }
}, 30_000)

it("preserves the default and Storybook preview without the example layout", () =>
  expect(
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const rememberMe = HtmlLocator.role("checkbox")
          const github = HtmlLocator.role("button", {
            name: "Continue with GitHub"
          })
          const scene = yield* HtmlScene.make(SignIn, {})
          scene.expect(rememberMe).toBeAbsent().expect(github).toBeAbsent()

          const play = yield* HtmlPlay.make(SignIn, {
            previewLayout: true,
            rememberMe: true
          })
          yield* play.expect(github).toExist()
          yield* play.expect(Locator.text("Remember me")).toExist()
          yield* play
            .expect(
              HtmlLocator.role("button", { name: "Continue with Google" })
            )
            .toExist()
          yield* play
            .expect(
              HtmlLocator.role("button", { name: "Continue with Passkey" })
            )
            .toBeAbsent()
          yield* play.expect(rememberMe).toBeChecked(false)
          yield* play.click(rememberMe)
          yield* play.expect(rememberMe).toBeChecked()
        })
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            TestHost.layer(),
            SignInEmail.toLayer(() => Effect.die("Unexpected sign-in"))
          )
        )
      )
    )
  ).resolves.toBeUndefined())

it("matches the real Nova shell, mobile gutter, and dark palette", async () => {
  const example = await startExample({ port: 0, database: "fixture" })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        viewport: { width: 375, height: 812 },
        colorScheme: "dark"
      })
      await page.goto(new URL("/auth/sign-in", example.origin).href)
      const card = page.locator('[data-slot="card"]')
      await card.waitFor()
      expect(
        await card.evaluate((element) => ({
          width: element.getBoundingClientRect().width,
          background: getComputedStyle(element).backgroundColor,
          pageBackground: getComputedStyle(document.body).backgroundColor,
          mode: document.documentElement.dataset["mode"]
        }))
      ).toStrictEqual({
        width: 343,
        background: "oklch(0.205 0 0)",
        pageBackground: "oklch(0.145 0 0)",
        mode: "dark"
      })
      const header = page.getByRole("banner")
      expect(
        await header.getByText("BETTER-AUTH. UI", { exact: true }).isVisible()
      ).toBe(true)
      const [cardBox, headerBox] = await Promise.all([
        card.boundingBox(),
        header.boundingBox()
      ])
      expect(cardBox).not.toBeNull()
      expect(headerBox).not.toBeNull()
      if (!cardBox || !headerBox)
        throw new Error("Expected visible header and card")
      expect(headerBox.height).toBe(75)
      expect(
        Math.abs(cardBox.y + cardBox.height / 2 - (812 + headerBox.height) / 2)
      ).toBeLessThan(1)
    } finally {
      await browser.close()
    }
  } finally {
    await example.close()
  }
})
