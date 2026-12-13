import { chromium } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const username = "fixture.account"
const routed = "/auth/sign-in"
const direct = "/auth/sign-in?view=document"

it.each([
  { entry: direct, enabled: false },
  { entry: direct, enabled: true },
  { entry: "/auth/sign-up", enabled: false },
  { entry: "/auth/sign-up", enabled: true }
])(
  "honors root username opt-in ($enabled) from $entry",
  async ({ entry, enabled }) => {
    const app = await startExample({
      port: 0,
      database: "fixture",
      ...(!enabled && { usernameOptions: false as const })
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        expect((await page.goto(app.origin + entry))?.status()).toBe(200)
        const followRoutedSignIn = async () => {
          const document = await page.evaluateHandle(() => window.document)
          await page.getByRole("link", { name: "Sign In", exact: true }).click()
          await page.waitForURL(app.origin + routed)
          expect(
            await document.evaluate((value) => value === window.document)
          ).toBe(true)
        }
        if (entry !== direct) await followRoutedSignIn()
        const form = page.getByRole("form", { name: "Sign In", exact: true })
        const identifier = form.getByRole("textbox", {
          name: /^(Email|Username)$/u
        })
        expect(await identifier.getAttribute("type")).toBe(
          enabled ? "text" : "email"
        )
        expect(await identifier.getAttribute("autocomplete")).toBe(
          enabled ? "username" : "email"
        )
        expect(
          await form
            .getByLabel(enabled ? "Username" : "Email", { exact: true })
            .count()
        ).toBe(1)
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  }
)

it.each(["/auth/sign-up", "/auth/sign-up?view=document"])(
  "registers without sending username when the UI plugin is absent at %s",
  async (entry) => {
    const app = await startExample({
      port: 0,
      database: "fixture",
      usernameOptions: false
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        expect((await page.goto(app.origin + entry))?.status()).toBe(200)
        const form = page.getByRole("form", { name: "Sign Up", exact: true })
        await form.getByLabel("Name", { exact: true }).fill("Synthetic member")
        expect(await form.getByLabel("Username", { exact: true }).count()).toBe(
          0
        )
        await form
          .getByLabel("Email", { exact: true })
          .fill("email-only@example.test")
        await form
          .getByLabel("Password", { exact: true })
          .fill("synthetic-password")
        const [response] = await Promise.all([
          page.waitForResponse(
            (r) => new URL(r.url()).pathname === "/api/auth/sign-up/email",
            { timeout: 4000 }
          ),
          form.getByRole("button", { name: "Sign Up", exact: true }).click()
        ])
        const submitted: unknown = response.request().postDataJSON()
        expect(submitted).not.toHaveProperty("username")
        expect(submitted).not.toHaveProperty("displayUsername")
        expect(response.ok()).toBe(true)
        await page.waitForURL(`${app.origin}/settings/account`, {
          timeout: 4000
        })
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  }
)

it.each([routed, direct])(
  "shows the Username or email field at %s",
  async (path) => {
    const app = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        expect((await page.goto(app.origin + path))?.status()).toBe(200)
        const form = page.getByRole("form", { name: "Sign In", exact: true })
        const field = form.getByRole("textbox", { name: /^(Email|Username)$/u })
        expect(await field.getAttribute("placeholder")).toBe(
          "Username or email"
        )
        expect(await field.getAttribute("type")).toBe("text")
        expect(await field.getAttribute("autocomplete")).toBe("username")
        expect(
          await form
            .getByRole("textbox", { name: "Username", exact: true })
            .count()
        ).toBe(1)
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  }
)

it.each([
  { path: routed, identity: username, field: "username", other: "email" },
  { path: routed, identity: fixture.email, field: "email", other: "username" },
  { path: direct, identity: username, field: "username", other: "email" },
  { path: direct, identity: fixture.email, field: "email", other: "username" }
] as const)(
  "signs in with $field at $path using one matching endpoint",
  async ({ path, identity, field, other }) => {
    const app = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        expect((await page.goto(app.origin + path))?.status()).toBe(200)
        const form = page.getByRole("form", { name: "Sign In", exact: true })
        await form
          .getByRole("textbox", { name: /^(Email|Username)$/u })
          .fill(`  ${identity}  `)
        await form
          .getByLabel("Password", { exact: true })
          .fill(fixture.password)
        const posts: string[] = []
        page.on("request", (request) => {
          const endpoint = new URL(request.url()).pathname
          if (
            request.method() === "POST" &&
            endpoint.startsWith("/api/auth/sign-in/")
          )
            posts.push(endpoint)
        })
        const endpoint = `/api/auth/sign-in/${field}`
        const [response] = await Promise.all([
          page.waitForResponse(
            (result) => new URL(result.url()).pathname === endpoint,
            { timeout: 4000 }
          ),
          form.getByRole("button", { name: "Sign In", exact: true }).click()
        ])
        expect(response.status()).toBe(200)
        const payload = response.request().postDataJSON() as globalThis.Record<
          string,
          unknown
        >
        expect(payload[field]).toBe(identity)
        expect(payload).not.toHaveProperty(other)
        expect(Object.is(payload["password"], fixture.password)).toBe(true)
        await page.waitForURL(`${app.origin}/settings/account`)
        expect(posts).toStrictEqual([endpoint])
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  }
)
