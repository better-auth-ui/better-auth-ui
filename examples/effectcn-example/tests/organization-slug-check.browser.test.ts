import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as pause } from "node:timers/promises"
import { chromium } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const api = "/api/auth/organization-settings"
const check = `${api}/check-slug`
const title = "Create organization"

async function openOrganizations(
  organizationOptions: {
    readonly checkSlug?: boolean
    readonly hideSlug?: boolean
  } = {}
) {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-slug-check-"))
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationOptions,
    viteCacheDir
  })
  onTestFinished(() => site.close())
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const signedIn = await page.request.post(
    `${site.origin}/api/auth/sign-in/email`,
    {
      headers: { Origin: site.origin },
      data: { email: fixture.email, password: fixture.password }
    }
  )
  expect(signedIn.status()).toBe(200)
  const requests: unknown[] = []
  page.on("request", (request) => {
    if (
      request.url() === `${site.origin}${check}` &&
      request.method() === "POST"
    )
      requests.push(request.postDataJSON())
  })
  await page.goto(`${site.origin}/settings/organizations`)
  await page.getByRole("heading", { name: "No organizations" }).waitFor()
  const trigger = page
    .getByRole("region", { name: "Organizations", exact: true })
    .getByRole("button", { name: title, exact: true })
    .first()
  const dialog = page.getByRole("dialog", { name: title })
  const name = dialog.getByLabel("Name", { exact: true })
  const slug = dialog.getByLabel("Slug", { exact: true })
  return { trigger, dialog, name, slug, page, origin: site.origin, requests }
}

it("debounces only valid manual values and preserves a persisted conflict after a successful check", async () => {
  const { trigger, dialog, name, slug, page, origin, requests } =
    await openOrganizations()
  await trigger.click()
  await name.fill("Generated Studio")
  // Let each value settle independently so a later edit cannot mask a probe.
  await pause(600)
  expect(requests).toStrictEqual([])
  await slug.fill("---")
  await pause(600)
  expect(requests).toStrictEqual([])
  await slug.fill("")
  await slug.pressSequentially("checked-studio")
  await dialog
    .getByText("Slug is available.", { exact: true })
    .waitFor({ timeout: 5000 })
  expect(requests).toStrictEqual([{ slug: "checked-studio" }])
  const persisted = await page.request.post(`${origin}${api}`, {
    headers: { Origin: origin },
    data: { action: "create", name: "Persisted Studio", slug: "checked-studio" }
  })
  expect(persisted.status()).toBe(200)
  const before = await persisted.json()
  const [conflict] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === `${origin}${api}` &&
        response.request().method() === "POST"
    ),
    dialog.getByRole("button", { name: title, exact: true }).click()
  ])
  expect(conflict.status()).toBe(409)
  expect(await conflict.json()).toStrictEqual({ code: "SLUG_UNAVAILABLE" })
  await dialog
    .getByRole("alert")
    .getByText("That slug is already in use.", { exact: true })
    .waitFor()
  expect(
    await dialog.getByText("Slug is available.", { exact: true }).count()
  ).toBe(0)
  expect(await slug.inputValue()).toBe("checked-studio")
  expect(
    await (await page.request.get(`${origin}${api}`)).json()
  ).toStrictEqual(before)
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await trigger.click()
  expect(await slug.inputValue()).toBe("")
  expect(await dialog.getByRole("alert").count()).toBe(0)
  await slug.fill("checked-studio")
  await dialog
    .getByText("That slug is already in use.", { exact: true })
    .waitFor()
}, 30_000)

it("ignores a stale response and never presents denied availability as available", async () => {
  const { page, trigger, dialog, slug, requests } = await openOrganizations({
    hideSlug: false
  })
  await page.route(`**${check}`, async (route) => {
    const body: unknown = route.request().postDataJSON()
    if (
      typeof body === "object" &&
      body !== null &&
      "slug" in body &&
      body.slug === "slow-studio"
    ) {
      await pause(1500)
      await route.fulfill({ json: { available: true } }).catch(() => undefined)
      return
    }
    await route.fulfill({
      status: 403,
      json: { code: "ORGANIZATION_LIMIT_REACHED" }
    })
  })
  await trigger.click()
  await Promise.all([
    page.waitForRequest(
      (request) => new URL(request.url()).pathname === check,
      { timeout: 5000 }
    ),
    slug.fill("slow-studio")
  ])
  await slug.fill("denied-studio")
  await dialog
    .getByText("Could not check slug availability.", { exact: true })
    .waitFor()
  await pause(1500)
  expect(
    await dialog.getByText("Slug is available.", { exact: true }).count()
  ).toBe(0)
  expect(requests).toStrictEqual([
    { slug: "slow-studio" },
    { slug: "denied-studio" }
  ])
}, 30_000)

it.each([
  ["disabled in the existing root", { checkSlug: false, hideSlug: false }],
  ["hidden by the existing root", { hideSlug: true }],
  ["the standalone adapter is absent", { hideSlug: false }]
] as const)(
  "keeps creation usable when %s",
  async (mode, options) => {
    const { page, trigger, dialog, name, slug, requests } =
      await openOrganizations(options)
    if (mode === "the standalone adapter is absent") {
      await page.route(`**${check}`, (route) => route.fulfill({ status: 404 }))
    }
    // The switcher is an independent create entry point configured by the same root.
    await trigger.click()
    const openFromSwitcher = async () => {
      await slug.fill("disabled-manual")
      await pause(600)
      expect(requests).toStrictEqual([])
      await dialog.getByRole("button", { name: "Cancel" }).click()
      await page.getByRole("button", { name: /^Switch organization:/u }).click()
      await page.getByRole("menuitem", { name: title }).click()
    }
    if (mode === "disabled in the existing root") await openFromSwitcher()
    await name.fill("Fallback Studio")
    expect(await slug.count()).toBe(options.hideSlug ? 0 : 1)
    if (!options.hideSlug) await slug.fill("fallback-manual")
    await pause(600)
    expect(requests).toStrictEqual(
      mode === "the standalone adapter is absent"
        ? [{ slug: "fallback-manual" }]
        : []
    )
    expect(
      await dialog.getByText(/slug availability|slug is available/iu).count()
    ).toBe(0)
    await dialog.getByRole("button", { name: title, exact: true }).click()
    await dialog.waitFor({ state: "hidden" })
    await page.getByRole("link", { name: "Manage Fallback Studio" }).waitFor()
  },
  30_000
)
