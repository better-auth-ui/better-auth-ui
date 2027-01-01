import { readFile } from "node:fs/promises"
import { Schema } from "effect"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture, startExample } from "../server/example"
import { disposablePhoneNumber } from "../server/fixture-phone-number"

async function openAccount(changePhoneNumber?: boolean) {
  let code = ""
  const app = await startExample({
    database: "fixture",
    port: 0,
    enableAccountSettings: true,
    renderAccountDocument: () =>
      readFile(new URL("../dist/index.html", import.meta.url), "utf8"),
    ...(changePhoneNumber !== undefined && {
      phoneNumberOptions: {
        changePhoneNumber,
        capture: (delivery) => {
          code = delivery.code
        }
      }
    })
  })
  onTestFinished(app.close)
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ baseURL: app.origin })
  page.setDefaultTimeout(5000)
  const post = async (path: string, data: object) => {
    expect(
      (
        await page.request.post(`/api/auth/${path}`, {
          data,
          headers: { Origin: app.origin }
        })
      ).status()
    ).toBe(200)
  }
  const login = {
    email: "mobileowner@example.test",
    password: fixture.password
  }
  await post("sign-up/email", {
    ...login,
    username: "mobileowner",
    name: "Mobile Owner"
  })
  await page.goto("/settings/account")
  await page.getByRole("textbox", { name: "Name", exact: true }).waitFor()
  const form = page.getByRole("form", {
    name: "Change phone number",
    exact: true
  })
  return {
    page,
    form,
    code: () => code,
    reauthenticate: async () => {
      await post("sign-out", {})
      await post("sign-in/email", login)
      await page.reload()
    }
  }
}

it.each([undefined, false])(
  "omits account phone actions unless opted in (%s)",
  async (enabled) => {
    const { page, form } = await openAccount(enabled)
    expect(await form.count()).toBe(0)
    expect(
      await page
        .getByRole("button", { name: /(?:update|remove) phone number/iu })
        .count()
    ).toBe(0)
  }
)

it("changes only the authenticated account's verified phone on the account page", async () => {
  const { page, form, code, reauthenticate } = await openAccount(true)
  const field = form.getByLabel("Phone number", { exact: true })
  const send = async (number: string) => {
    await field.fill(number.slice(2))
    await form.getByRole("button", { name: "Update phone number" }).click()
    await form.locator('input[inputmode="numeric"]').first().waitFor()
  }
  const verify = async (value: string) => {
    expect(/^\d{6}$/u.test(value)).toBe(true)
    const digits = form.locator('input[inputmode="numeric"]')
    for (let i = 0; i < value.length; i++) {
      await digits.nth(i).focus()
      await page.keyboard.insertText(value.charAt(i))
    }
    await form.getByRole("button", { name: "Verify code" }).click()
  }
  const isOwnerSession = Schema.is(
    Schema.Struct({
      session: Schema.Struct({ userId: Schema.NonEmptyString }),
      user: Schema.Struct({
        id: Schema.NonEmptyString,
        phoneNumber: Schema.NullOr(Schema.String),
        phoneNumberVerified: Schema.NullOr(Schema.Boolean)
      })
    })
  )
  const current = async () => {
    const data: unknown = await (
      await page.request.get(
        "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"
      )
    ).json()
    if (!isOwnerSession(data) || data.user.id !== data.session.userId)
      throw new Error("Expected a live owner session")
    const { id, phoneNumber, phoneNumberVerified } = data.user
    return { id, phoneNumber, phoneNumberVerified }
  }
  const { id } = await current()
  const replacement = "+12025550102"
  await send(disposablePhoneNumber)
  await verify(code())
  const updated = form
    .getByRole("status")
    .filter({ hasText: "Phone number updated" })
  await updated.waitFor()
  await send(replacement)
  await verify(code() === "000000" ? "111111" : "000000")
  await form.getByRole("alert").waitFor()
  expect(await current()).toStrictEqual({
    id,
    phoneNumber: disposablePhoneNumber,
    phoneNumberVerified: true
  })
  await verify(code())
  await updated.waitFor()
  await reauthenticate()
  expect(await current()).toStrictEqual({
    id,
    phoneNumber: replacement,
    phoneNumberVerified: true
  })
  await expect
    .poll(async () =>
      (await field.inputValue())
        .replaceAll(/\D/gu, "")
        .endsWith(replacement.slice(2))
    )
    .toBe(true)
  await form.getByRole("button", { name: "Remove phone number" }).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove phone number" })
    .click()
  await form
    .getByRole("status")
    .filter({ hasText: "Phone number removed" })
    .waitFor()
  await page.reload()
  await field.waitFor()
  expect(await field.inputValue()).toBe("")
  expect(await current()).toStrictEqual({
    id,
    phoneNumber: null,
    phoneNumberVerified: false
  })
}, 30_000)
