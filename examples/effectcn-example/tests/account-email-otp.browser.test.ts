import { Schema } from "effect"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const destination = "change-address@example.test"
const ownerSchema = Schema.Struct({
  user: Schema.Struct({
    id: Schema.NonEmptyString,
    email: Schema.String,
    emailVerified: Schema.Boolean
  }),
  session: Schema.Struct({
    id: Schema.NonEmptyString,
    userId: Schema.NonEmptyString
  })
})
async function freshOwner(page: Page, origin: string) {
  const response = await page.request.get(
    `${origin}/api/auth/get-session?disableCookieCache=true&disableRefresh=true`
  )
  const owner: unknown = await response.json()
  if (
    !response.ok() ||
    !Schema.is(ownerSchema)(owner) ||
    owner.session.userId !== owner.user.id
  )
    throw new Error("No matching fresh owner")
  return {
    id: owner.user.id,
    sessionId: owner.session.id,
    email: owner.user.email,
    verified: owner.user.emailVerified
  }
}

it.each([
  { verifyCurrentEmail: false, occupied: false },
  { verifyCurrentEmail: true, occupied: false },
  { verifyCurrentEmail: true, occupied: true }
])(
  "account email OTP: current proof=$verifyCurrentEmail, occupied=$occupied",
  async ({ verifyCurrentEmail, occupied }) => {
    let oldCode = ""
    let nextCode = ""
    const app = await startExample({
      port: 0,
      database: "fixture",
      enableAccountSettings: true,
      verifyCurrentEmail,
      emailOtpEntry: {
        signIn: false,
        receive({ type, email, otp }) {
          if (type === "email-verification" && email === fixture.email)
            oldCode = otp
        }
      },
      captureAccountEmailChangeOtp({ code }) {
        nextCode = code
      }
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(4000)
        const { origin } = app
        const post = (path: string, data: object) =>
          page.request.post(origin + path, {
            headers: { Origin: origin },
            data
          })
        const occupyDestination = async () => {
          expect(
            (
              await post("/api/auth/sign-up/email", {
                name: "Occupied",
                username: "occupied.account",
                email: destination,
                password: crypto.randomUUID()
              })
            ).ok()
          ).toBe(true)
          expect((await post("/api/auth/sign-out", {})).ok()).toBe(true)
        }
        if (occupied) await occupyDestination()
        expect(
          (
            await post("/api/auth/sign-in/email", {
              email: fixture.email,
              password: fixture.password
            })
          ).ok()
        ).toBe(true)
        const verifyOwner = async () => {
          const email = fixture.email
          expect(
            (
              await post("/api/auth/email-otp/send-verification-otp", {
                email,
                type: "email-verification"
              })
            ).status()
          ).toBe(200)
          expect(oldCode).toHaveLength(6)
          expect(
            (
              await post("/api/auth/email-otp/verify-email", {
                email,
                otp: oldCode
              })
            ).status()
          ).toBe(200)
          oldCode = ""
        }
        if (verifyCurrentEmail && !(await freshOwner(page, origin)).verified)
          await verifyOwner()
        const before = await freshOwner(page, origin)
        expect(before.verified || !verifyCurrentEmail).toBe(true)
        await page.goto(`${origin}/settings/account`)
        const options = await page
          .locator("#app")
          .getAttribute("data-email-otp-options")
        expect(JSON.parse(options ?? "null")).toMatchObject({
          changeEmail: true,
          verifyCurrentEmail
        })
        const form = page.getByRole("form", {
          name: "Change email",
          exact: true
        })
        const address = form.locator('input[name="email"]')
        await address.waitFor()
        expect(await form.count()).toBe(1)
        await address.fill(destination)
        const update = form.getByRole("button", {
          name: "Update email",
          exact: true
        })
        const requestCurrentCode = async () => {
          const [currentDelivery] = await Promise.all([
            page.waitForResponse(
              (response) =>
                response.url() ===
                  `${origin}/api/auth/email-otp/send-verification-otp` &&
                response.request().method() === "POST"
            ),
            update.click()
          ])
          expect(currentDelivery.status()).toBe(200)
          expect(await freshOwner(page, origin)).toStrictEqual(before)
        }
        if (verifyCurrentEmail) await requestCurrentCode()
        else await update.click()
        const verify = form.getByRole("button", {
          name: "Verify code",
          exact: true
        })
        const confirmCurrentEmail = async () => {
          const old = form.getByLabel("Confirm your current email")
          await old.waitFor()
          expect(oldCode).toHaveLength(6)
          await old.fill(oldCode === "000000" ? "111111" : "000000")
          await verify.click()
          await form.getByRole("alert").waitFor()
          expect(nextCode).toHaveLength(0)
          expect(await freshOwner(page, origin)).toStrictEqual(before)
          await old.fill(oldCode)
          await verify.click()
        }
        if (verifyCurrentEmail) await confirmCurrentEmail()
        const next = form.getByLabel("Confirm your new email")
        await next.waitFor()
        expect(await freshOwner(page, origin)).toStrictEqual(before)
        expect(nextCode).toHaveLength(occupied ? 0 : 6)
        await next.fill(nextCode === "000000" ? "111111" : "000000")
        await verify.click()
        await form.getByRole("alert").waitFor()
        expect(await freshOwner(page, origin)).toStrictEqual(before)
        if (!occupied) {
          await next.fill(nextCode)
          await Promise.all([page.waitForEvent("load"), verify.click()])
        }
        await page.reload()
        const expected = occupied ? fixture.email : destination
        await expect.poll(() => address.inputValue()).toBe(expected)
        expect(await freshOwner(page, origin)).toStrictEqual({
          ...before,
          email: expected,
          verified: true
        })
      } finally {
        await browser.close()
      }
    } finally {
      await app.close()
    }
  },
  30_000
)
