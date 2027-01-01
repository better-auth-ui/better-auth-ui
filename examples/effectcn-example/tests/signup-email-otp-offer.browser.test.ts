import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

it("enforces the disposable department field at the provider", async () => {
  const app = await startExample({
    port: 0,
    database: "fixture",
    requiredSignupDepartment: true,
    usernameOptions: false,
    emailOtpEntry: {
      requireEmailVerification: true,
      overrideDefaultEmailVerification: true,
      sendVerificationOnSignUp: false,
      receive: () => {
        throw new Error("Unexpected delivery")
      }
    }
  })
  try {
    const email = "department-field@example.test"
    const submit = (department?: string) =>
      fetch(`${app.origin}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: app.origin },
        body: JSON.stringify({
          name: "Applicant",
          email,
          password: "fixture-only",
          department
        })
      })
    expect((await submit()).status).toBe(400)
    expect(app.readSignupDepartment?.(email)).toBeUndefined()
    for (const department of ["Library", "Archives"]) {
      const response = await submit(department)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        token: null,
        user: { email, emailVerified: false }
      })
      expect(response.headers.has("Set-Cookie")).toBe(false)
      expect(app.readSignupDepartment?.(email)).toBe("Library")
    }
  } finally {
    await app.close()
  }
})

it.each([
  ["/auth/sign-up", true, false],
  ["/auth/sign-up?view=document", true, false],
  ["/auth/sign-up", false, false],
  ["/auth/sign-up?view=document", false, false],
  ["/auth/sign-up", true, true],
  ["/auth/sign-up?view=document", true, true],
  ["/auth/sign-up", false, true],
  ["/auth/sign-up?view=document", false, true]
] as const)(
  "hands fresh and duplicate SQLite signup from %s (username=%s, department=%s) to the same manual entry",
  async (entry, withUsername, department) => {
    let deliveries = 0
    const app = await startExample({
      port: 0,
      database: "fixture",
      requiredSignupDepartment: department,
      usernameOptions: withUsername ? { isUsernameAvailable: false } : false,
      emailOtpEntry: {
        signIn: false,
        requireEmailVerification: true,
        overrideDefaultEmailVerification: true,
        sendVerificationOnSignUp: false,
        receive: () => {
          deliveries++
        }
      }
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const email = "manual-offer@example.test"
        const views: string[] = []
        for (const username of ["manualfresh", "manualduplicate"]) {
          const context = await browser.newContext()
          try {
            const page = await context.newPage()
            const posts: string[] = []
            page.on("request", (req) => {
              const path = new URL(req.url()).pathname
              if (req.method() === "POST" && path.startsWith("/api/auth/"))
                posts.push(path)
            })
            await page.goto(app.origin + entry)
            await page.getByLabel("Name", { exact: true }).fill("Disposable")
            await page.getByLabel("Email", { exact: true }).fill(email)
            const input = page.getByLabel("Username", { exact: true })
            if (withUsername) await input.fill(username)
            expect(await input.count()).toBe(withUsername ? 1 : 0)
            await page
              .getByLabel("Password", { exact: true })
              .fill("only-for-fixture")
            const submit = page.getByRole("button", {
              name: "Sign Up",
              exact: true
            })
            const departmentInput = page.getByLabel("Department", {
              exact: true
            })
            expect(await departmentInput.count()).toBe(department ? 1 : 0)
            if (department) await submit.click()
            expect(
              await departmentInput.evaluateAll((elements) =>
                elements.map(
                  (el) => (el as HTMLInputElement).validity.valueMissing
                )
              )
            ).toStrictEqual(department ? [true] : [])
            expect(posts).toStrictEqual([])
            if (department)
              await departmentInput.fill(
                username === "manualfresh" ? "Library" : "Archives"
              )
            await submit.click()
            await page.waitForURL(`${app.origin}/auth/verify-email`)
            const send = page.getByRole("button", {
              name: "Send code",
              exact: true
            })
            await send.waitFor()
            expect(await send.isEnabled()).toBe(true)
            expect(
              await page.getByLabel("Email", { exact: true }).inputValue()
            ).toBe(email)
            expect(
              await page.locator('input[inputmode="numeric"]').count()
            ).toBe(0)
            expect(posts).toStrictEqual(["/api/auth/sign-up/email"])
            expect(deliveries).toBe(0)
            expect(app.readSignupDepartment?.(email)).toBe(
              department ? "Library" : undefined
            )
            views.push(await page.locator("#app").innerText())
            const session = await context.request.get(
              `${app.origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`
            )
            expect(session.status()).toBe(200)
            expect(await session.json()).toBeNull()
          } finally {
            await context.close()
          }
        }
        expect(views[1]).toBe(views[0])
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  30_000
)
