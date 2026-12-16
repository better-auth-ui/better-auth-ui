import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type APIRequestContext } from "playwright"
import { createServer } from "vite"
import { expect, it, onTestFinished } from "vitest"
import { fixture, hostname, startExample } from "../server/example"
import { invitationRoleLabelsFixtureAttribute } from "../src/organization-recipient-settings"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const inbox = `${settings}/user-invitations`
const invite = "Invite member"

async function read(caller: APIRequestContext, path: string): Promise<unknown> {
  const response = await caller.get(path)
  expect(response.status()).toBe(200)
  return response.json()
}

const longAdmin = "Administrador".repeat(12)

it.each([
  { mode: "single", width: 390 },
  { mode: "single", width: 1280 },
  { mode: "multiple", width: 390 },
  { mode: "multiple", width: 1280 }
])(
  "uses configured $mode role labels from People at $width px and sends canonical roles",
  configuredRoleJourney,
  60_000
)

async function configuredRoleJourney({
  mode,
  width
}: {
  mode: string
  width: number
}) {
  const multiple = mode === "multiple"
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-multiple-roles-"))
  onTestFinished(() => rm(cacheDir, { recursive: true, force: true }))
  const port = await availablePort()
  const origin = `http://${hostname}:${port}`
  let otp: string | undefined
  const backend = await startExample({
    port: 0,
    publicOrigin: origin,
    database: "fixture",
    enableOrganizationSettings: true,
    ...(width === 1280 && { organizationMemberPageSize: 10 }),
    ...(multiple
      ? { organizationAllowMultipleRoles: true }
      : { exposeOrganizationInvitationRoles: true }),
    captureVerificationOtp: (value) => {
      otp = value
    },
    renderOrganizationDocument: async (path) => {
      const html = await readFile(
        new URL("../index.html", import.meta.url),
        "utf8"
      )
      return server.transformIndexHtml(
        path,
        path.endsWith("/people")
          ? html.replace(
              '<main id="app"',
              `<main id="app" ${invitationRoleLabelsFixtureAttribute}`
            )
          : html
      )
    }
  })
  onTestFinished(() => backend.close())
  const server = await createServer({
    cacheDir,
    server: {
      host: hostname,
      port,
      strictPort: true,
      proxy: {
        "^/api/auth(?:/|$)": backend.origin,
        ...Object.fromEntries(
          backend.organizationRouteRoots.map((root) => [
            `^${root}(?:[/?]|$)`,
            backend.origin
          ])
        )
      }
    }
  })
  onTestFinished(() => server.close())
  await server.listen()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const options = {
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin },
    viewport: { width, height: 844 }
  }
  const sender = await browser.newContext(options)
  const recipient = await browser.newContext(options)
  expect(
    (
      await sender.request.post("/api/auth/sign-in/email", {
        data: { email: fixture.email, password: fixture.password }
      })
    ).status()
  ).toBe(200)
  const email = "multi-browser-recipient@example.test"
  expect(
    (
      await recipient.request.post("/api/auth/sign-up/email", {
        data: {
          email,
          name: "Multiple Role Recipient",
          username: "multirole.recipient",
          password: fixture.password
        }
      })
    ).status()
  ).toBe(200)
  expect(
    (
      await recipient.request.post(
        "/api/auth/email-otp/send-verification-otp",
        {
          data: { email, type: "email-verification" }
        }
      )
    ).status()
  ).toBe(200)
  if (!otp) throw new Error("No private fixture verification capture")
  const verification = await recipient.request
    .post("/api/auth/email-otp/verify-email", { data: { email, otp } })
    .catch(() => {
      throw new Error("Private fixture confirmation failed")
    })
  expect(verification.status()).toBe(200)

  const create = async (slug: string) => {
    const response = await sender.request.post(settings, {
      data: { action: "create", name: slug, slug }
    })
    expect(response.status()).toBe(200)
    const { activeOrganizationId } = (await response.json()) as {
      readonly activeOrganizationId: string
    }
    return `${settings}/people/${activeOrganizationId}`
  }
  const opened = await create("multi-browser-opened")
  const active = await create("multi-browser-active")
  expect(await read(sender.request, opened)).toMatchObject({
    ...(multiple && { allowMultipleRoles: true }),
    assignableRoles: ["owner", "admin", "member"],
    invitations: []
  })
  const page = await sender.newPage()
  page.setDefaultTimeout(5000)
  const posts: unknown[] = []
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith(`${settings}/people/`) && request.method() === "POST") {
      posts.push({ path, payload: request.postDataJSON() })
    }
  })
  await page.goto("/organization/@multi-browser-opened/people")
  const opener = page
    .getByRole("region", {
      name: multiple ? "Invitations" : "Members",
      exact: true
    })
    .getByRole("button", { name: invite, exact: true })
  await page.getByRole("table", { name: "Invitations" }).waitFor()
  await opener.waitFor()
  expect(await opener.count()).toBe(1)
  await opener.click()
  const dialog = page.getByRole("dialog", { name: invite, exact: true })
  const field = dialog.getByLabel("Email", { exact: true })
  const inviteSingleRole = async () => {
    const role = dialog.getByRole("combobox", { name: "Role", exact: true })
    await role.waitFor()
    expect(await role.inputValue()).toBe("member")
    expect(await role.locator("option:checked").textContent()).toBe(
      "Colaborador"
    )
    expect(await role.getByRole("option").allTextContents()).toStrictEqual([
      "Select a role",
      "owner",
      longAdmin,
      "Colaborador"
    ])
    await role.selectOption("admin")
    expect(await role.locator("option:checked").textContent()).toBe(longAdmin)
    await role.click()
    const box = await role.boundingBox()
    if (!box) throw new Error("Expected a visible role control")
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    await page.keyboard.press("Escape")
    if (!(await dialog.isVisible())) await opener.click()
    await role.selectOption("member")
    await field.fill(email)
    await dialog.getByRole("button", { name: invite, exact: true }).click()
    await dialog.waitFor({ state: "hidden" })
    await page.getByText("Invitation created", { exact: true }).waitFor()
    expect(posts).toStrictEqual([
      { path: opened, payload: { email, selectedRole: "member" } }
    ])
    expect(await read(sender.request, opened)).toMatchObject({
      invitations: [{ email, role: "member", status: "pending" }]
    })
    expect(await read(sender.request, active)).toMatchObject({
      invitations: []
    })
  }
  if (!multiple) {
    await inviteSingleRole()
    return
  }
  const picker = dialog.getByRole("button", { name: /^Role:/u })
  const menu = dialog.getByRole("menu")
  const member = menu.getByRole("menuitemcheckbox", {
    name: "Colaborador",
    exact: true
  })
  const admin = menu.getByRole("menuitemcheckbox", {
    name: longAdmin,
    exact: true
  })
  await field.waitFor()
  expect(await field.evaluate((element) => element.matches(":focus"))).toBe(
    true
  )
  await page.keyboard.press("Tab")
  expect(await picker.evaluate((element) => element.matches(":focus"))).toBe(
    true
  )
  await page.keyboard.press("ArrowDown")
  await menu.waitFor()
  expect(await member.getAttribute("aria-checked")).toBe("true")
  expect(await member.getAttribute("aria-disabled")).toBe("true")
  await page.keyboard.press("ArrowDown")
  expect(await admin.evaluate((element) => element.matches(":focus"))).toBe(
    true
  )
  await page.keyboard.press("Space")
  await expect.poll(() => admin.getAttribute("aria-checked")).toBe("true")
  expect(await picker.textContent()).toBe(`Colaborador, ${longAdmin}`)
  await menu
    .getByRole("menuitemcheckbox", { name: "owner", exact: true })
    .waitFor()
  for (const element of [picker, menu, admin]) {
    const box = await element.boundingBox()
    if (!box) throw new Error("Expected a visible role control")
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(
      await element.evaluate((node) => node.scrollWidth)
    ).toBeLessThanOrEqual(Math.ceil(box.width))
  }
  await page.keyboard.press("Escape")
  await menu.waitFor({ state: "hidden" })
  expect(await dialog.isVisible()).toBe(true)
  await expect
    .poll(() => picker.evaluate((element) => element.matches(":focus")))
    .toBe(true)
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await dialog.waitFor({ state: "hidden" })
  expect(await opener.evaluate((element) => element.matches(":focus"))).toBe(
    true
  )
  expect(posts).toStrictEqual([])

  await opener.click()
  expect(await picker.textContent()).toBe("Colaborador")
  await field.fill(email)
  await picker.click()
  await admin.click()
  await expect
    .poll(() => picker.textContent())
    .toBe(`Colaborador, ${longAdmin}`)
  expect(await menu.isVisible()).toBe(true)
  await page.keyboard.press("Escape")
  await menu.waitFor({ state: "hidden" })
  await dialog.getByRole("button", { name: invite, exact: true }).click()
  await dialog.waitFor({ state: "hidden" })
  await page.getByText("Invitation created", { exact: true }).waitFor()
  expect(posts).toStrictEqual([
    { path: opened, payload: { email, selectedRoles: ["member", "admin"] } }
  ])
  expect(await read(sender.request, opened)).toMatchObject({
    invitations: [{ email, role: "member,admin", status: "pending" }]
  })
  expect(await read(sender.request, active)).toMatchObject({
    invitations: []
  })
  expect(await read(recipient.request, inbox)).toMatchObject({
    invitations: [{ role: "member,admin" }]
  })

  const receivingPage = await recipient.newPage()
  receivingPage.setDefaultTimeout(5000)
  await receivingPage.goto("/settings/organizations")
  const received = receivingPage
    .getByRole("region", { name: "Invitations", exact: true })
    .getByRole("listitem")
    .filter({ hasText: "multi-browser-opened" })
  await received.getByRole("button", { name: "Accept", exact: true }).click()
  await received.waitFor({ state: "hidden" })
  expect(await read(recipient.request, inbox)).toStrictEqual({
    invitations: []
  })
  expect(await read(sender.request, opened)).toMatchObject({
    members: expect.arrayContaining([
      expect.objectContaining({ email, role: "member,admin" })
    ])
  })
  expect(posts).toHaveLength(1)
}
