import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const sessionPath = "/api/auth/get-session?disableRefresh=true"
const pagePath = (slug: string, tab: string) => `/organization/@${slug}/${tab}`

async function withFixture(
  run: (
    site: Awaited<ReturnType<typeof startExampleSite>>,
    makePage: () => Promise<Page>,
    readOtp: () => string | undefined
  ) => Promise<void>
) {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-dynamic-roles-"))
  try {
    let otp: string | undefined
    const options = {
      port: await availablePort(),
      database: "fixture",
      dev: true,
      inspect: false,
      enableOrganizationSettings: true,
      enableOrganizationDynamicRoles: true,
      captureVerificationOtp: (code: string) => {
        otp = code
      },
      viteCacheDir
    } as const
    const site = await startExampleSite(options)
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath
          ? { executablePath, args: ["--disable-background-networking"] }
          : {}
      )
      try {
        await run(
          site,
          async () => {
            const page = await browser.newPage({
              baseURL: site.origin,
              viewport: { width: 390, height: 844 }
            })
            page.setDefaultTimeout(5000)
            await page
              .context()
              .route("**/*", (route) =>
                new URL(route.request().url()).origin === site.origin
                  ? route.fallback()
                  : route.abort()
              )
            return page
          },
          () => otp
        )
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}

const send = (page: Page, origin: string, path: string, data: unknown) =>
  page.request.post(path, { data, headers: { Origin: origin } })

async function signUp(page: Page, origin: string, username: string) {
  const email = `${username}@example.test`
  const response = await send(page, origin, "/api/auth/sign-up/email", {
    email,
    username: username.replaceAll("-", "."),
    name: username,
    password: fixture.password
  })
  expect(response.status()).toBe(200)
  return email
}

async function create(page: Page, origin: string, slug: string) {
  const response = await send(page, origin, settings, {
    action: "create",
    slug,
    name: slug
  })
  expect(response.status()).toBe(200)
  const { activeOrganizationId } = (await response.json()) as {
    activeOrganizationId: string
  }
  return activeOrganizationId
}

async function headers(page: Page, origin: string) {
  return new Headers({
    Cookie: (await page.context().cookies(origin))
      .map(({ name, value }) => `${name}=${value}`)
      .join("; ")
  })
}

async function snapshotSession(page: Page): Promise<unknown> {
  const response = await page.request.get(sessionPath)
  expect(response.status()).toBe(200)
  return response.json()
}

const snapshot = async (page: Page, path: string): Promise<unknown> => {
  const response = await page.request.get(path)
  expect(response.status()).toBe(200)
  return response.json()
}

it("creates from the actual Roles route without gaining catalogue access and clears stale grant choices", async () => {
  await withFixture(async (site, open, readOtp) => {
    const { origin } = site
    const owner = await open()
    const actor = await open()
    await signUp(owner, origin, "role-author-owner")
    const email = await signUp(actor, origin, "role-author-actor")
    const opened = await create(owner, origin, "role-author-opened")
    const sent = await send(
      actor,
      origin,
      "/api/auth/email-otp/send-verification-otp",
      { email, type: "email-verification" }
    )
    expect(sent.status()).toBe(200)
    const otp = readOtp()
    if (!otp) throw new Error("Missing synthetic verification code")
    expect(
      (
        await send(actor, origin, "/api/auth/email-otp/verify-email", {
          email,
          otp
        })
      ).status()
    ).toBe(200)
    const peoplePath = `${settings}/people/${opened}`
    const invitation = await send(owner, origin, peoplePath, { email })
    expect(invitation.status()).toBe(200)
    const {
      invitation: { id }
    } = (await invitation.json()) as { invitation: { id: string } }
    expect(
      (
        await send(actor, origin, `${settings}/user-invitations/accept`, {
          invitationId: id
        })
      ).status()
    ).toBe(200)
    const active = await create(actor, origin, "role-author-active")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const ownerHeaders = await headers(owner, origin)
    await provider.createOrgRole({
      headers: ownerHeaders,
      body: {
        organizationId: opened,
        role: "create-only",
        permission: { ac: ["create"], invitation: ["create"] }
      }
    })
    const people = (await snapshot(owner, peoplePath)) as {
      members: { id: string; email: string }[]
    }
    const member = people.members.find((row) => row.email === email)
    if (!member) throw new Error("Missing synthetic membership")
    const setRole = (role: string) =>
      provider.updateMemberRole({
        headers: ownerHeaders,
        body: { organizationId: opened, memberId: member.id, role }
      })
    await setRole("create-only")
    const peopleBefore = await snapshot(owner, peoplePath)
    const sessionBefore = await snapshotSession(actor)
    expect(sessionBefore).toMatchObject({
      session: { activeOrganizationId: active }
    })
    const catalogue = `${settings}/dynamic-roles/${opened}`
    const activeCatalogue = `${settings}/dynamic-roles/${active}`
    const createPath = `${settings}/dynamic-role-create/${opened}`
    const actorRequests: { path: string; method: string; status: number }[] = []
    const writes: unknown[] = []
    await actor.route("**/api/**", async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (pathname !== catalogue && pathname !== createPath)
        return route.fallback()
      if (request.method() === "POST")
        writes.push(request.postDataJSON() as unknown)
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
      actorRequests.push({
        path: pathname,
        method: request.method(),
        status: response.status()
      })
      return route.fulfill({ response })
    })
    expect(
      (await actor.goto(pagePath("role-author-opened", "roles")))?.status()
    ).toBe(200)
    expect(await actor.locator("main#app").count()).toBe(1)
    const panel = actor.getByRole("region", { name: "Roles", exact: true })
    const trigger = panel.getByRole("button", {
      name: "Create role",
      exact: true
    })
    const dialog = actor.getByRole("dialog", {
      name: "Create role",
      exact: true
    })
    const name = dialog.getByRole("textbox", { name: "Name", exact: true })
    const grant = dialog.getByRole("checkbox", {
      name: "invitation: create",
      exact: true
    })
    const submit = dialog.getByRole("button", {
      name: "Create role",
      exact: true
    })
    const focused = (control: typeof trigger) =>
      expect
        .poll(() => control.evaluate((node) => node === document.activeElement))
        .toBe(true)
    await panel
      .getByText(
        "You do not have access to dynamic roles for this organization.",
        { exact: true }
      )
      .waitFor()
    await trigger.focus()
    await actor.keyboard.press("Enter")
    await name.waitFor()
    await focused(name)
    await name.fill("Cancelled role")
    await grant.check()
    await actor.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await focused(trigger)
    expect(writes).toStrictEqual([])
    await actor.keyboard.press("Enter")
    expect(await name.inputValue()).toBe("")
    expect(await dialog.getByRole("checkbox").count()).toBe(2)
    expect(
      await dialog
        .getByRole("checkbox", { name: "ac: read", exact: true })
        .count()
    ).toBe(0)
    await name.fill("  Reporting  ")
    await grant.check()
    await submit.click()
    await dialog.waitFor({ state: "hidden" })
    await panel.getByText("Role created: reporting.", { exact: true }).waitFor()
    await focused(trigger)
    expect(await panel.getByRole("table").count()).toBe(0)
    expect(
      actorRequests.filter(({ path }) => path === catalogue)
    ).toStrictEqual([{ path: catalogue, method: "GET", status: 403 }])
    expect(writes).toStrictEqual([
      { role: "Reporting", permission: { invitation: ["create"] } }
    ])
    const persisted = await snapshot(owner, catalogue)
    expect(persisted).toStrictEqual({
      organizationId: opened,
      roles: [
        { id: expect.any(String), role: "create-only", permissionCount: 2 },
        { id: expect.any(String), role: "reporting", permissionCount: 1 }
      ]
    })
    expect(await snapshot(actor, activeCatalogue)).toStrictEqual({
      organizationId: active,
      roles: []
    })
    expect(await snapshot(owner, peoplePath)).toStrictEqual(peopleBefore)
    expect(await snapshotSession(actor)).toStrictEqual(sessionBefore)

    await trigger.click()
    await name.fill("Blocked draft")
    await grant.check()
    await setRole("member")
    await submit.click()
    await dialog
      .getByText(
        "You do not have permission to create this role with the selected grants.",
        { exact: true }
      )
      .waitFor()
    await expect.poll(() => dialog.getByRole("checkbox").count()).toBe(0)
    expect(await name.inputValue()).toBe("Blocked draft")
    expect(await submit.isDisabled()).toBe(true)
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
    await dialog.waitFor({ state: "hidden" })
    await focused(
      panel.getByRole("button", { name: "Refresh roles", exact: true })
    )
    expect(await trigger.count()).toBe(0)
    expect(
      actorRequests
        .filter(({ path }) => path === createPath)
        .map(({ method, status }) => [method, status])
    ).toStrictEqual([
      ["GET", 200],
      ["POST", 201],
      ["POST", 403],
      ["GET", 403]
    ])
    expect(writes).toStrictEqual([
      { role: "Reporting", permission: { invitation: ["create"] } },
      { role: "Blocked draft", permission: { invitation: ["create"] } }
    ])
    expect(await snapshot(owner, catalogue)).toStrictEqual(persisted)
    expect(
      actorRequests.filter(({ path }) => path === catalogue)
    ).toStrictEqual([{ path: catalogue, method: "GET", status: 403 }])
  })
}, 45_000)

it("edits only offered grants by row ID, confirms removal of unheld grants, and discards revoked detail", async () => {
  await withFixture(async (site, open, readOtp) => {
    const { origin } = site
    const owner = await open()
    const actor = await open()
    await signUp(owner, origin, "role-editor-owner")
    const email = await signUp(actor, origin, "role-editor-actor")
    const organizationId = await create(owner, origin, "role-editor-opened")
    expect(
      (
        await send(actor, origin, "/api/auth/email-otp/send-verification-otp", {
          email,
          type: "email-verification"
        })
      ).status()
    ).toBe(200)
    const otp = readOtp()
    if (!otp) throw new Error("Missing synthetic OTP")
    expect(
      (
        await send(actor, origin, "/api/auth/email-otp/verify-email", {
          email,
          otp
        })
      ).status()
    ).toBe(200)
    const peoplePath = `${settings}/people/${organizationId}`
    const invited = await send(owner, origin, peoplePath, { email })
    expect(invited.status()).toBe(200)
    const {
      invitation: { id: invitationId }
    } = (await invited.json()) as { invitation: { id: string } }
    expect(
      (
        await send(actor, origin, `${settings}/user-invitations/accept`, {
          invitationId
        })
      ).status()
    ).toBe(200)
    const active = await create(actor, origin, "role-editor-other")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const ownerHeaders = await headers(owner, origin)
    const seed = (role: string, permission: Record<string, string[]>) =>
      provider.createOrgRole({
        headers: ownerHeaders,
        body: { organizationId, role, permission }
      })
    const initial = { invitation: ["cancel"], ac: ["read"] }
    const {
      roleData: { id: roleId }
    } = await seed("reporting", initial)
    await seed("editor", { ac: ["read", "update"], invitation: ["create"] })
    await seed("editor-no-read", { ac: ["update"] })
    const { members } = (await snapshot(owner, peoplePath)) as {
      members: { id: string; email: string }[]
    }
    const member = members.find((row) => row.email === email)
    if (!member) throw new Error("Missing synthetic membership")
    const setRole = (role: string) =>
      provider.updateMemberRole({
        headers: ownerHeaders,
        body: { organizationId, memberId: member.id, role }
      })
    const endpoint = `${settings}/dynamic-role-edit/${organizationId}/${roleId}`
    const catalogue = `${settings}/dynamic-roles/${organizationId}`
    const writes: unknown[] = []
    const statusCodes: number[] = []
    const detailReads: number[] = []
    let catalogueReads = 0
    await actor.route("**/api/**", async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (pathname === catalogue) catalogueReads++
      if (pathname !== endpoint) return route.fallback()
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
      if (request.method() === "GET") {
        detailReads.push(response.status())
        return route.fulfill({ response })
      }
      writes.push(request.postDataJSON() as unknown)
      statusCodes.push(response.status())
      if (writes.length !== 2) return route.fulfill({ response })
      await response.dispose()
      return route.fulfill({
        status: 200,
        json: { organizationId, roleId: "wrong-role", action: "update" }
      })
    })
    expect(
      (await actor.goto(pagePath("role-editor-opened", "roles")))?.status()
    ).toBe(200)
    const panel = actor.getByRole("region", { name: "Roles", exact: true })
    const trigger = panel.getByRole("button", {
      name: "View permissions for reporting",
      exact: true
    })
    const dialog = actor.getByRole("dialog", {
      name: "Role permissions",
      exact: true
    })
    const name = dialog.getByRole("textbox", { name: "Role name", exact: true })
    const save = dialog.getByRole("button", {
      name: "Save changes",
      exact: true
    })
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
    const offered = dialog.getByRole("checkbox", {
      name: "invitation: create",
      exact: true
    })
    await trigger.focus()
    await actor.keyboard.press("Enter")
    await dialog
      .getByText("You can view this role but cannot edit its permissions.", {
        exact: true
      })
      .waitFor()
    expect(await name.inputValue()).toBe("reporting")
    expect(await name.getAttribute("readonly")).not.toBeNull()
    expect(await save.count()).toBe(0)
    await actor.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() =>
        trigger.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    expect(writes).toStrictEqual([])
    await setRole("editor")
    const peopleBefore = await snapshot(owner, peoplePath)
    const session = await snapshotSession(actor)
    expect(session).toMatchObject({ session: { activeOrganizationId: active } })
    await trigger.click()
    await dialog.getByText("invitation: cancel", { exact: true }).waitFor()
    expect(
      await dialog
        .getByRole("checkbox", { name: "invitation: cancel", exact: true })
        .count()
    ).toBe(0)
    expect(
      await dialog
        .getByRole("checkbox", { name: "ac: read", exact: true })
        .isChecked()
    ).toBe(true)
    await offered.check()
    expect(await save.isDisabled()).toBe(true)
    await dialog.locator("form").evaluate((form) => {
      if (form instanceof HTMLFormElement) form.requestSubmit()
    })
    expect(writes).toStrictEqual([])
    await dialog
      .getByRole("checkbox", {
        name: "Remove unavailable grants on save",
        exact: true
      })
      .check()
    await save.click()
    await dialog.waitFor({ state: "hidden" })
    await panel.getByText("Role permissions saved.", { exact: true }).waitFor()
    const refresh = panel.getByRole("button", {
      name: "Refresh roles",
      exact: true
    })
    await expect
      .poll(() =>
        refresh.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    expect(writes).toStrictEqual([
      { permission: { ac: ["read"], invitation: ["create"] } }
    ])
    expect(statusCodes).toStrictEqual([200])
    await trigger.click()
    await expect.poll(() => offered.isChecked()).toBe(true)
    await dialog
      .getByRole("button", { name: "Clear grants", exact: true })
      .click()
    expect(await offered.isChecked()).toBe(false)
    expect(writes).toHaveLength(1)
    await save.click()
    await dialog
      .getByText(
        "Could not confirm the update. The latest readable permissions were checked without retrying.",
        { exact: true }
      )
      .waitFor()
    await dialog
      .getByText("No permissions assigned.", { exact: true })
      .waitFor()
    expect(await save.count()).toBe(0)
    expect(writes).toStrictEqual([
      { permission: { ac: ["read"], invitation: ["create"] } },
      { permission: {} }
    ])
    expect(await snapshot(owner, peoplePath)).toStrictEqual(peopleBefore)
    expect(await snapshotSession(actor)).toStrictEqual(session)
    expect(await snapshot(owner, endpoint)).toMatchObject({
      organizationId,
      role: { id: roleId, role: "reporting", permission: {} }
    })
    await cancel.click()
    await trigger.click()
    await offered.check()
    await setRole("editor-no-read")
    await save.click()
    await dialog
      .getByText("You no longer have access to this role’s permissions.", {
        exact: true
      })
      .waitFor()
    expect(await name.count()).toBe(0)
    expect(await dialog.getByRole("checkbox").count()).toBe(0)
    expect(
      await panel.getByText("Role permissions saved.", { exact: true }).count()
    ).toBe(0)
    await cancel.click()
    await expect
      .poll(() =>
        refresh.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    expect(statusCodes).toStrictEqual([200, 200, 403])
    expect(detailReads).toStrictEqual([200, 200, 200, 200, 200, 403])
    expect(writes).toHaveLength(3)
    expect(catalogueReads).toBe(4)
  })
}, 45_000)

it("confirms one scoped role deletion, honors live references, and never replays ambiguous writes", async () => {
  await withFixture(async (site, open) => {
    const { origin } = site
    const page = await open()
    await signUp(page, origin, "role-delete-owner")
    const opened = await create(page, origin, "role-delete-opened")
    const provider = site.organizationDynamicRoleFixture
    if (!provider) throw new Error("Missing in-process role fixture")
    const actorHeaders = await headers(page, origin)
    const seed = async (role: string) =>
      (
        await provider.createOrgRole({
          headers: actorHeaders,
          body: { organizationId: opened, role, permission: {} }
        })
      ).roleData.id
    const stale = await seed("stale")
    const normal = await seed("obsolete")
    const uncertain = await seed("uncertain")
    await seed("protected")
    await seed("neighbor")
    const reference = (role: string) =>
      provider.seedInvitation({
        headers: actorHeaders,
        body: {
          organizationId: opened,
          email: `role-delete-${role}@example.test`,
          role: [role]
        }
      })
    await reference("protected")
    const catalogue = `${settings}/dynamic-roles/${opened}`
    const eligibility = `${settings}/dynamic-role-delete-options/${opened}`
    const remove = (roleId: string) =>
      `${settings}/dynamic-role-delete/${opened}/${roleId}`
    const writes: { path: string; body: unknown; status: number }[] = []
    const reads = { catalogue: 0, eligibility: 0 }
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (path === catalogue) reads.catalogue++
      if (path === eligibility) reads.eligibility++
      if (
        ![remove(stale), remove(normal), remove(uncertain)].includes(path) ||
        request.method() !== "POST"
      )
        return route.fallback()
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
      writes.push({
        path,
        body: request.postDataJSON() as unknown,
        status: response.status()
      })
      if (path !== remove(uncertain)) return route.fulfill({ response })
      await response.dispose()
      return route.fulfill({
        status: 200,
        json: { organizationId: opened, roleId: normal, action: "delete" }
      })
    })
    expect(
      (await page.goto(pagePath("role-delete-opened", "roles")))?.status()
    ).toBe(200)
    const panel = page.getByRole("region", { name: "Roles", exact: true })
    const row = (name: string) =>
      panel.getByRole("rowheader", { name, exact: true })
    const trigger = (name: string) =>
      panel.getByRole("button", { name: `Delete role ${name}`, exact: true })
    const dialog = page.getByRole("alertdialog", {
      name: "Delete role",
      exact: true
    })
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
    const confirm = dialog.getByRole("button", {
      name: "Delete role",
      exact: true
    })
    const refresh = panel.getByRole("button", {
      name: "Refresh roles",
      exact: true
    })
    const focused = (control: typeof refresh) =>
      expect
        .poll(() =>
          control.evaluate((element) => element === document.activeElement)
        )
        .toBe(true)
    await trigger("protected").waitFor()
    expect(await trigger("protected").isDisabled()).toBe(true)
    await trigger("obsolete").focus()
    await page.keyboard.press("Enter")
    await dialog.getByText("obsolete", { exact: true }).waitFor()
    await focused(cancel)
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await focused(trigger("obsolete"))
    expect(writes).toStrictEqual([])
    expect(await row("obsolete").count()).toBe(1)

    await trigger("stale").click()
    await reference("stale")
    await confirm.click()
    await dialog
      .getByText("This role is in use and cannot be deleted.", { exact: true })
      .waitFor()
    expect(await confirm.isDisabled()).toBe(true)
    await cancel.click()
    await trigger("stale").waitFor()
    expect(await trigger("stale").isDisabled()).toBe(true)
    expect(await trigger("protected").isDisabled()).toBe(true)
    expect(reads).toStrictEqual({ catalogue: 2, eligibility: 2 })

    await trigger("obsolete").click()
    await confirm.click()
    await dialog.waitFor({ state: "hidden" })
    await focused(refresh)
    await panel.getByText("Role deleted.", { exact: true }).waitFor()
    await row("neighbor").waitFor()
    expect(await row("obsolete").count()).toBe(0)

    await trigger("uncertain").click()
    await confirm.click()
    await dialog
      .getByText(
        "Could not confirm deletion. Check the refreshed role list before trying again.",
        { exact: true }
      )
      .waitFor()
    expect(await confirm.isDisabled()).toBe(true)
    await dialog.locator("form").evaluate((form) => {
      if (form instanceof HTMLFormElement) form.requestSubmit()
    })
    await cancel.click()
    await focused(refresh)
    await row("neighbor").waitFor()
    expect(await row("uncertain").count()).toBe(0)
    expect(
      await panel.getByText("Role deleted.", { exact: true }).count()
    ).toBe(0)
    expect(writes).toStrictEqual([
      { path: remove(stale), body: {}, status: 409 },
      { path: remove(normal), body: {}, status: 200 },
      { path: remove(uncertain), body: {}, status: 200 }
    ])
    expect(reads).toStrictEqual({ catalogue: 4, eligibility: 4 })
    const response = await page.request.get(catalogue)
    expect(response.status()).toBe(200)
    expect(await response.json()).toStrictEqual({
      organizationId: opened,
      roles: [
        { id: stale, role: "stale", permissionCount: 0 },
        { id: expect.any(String), role: "protected", permissionCount: 0 },
        { id: expect.any(String), role: "neighbor", permissionCount: 0 }
      ]
    })
  })
}, 45_000)

it("refreshes a readable catalogue once after a committed role with a wrong receipt", async () => {
  await withFixture(async ({ origin }, open) => {
    const page = await open()
    await signUp(page, origin, "role-uncertain-owner")
    const opened = await create(page, origin, "role-uncertain")
    const catalogue = `${settings}/dynamic-roles/${opened}`
    const createPath = `${settings}/dynamic-role-create/${opened}`
    const writes: unknown[] = []
    let listReads = 0
    let status: number | undefined
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (pathname === catalogue) listReads++
      if (pathname !== createPath || request.method() !== "POST")
        return route.fallback()
      writes.push(request.postDataJSON() as unknown)
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
      status = response.status()
      const data = (await response.json()) as {
        organizationId: string
        role: { id: string; role: string; permissionCount: number }
      }
      await response.dispose()
      return route.fulfill({
        status: 201,
        json: { ...data, role: { ...data.role, role: "other" } }
      })
    })
    await page.goto(pagePath("role-uncertain", "roles"))
    await page.getByText("No dynamic roles yet.", { exact: true }).waitFor()
    await page.getByRole("button", { name: "Create role", exact: true }).click()
    const dialog = page.getByRole("dialog", {
      name: "Create role",
      exact: true
    })
    const name = dialog.getByRole("textbox", { name: "Name", exact: true })
    const submit = dialog.getByRole("button", {
      name: "Create role",
      exact: true
    })
    await name.fill("Auditing")
    await dialog
      .getByRole("checkbox", { name: "ac: read", exact: true })
      .check()
    await submit.click()
    await dialog
      .getByText(
        "Could not confirm role creation. Check whether the role exists before trying again.",
        { exact: true }
      )
      .waitFor()
    expect(await name.inputValue()).toBe("Auditing")
    expect(await submit.isDisabled()).toBe(true)
    await dialog.locator("form").evaluate((form) => {
      if (form instanceof HTMLFormElement) form.requestSubmit()
    })
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
    await page
      .getByRole("table", { name: "Dynamic roles" })
      .getByRole("rowheader", { name: "auditing", exact: true })
      .waitFor()
    expect(await page.getByText(/^Role created:/u).count()).toBe(0)
    expect(status).toBe(201)
    expect(listReads).toBe(2)
    expect(writes).toStrictEqual([
      { role: "Auditing", permission: { ac: ["read"] } }
    ])
  })
}, 45_000)
