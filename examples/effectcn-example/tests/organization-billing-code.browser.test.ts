import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import { chromium, type Response } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { OrganizationSnapshotSchema } from "../src/components/auth/organization/commands"
import { availablePort } from "./fixtures/account-settings-port"

const endpoint = "/api/auth/organization-settings"
const label = "Billing code"
const name = "Synthetic Studio"
const firstSlug = "synthetic-studio"
const createdCode = "DEMO-CREATE"
const retryCode = "DEMO-RETRY"
const editedCode = "DEMO-EDIT"
const isPost = (response: Response, path: string) =>
  response.request().method() === "POST" &&
  new URL(response.url()).pathname === path

it(
  "creates and retries with a code, then edits, reloads, and clears the scoped code",
  verifyBillingCode,
  30_000
)

async function verifyBillingCode() {
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-billing-code-browser-")
  )
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationBillingCode: "writable",
    organizationOptions: {
      modelFields: {
        organization: [
          { name: "billingCode", type: "string", label, defaultValue: null }
        ]
      }
    },
    viteCacheDir
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 }
      })
      const signup = await page.request.post(
        `${site.origin}/api/auth/sign-up/email`,
        {
          headers: { Origin: site.origin },
          data: {
            name: "Synthetic fixture owner",
            username: "fixture.codeowner",
            email: "fixture-codeowner@example.test",
            password: fixture.password
          }
        }
      )
      expect(signup.status()).toBe(200)
      await page.goto(`${site.origin}/settings/organizations`)
      await page.getByRole("heading", { name: "No organizations" }).waitFor()

      const dialog = page.getByRole("dialog", { name: "Create organization" })
      const code = dialog.getByRole("textbox", { name: label })
      const submit = dialog.getByRole("button", { name: "Create organization" })
      const organizationName = dialog.getByRole("textbox", {
        name: "Name",
        exact: true
      })
      await page
        .getByRole("button", { name: "Create organization", exact: true })
        .last()
        .click()
      await code.waitFor()
      expect(await code.inputValue()).toBe("")
      await organizationName.fill(name)
      await code.fill(createdCode)
      const created = page.waitForResponse((response) =>
        isPost(response, endpoint)
      )
      await submit.click()
      const createdResponse = await created
      expect(createdResponse.status()).toBe(200)
      expect(createdResponse.request().postDataJSON()).toStrictEqual({
        action: "create",
        name,
        slug: firstSlug,
        billingCode: createdCode
      })
      const createdPayload: unknown = await createdResponse.json()
      const {
        organizations: [first]
      } = Schema.decodeUnknownSync(OrganizationSnapshotSchema)(createdPayload)
      if (!first) throw new Error("Missing created organization")
      expect(createdPayload).toStrictEqual({
        organizations: [{ id: first.id, name, slug: firstSlug }],
        activeOrganizationId: first.id
      })
      await dialog.waitFor({ state: "hidden" })

      await page
        .getByRole("button", { name: `Switch organization: ${name}` })
        .press("ArrowDown")
      await page
        .getByRole("menuitem", { name: "Create organization", exact: true })
        .press("Enter")
      await organizationName.fill(name)
      expect(
        await dialog.getByRole("textbox", { name: "Slug", exact: true }).count()
      ).toBe(0)
      await code.fill(retryCode)
      const conflict = page.waitForResponse(
        (response) => isPost(response, endpoint) && response.status() === 409
      )
      const retried = page.waitForResponse(
        (response) => isPost(response, endpoint) && response.status() === 200
      )
      await submit.click()
      expect((await conflict).request().postDataJSON()).toStrictEqual({
        action: "create",
        name,
        slug: firstSlug,
        billingCode: retryCode
      })
      const retriedResponse = await retried
      const retriedPayload: unknown = await retriedResponse.json()
      const { organizations } = Schema.decodeUnknownSync(
        OrganizationSnapshotSchema
      )(retriedPayload)
      const retry = organizations.find(({ id }) => id !== first.id)
      if (!retry) throw new Error("Missing organization created by the retry")
      expect(retry.slug).not.toBe(firstSlug)
      expect(retriedResponse.request().postDataJSON()).toStrictEqual({
        action: "create",
        name,
        slug: retry.slug,
        billingCode: retryCode
      })
      expect(retriedPayload).toMatchObject({
        activeOrganizationId: retry.id,
        organizations: expect.arrayContaining([
          { id: first.id, name, slug: firstSlug },
          { id: retry.id, name, slug: retry.slug }
        ])
      })
      expect(JSON.stringify(retriedPayload)).not.toContain('"billingCode"')
      await dialog.waitFor({ state: "hidden" })

      const firstProfile = `${endpoint}/profile/${first.id}`
      const retryProfile = await page.request.get(
        `${site.origin}${endpoint}/profile/${retry.id}`
      )
      expect(retryProfile.status()).toBe(200)
      expect(await retryProfile.json()).toMatchObject({
        id: retry.id,
        billingCode: retryCode
      })
      await page.goto(`${site.origin}/organization/@${firstSlug}/settings`)
      const profile = page.getByRole("form", { name: "Organization profile" })
      const profileCode = profile.getByRole("textbox", { name: label })
      const save = profile.getByRole("button", { name: "Save changes" })
      const changeCode = async (value: string, expected: string | null) => {
        await profileCode.fill(value)
        const saved = page.waitForResponse((response) =>
          isPost(response, firstProfile)
        )
        await save.click()
        const response = await saved
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toStrictEqual({
          action: "update",
          name,
          billingCode: expected
        })
        expect(await response.json()).toMatchObject({
          id: first.id,
          slug: firstSlug,
          billingCode: expected
        })
        await page
          .getByText("Organization updated successfully", { exact: true })
          .waitFor()
        await page.reload()
        await expect.poll(() => profileCode.inputValue()).toBe(value)
      }
      await expect.poll(() => profileCode.inputValue()).toBe(createdCode)
      await changeCode(editedCode, editedCode)
      await changeCode("", null)
      const cleared = await page.request.get(`${site.origin}${firstProfile}`)
      expect(cleared.status()).toBe(200)
      expect(await cleared.json()).toMatchObject({
        id: first.id,
        billingCode: null
      })
      const listed = await page.request.get(`${site.origin}${endpoint}`)
      expect(listed.status()).toBe(200)
      expect(await listed.json()).toStrictEqual(retriedPayload)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}
