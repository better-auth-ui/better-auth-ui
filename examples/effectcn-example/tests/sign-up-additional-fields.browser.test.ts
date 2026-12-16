import { Array } from "effect"
import { localization } from "@better-auth-ui/effect-ui"
import { type Page, chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"
import {
  account,
  directSignUp,
  session,
  sessionPath,
  signIn,
  signInPost,
  signUp,
  signUpPost
} from "./fixtures/additional-fields/paths"
import { startAdditionalFieldsFixture } from "./fixtures/additional-fields/server"

const optIn = () => startAdditionalFieldsFixture(true)
const optOut = () => startAdditionalFieldsFixture(false)

const startShippedExample = () => startExample({ port: 0, database: "fixture" })

// An old caller may still pass this option; it must have no runtime effect.
const formerDemoOptions = {
  port: 0,
  database: "fixture",
  enableSignUpAdditionalFields: true
} as const
const password = "local-test-password"
const name = "Local registration"
const ordinaryFields = ["name", "email", "username", "password"]
const notice = "Could not confirm sign-up."

type BrowserServer = { origin: string; close: () => Promise<void> }

async function withBrowser<T extends BrowserServer>(
  start: () => Promise<T>,
  run: (
    newPage: () => Promise<Page>,
    origin: string,
    server: T
  ) => Promise<void>
) {
  const example = await start()
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    const pageErrors: string[] = []
    try {
      await run(
        async () => {
          const page = await browser.newPage()
          page.on("pageerror", (error) => pageErrors.push(error.message))
          page.setDefaultTimeout(5000)
          await page
            .context()
            .route("**/*", (route) =>
              new URL(route.request().url()).origin === example.origin
                ? route.fallback()
                : route.abort()
            )
          return page
        },
        example.origin,
        example
      )
      expect(pageErrors).toStrictEqual([])
    } catch (cause) {
      if (Array.isReadonlyArrayNonEmpty(pageErrors)) {
        throw new Error(`Browser errors: ${pageErrors.join("; ")}`, { cause })
      }

      throw cause
    } finally {
      await browser.close()
    }
  } finally {
    await example.close()
  }
}

const formFor = (page: Page) =>
  page.getByRole("form", { name: "Sign Up", exact: true })

const field = (page: Page, label: string) =>
  formFor(page).getByLabel(label, { exact: true })

const submit = (page: Page) =>
  formFor(page).getByRole("button", { name: "Sign Up", exact: true })

async function fillRegistration(page: Page, username: string) {
  await field(page, "Name").fill(name)
  await field(page, "Email").fill(`${username}@example.test`)
  await field(page, "Username").fill(username)
  await field(page, "Password").fill(password)
}

function trackPosts(page: Page) {
  const paths: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST") paths.push(new URL(request.url()).pathname)
  })
  return paths
}

const inputNames = (page: Page) =>
  formFor(page)
    .locator("input")
    .evaluateAll((inputs) => inputs.map((input) => input.getAttribute("name")))

async function expectAnonymous(page: Page, origin: string) {
  expect(await page.context().cookies()).toStrictEqual([])
  const liveSession = await page.request.get(`${origin}${session}`)
  expect(liveSession.status()).toBe(200)
  expect(Object.is(await liveSession.json(), null)).toBe(true)
  const protectedPage = await page.request.get(`${origin}${account}`, {
    maxRedirects: 0
  })
  expect(protectedPage.status()).toBe(303)
  expect(protectedPage.headers()["location"]).toBe(signIn)
  expect(protectedPage.headers()["cache-control"]).toBe("no-store")
}

it.each([
  {
    mount: "routed",
    checked: true,
    themeLabel: "Ocean",
    alias: "Routed alias"
  },
  { mount: "direct", checked: false, themeLabel: "Forest", alias: null }
])(
  "persists the $mount fields through a fresh Username sign-in ($checked)",
  async ({ mount, checked, themeLabel, alias }) =>
    withBrowser(optIn, async (newPage, origin, { database }) => {
      const username = `registration.${mount}`
      const page = await newPage()
      const documents: string[] = []
      const confirmations: string[] = []
      page.on("request", (request) => {
        const url = new URL(request.url())
        if (request.resourceType() === "document") documents.push(url.pathname)
        if (url.pathname === sessionPath) confirmations.push(url.search)
      })
      const posts = trackPosts(page)
      const start = mount === "routed" ? signIn : directSignUp
      const initialDocument = await page.goto(`${origin}${start}`)
      expect(initialDocument?.status()).toBe(200)
      expect(initialDocument?.headers()["cache-control"]).toBe("no-store")
      if (mount === "routed") {
        await page
          .getByRole("main")
          .getByRole("link", { name: "Sign Up", exact: true })
          .click()
        await page.waitForURL(`${origin}${signUp}`)
      }
      await formFor(page).waitFor()
      expect(await inputNames(page)).toStrictEqual([
        "name",
        "email",
        "username",
        "themeLabel",
        "alias",
        "password",
        "showWelcome"
      ])
      expect(documents).toStrictEqual([new URL(start, origin).pathname])

      const text = formFor(page).getByRole("textbox", {
        name: "Theme label",
        exact: true
      })
      const checkbox = formFor(page).getByRole("checkbox", {
        name: "Show welcome",
        exact: true
      })
      for (const [control, orientation] of [
        [text, "vertical"],
        [checkbox, "horizontal"]
      ] as const) {
        expect(
          await control.evaluate(
            (node) =>
              node.closest<HTMLElement>('[data-slot="field"]')?.dataset[
                "orientation"
              ]
          )
        ).toBe(orientation)
      }
      await fillRegistration(page, username)
      expect(await checkbox.isChecked()).toBe(false)
      await checkbox.setChecked(checked)
      expect(
        await text.evaluate(
          (node: HTMLInputElement) => node.validity.valueMissing
        )
      ).toBe(true)
      await submit(page).click()
      expect(
        await text.evaluate((node) => node === document.activeElement)
      ).toBe(true)
      expect(posts).toStrictEqual([])
      await expectAnonymous(page, origin)
      expect(
        database.prepare('SELECT count(*) AS count FROM "user"').get()?.[
          "count"
        ]
      ).toBe(0)

      await text.fill(themeLabel)
      const aliasInput = field(page, "Public alias")
      expect(await aliasInput.inputValue()).toBe("Initial alias")
      await aliasInput.fill(alias ?? "")
      const allowWrite = Promise.withResolvers<undefined>()
      const payloads: unknown[] = []
      await page.route(`${origin}${signUpPost}`, async (route) => {
        const {
          themeLabel: submittedTheme,
          alias: submittedAlias,
          showWelcome
        } = route.request().postDataJSON() as globalThis.Record<string, unknown>
        payloads.push({
          themeLabel: submittedTheme,
          alias: submittedAlias,
          showWelcome
        })
        await allowWrite.promise
        await route.continue()
      })
      const written = page.waitForResponse(
        (response) =>
          response.url() === `${origin}${signUpPost}` &&
          response.request().method() === "POST"
      )
      try {
        await submit(page).click()
        await expect.poll(() => payloads.length).toBe(1)
        expect(await submit(page).isDisabled()).toBe(true)
        expect(await text.isDisabled()).toBe(true)
        expect(await aliasInput.isDisabled()).toBe(true)
        expect(await checkbox.isDisabled()).toBe(true)
        await formFor(page).dispatchEvent("submit", {
          bubbles: true,
          cancelable: true
        })
        expect(posts).toStrictEqual([signUpPost])
      } finally {
        allowWrite.resolve(undefined)
      }
      const response = await written
      expect(response.status()).toBe(200)
      expect(response.headers()["cache-control"]).toBe("no-store")
      await page.waitForURL(`${origin}${account}`)
      await page
        .getByRole("heading", { name: "Account", exact: true })
        .waitFor()
      expect(payloads).toStrictEqual([
        { themeLabel, alias, showWelcome: checked }
      ])
      expect(posts).toStrictEqual([signUpPost])
      expect(documents).toStrictEqual([
        new URL(start, origin).pathname,
        account
      ])
      const persisted = database
        .prepare(
          'SELECT themeLabel, alias, showWelcome FROM "user" WHERE username = ?'
        )
        .get(username)
      expect(persisted).toBeDefined()
      // node:sqlite returns null-prototype rows; compare all columns as a plain object.
      expect({ ...persisted }).toStrictEqual({
        themeLabel,
        alias,
        showWelcome: checked ? 1 : 0
      })
      expect(confirmations).toHaveLength(1)
      const confirmationQuery = new URLSearchParams(confirmations[0])
      expect(confirmationQuery.get("disableCookieCache")).toBe("true")
      expect(confirmationQuery.get("disableRefresh")).toBe("true")
      const signupSession = await page.request.get(`${origin}${session}`)
      expect(signupSession.status()).toBe(200)
      const registered = (await signupSession.json()) as {
        user?: { id?: string }
      }
      expect(globalThis.Boolean(registered.user?.id)).toBe(true)
      await page.context().close()

      // A new cookie jar must sign in before making the persistence read.
      const fresh = await newPage()
      await expectAnonymous(fresh, origin)
      const freshPosts = trackPosts(fresh)
      expect((await fresh.goto(`${origin}${signIn}`))?.status()).toBe(200)
      const login = fresh.getByRole("form", { name: "Sign In", exact: true })
      await login
        .getByRole("textbox", { name: "Username", exact: true })
        .fill(username)
      await login.getByLabel("Password", { exact: true }).fill(password)
      await login.getByRole("button", { name: "Sign In", exact: true }).click()
      await fresh.waitForURL(`${origin}${account}`)
      const uncached = await fresh.request.get(`${origin}${session}`)
      expect(uncached.status()).toBe(200)
      const { user, session: live } = (await uncached.json()) as {
        user?: {
          id: string
          email: string
          username: string
          themeLabel: string
          alias: string | null
          showWelcome: boolean
          emailVerified: boolean
        }
        session?: { userId: string }
      }
      expect(user).toMatchObject({
        id: registered.user?.id,
        email: `${username}@example.test`,
        username,
        themeLabel,
        alias,
        showWelcome: checked,
        emailVerified: false
      })
      expect(live?.userId).toBe(user?.id)
      expect(freshPosts).toStrictEqual([signInPost])
    }),
  25_000
)

it.each([
  { name: "shipped default", start: startShippedExample, hasHome: true },
  {
    name: "shipped former local opt-in",
    start: () => startExample(formerDemoOptions),
    hasHome: true
  },
  { name: "test harness opt-out", start: optOut, hasHome: false }
])(
  "keeps HTML, forms and server responses field-free: $name",
  async ({ start, hasHome }) =>
    withBrowser<BrowserServer>(start, async (newPage, origin) => {
      const page = await newPage()
      const paths = hasHome
        ? ["/", signIn, signUp, directSignUp]
        : [signIn, signUp, directSignUp]
      for (const path of paths) {
        const document = await page.goto(`${origin}${path}`)
        expect(document?.status()).toBe(200)
        expect(await document?.text()).not.toContain(
          "effect-ui-fixture-sign-up-fields"
        )
        if (!path.startsWith(signUp)) continue
        await formFor(page).waitFor()
        expect(await inputNames(page)).toStrictEqual(ordinaryFields)
        expect(
          await field(page, "Username").getAttribute("required")
        ).not.toBeNull()
      }
      const username = "registration.baseline"
      const auth = await page.request.post(`${origin}${signUpPost}`, {
        headers: {
          Origin: origin
        },
        data: {
          name,
          email: `${username}@example.test`,
          username,
          password,
          themeLabel: "Ignored",
          alias: "Ignored",
          showWelcome: true
        }
      })
      expect(auth.status()).toBe(200)
      expect(auth.headers()["cache-control"]).toBe("no-store")
      const body = (await auth.json()) as { user?: object }
      expect(body.user).toBeTruthy()
      for (const key of ["themeLabel", "alias", "showWelcome"])
        expect(body.user).not.toHaveProperty(key)
      const live = await page.request.get(`${origin}${session}`)
      expect(live.status()).toBe(200)
      const { user } = (await live.json()) as { user?: object }
      expect(user).toMatchObject({ username })
      for (const key of ["themeLabel", "alias", "showWelcome"])
        expect(user).not.toHaveProperty(key)
    }),
  20_000
)

it.each([
  { mount: "routed", path: signUp },
  { mount: "direct", path: directSignUp }
])(
  "preserves exact password feedback and $mount general error presentation with fields enabled",
  async ({ mount, path }) =>
    withBrowser(optIn, async (newPage, origin) => {
      const page = await newPage()
      const posts = trackPosts(page)
      await page.route(`${origin}${signUpPost}`, (route) =>
        route.fulfill({
          status: 400,
          json: {
            code:
              posts.length === 1
                ? "PASSWORD_COMPROMISED"
                : "PASSWORD_COMPROMISED_OTHER"
          }
        })
      )
      expect((await page.goto(`${origin}${path}`))?.status()).toBe(200)
      await fillRegistration(page, `feedback.${mount}`)
      const text = field(page, "Theme label")
      await text.fill("Lagoon")
      const checkbox = field(page, "Show welcome")
      await checkbox.check()
      const passwordInput = field(page, "Password")
      const alert = formFor(page).getByRole("alert")
      const close = page.getByRole("button", { name: "Close", exact: true })
      await submit(page).click()
      await alert.waitFor()
      expect(await alert.textContent()).toBe(
        localization.auth.passwordCompromised
      )
      expect(await passwordInput.getAttribute("aria-invalid")).toBe("true")
      expect(await close.count()).toBe(0)
      await passwordInput.fill("local-edited-test-password")
      await alert.waitFor({ state: "detached" })
      expect(await passwordInput.getAttribute("aria-invalid")).toBeNull()
      expect(await text.inputValue()).toBe("Lagoon")
      expect(await checkbox.isChecked()).toBe(true)
      await submit(page).click()
      await alert.waitFor()
      expect(await alert.textContent()).toBe(notice)
      if (mount === "routed") {
        await page
          .getByRole("main")
          .getByRole("link", { name: "Sign In", exact: true })
          .click()
        await page.waitForURL(`${origin}${signIn}`)
        await page.goBack()
        await page.waitForURL(`${origin}${signUp}`)
        await formFor(page).waitFor()
      }
      expect(await text.inputValue()).toBe(mount === "routed" ? "" : "Lagoon")
      expect(await checkbox.isChecked()).toBe(mount !== "routed")
      expect(await close.count()).toBe(0)
      expect(page.url()).toBe(`${origin}${path}`)
      expect(await submit(page).isEnabled()).toBe(true)
      expect(posts).toStrictEqual([signUpPost, signUpPost])
      await expectAnonymous(page, origin)
    }),
  20_000
)
