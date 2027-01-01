import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import type { OrganizationCreationPolicy } from "../server/organization-creation-policy"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const apiPath = "/api/auth/organization-settings"
const createLabel = "Create organization"

async function openOrganizations(
  organizationCreationPolicy: OrganizationCreationPolicy
) {
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-creation-policy-")
  )
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationCreationPolicy,
    viteCacheDir
  })
  onTestFinished(() => site.close())
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const signIn = await page.request.post(
    `${site.origin}/api/auth/sign-in/email`,
    {
      headers: { Origin: site.origin },
      data: { email: fixture.email, password: fixture.password }
    }
  )
  expect(signIn.status()).toBe(200)
  await page.goto(`${site.origin}/settings/organizations`)
  await page.getByRole("heading", { name: "No organizations" }).waitFor()
  return { page, origin: site.origin, api: `${site.origin}${apiPath}` }
}

async function expectDeniedControls(
  page: Page,
  copy: string,
  state: "empty" | "populated"
) {
  const list = page.getByRole("region", { name: "Organizations", exact: true })
  const header = list
    .getByRole("heading", { name: "Organizations", exact: true })
    .locator("..")
  const create = { name: createLabel, exact: true, includeHidden: true }
  const button = header.getByRole("button", create)
  const reason = header.getByText(copy, { exact: true })
  await reason.waitFor()
  const reasonId = await reason.getAttribute("id")
  expect(reasonId).toBeTruthy()
  expect(await button.getAttribute("aria-describedby")).toBe(reasonId)
  expect(await button.isVisible()).toBe(true)
  expect(await button.isDisabled()).toBe(true)
  expect(
    await button.evaluate((element) => {
      if (!(element instanceof HTMLButtonElement))
        throw new TypeError("Expected a native button")
      element.focus()
      element.click()
      return {
        disabled: element.disabled,
        focused: document.activeElement === element
      }
    })
  ).toStrictEqual({ disabled: true, focused: false })
  const empty = list.getByRole("heading", {
    name: "No organizations",
    exact: true
  })
  expect(await empty.count()).toBe(state === "empty" ? 1 : 0)
  // The header is the only create button; there is no second (even disabled) empty-state action.
  expect(await list.getByRole("button", create).count()).toBe(1)
  expect(await page.getByRole("dialog", create).count()).toBe(0)

  const switcher = page.getByRole("button", { name: /^Switch organization:/u })
  await switcher.press("ArrowDown")
  const menu = page.getByRole("menu")
  await menu.getByText(copy, { exact: true }).waitFor()
  expect(await menu.ariaSnapshot()).toContain(copy)
  expect(await menu.getByRole("menuitem", create).count()).toBe(0)
  expect(await menu.getByRole("button", create).count()).toBe(0)
  await switcher.press("Escape")
  await menu.waitFor({ state: "hidden" })
  expect(await page.getByRole("dialog", create).count()).toBe(0)
}

it.each([
  {
    policy: { allow: false },
    code: "ORGANIZATION_CREATION_DISABLED",
    copy: "Organization creation is disabled."
  },
  {
    policy: { organizationLimit: 0 },
    code: "ORGANIZATION_LIMIT_REACHED",
    copy: "You have reached the organization limit."
  }
])(
  "checks header, empty state and switcher at $code with no memberships",
  async ({ policy, code, copy }) => {
    const { page, api } = await openOrganizations(policy)
    const expected = {
      organizations: [],
      activeOrganizationId: null,
      creationEligibility: { allowed: false, code }
    }
    const before = await page.request.get(api)
    expect(before.status()).toBe(200)
    expect(await before.json()).toStrictEqual(expected)
    const posts: string[] = []
    page.on("request", (request) => {
      if (request.url() === api && request.method() === "POST")
        posts.push(request.url())
    })
    await expectDeniedControls(page, copy, "empty")
    expect(posts).toStrictEqual([])
    const after = await page.request.get(api)
    expect(after.status()).toBe(200)
    expect(await after.json()).toStrictEqual(expected)
  },
  60_000
)

it("shows the provider's stale-limit denial without retrying or adding a membership", async () => {
  const { page, origin, api } = await openOrganizations({
    organizationLimit: 1
  })
  const before = await page.request.get(api)
  expect(await before.json()).toStrictEqual({
    organizations: [],
    activeOrganizationId: null,
    creationEligibility: { allowed: true }
  })
  const switcher = page.getByRole("button", { name: /^Switch organization:/u })
  await switcher.click()
  await page.getByRole("menuitem", { name: createLabel }).click()
  const dialog = page.getByRole("dialog", { name: createLabel })
  await dialog.getByLabel("Name", { exact: true }).fill("Stale Studio")
  // This separate request shares the session but leaves the rendered snapshot stale.
  const external = await page.request.post(api, {
    headers: { Origin: origin },
    data: { action: "create", name: "Existing Studio", slug: "existing-studio" }
  })
  expect(external.status()).toBe(200)
  const atLimit = (await external.json()) as {
    readonly organizations: readonly { readonly id: string }[]
  }
  expect(atLimit).toStrictEqual({
    organizations: [
      {
        id: expect.any(String),
        name: "Existing Studio",
        slug: "existing-studio"
      }
    ],
    activeOrganizationId: atLimit.organizations[0]?.id,
    creationEligibility: { allowed: false, code: "ORGANIZATION_LIMIT_REACHED" }
  })

  const requests: unknown[] = []
  page.on("request", (request) => {
    if (request.url() === api && request.method() === "POST")
      requests.push(request.postDataJSON())
  })
  const submit = dialog.getByRole("button", { name: createLabel, exact: true })
  const [denial] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === api && response.request().method() === "POST"
    ),
    submit.click()
  ])
  expect(denial.status()).toBe(403)
  expect(await denial.json()).toStrictEqual({
    code: "ORGANIZATION_LIMIT_REACHED"
  })
  const copy = "You have reached the organization limit."
  await dialog.getByRole("alert").getByText(copy, { exact: true }).waitFor()
  expect(await submit.isDisabled()).toBe(true)
  expect(await dialog.getByLabel("Name", { exact: true }).inputValue()).toBe(
    "Stale Studio"
  )
  await dialog.locator("form").dispatchEvent("submit")
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await dialog.waitFor({ state: "hidden" })
  expect(requests).toStrictEqual([
    { action: "create", name: "Stale Studio", slug: "stale-studio" }
  ])
  expect(await (await page.request.get(api)).json()).toStrictEqual(atLimit)

  await page.reload()
  await page.getByRole("link", { name: "Manage Existing Studio" }).waitFor()
  await expectDeniedControls(page, copy, "populated")
  expect(requests).toStrictEqual([
    { action: "create", name: "Stale Studio", slug: "stale-studio" }
  ])
  const after = await page.request.get(api)
  expect(after.status()).toBe(200)
  expect(await after.json()).toStrictEqual(atLimit)
}, 60_000)
