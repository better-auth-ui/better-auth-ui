import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import { chromium, type APIRequestContext } from "playwright"
import { createServer } from "vite"
import { expect, it, onTestFinished } from "vitest"
import { fixture, hostname, startExample } from "../server/example"
import { resolveOrganizationRoutes } from "../src/organization-route-config"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const people = (id: string) => `${settings}/people/${id}`
const inbox = `${settings}/user-invitations`
const { acceptInvitationHref } = resolveOrganizationRoutes()
const decodeOrganization = Schema.decodeUnknownSync(
  Schema.Struct({ activeOrganizationId: Schema.String })
)
const decodeInvitation = Schema.decodeUnknownSync(
  Schema.Struct({ invitation: Schema.Struct({ id: Schema.String }) })
)

async function openFixture() {
  const port = await availablePort()
  const origin = `http://${hostname}:${port}`
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-cancel-browser-"))
  onTestFinished(() => rm(cacheDir, { recursive: true, force: true }))
  let otp: string | undefined
  const backend = await startExample({
    port: 0,
    publicOrigin: origin,
    database: "fixture",
    enableOrganizationSettings: true,
    captureVerificationOtp: (code) => {
      otp = code
    },
    renderOrganizationDocument: async (path) =>
      frontend.transformIndexHtml(
        path,
        await readFile(new URL("../index.html", import.meta.url), "utf8")
      )
  })
  onTestFinished(() => backend.close())
  const frontend = await createServer({
    cacheDir,
    server: {
      host: hostname,
      port,
      strictPort: true,
      proxy: {
        "^/api/auth(?:/|$)": backend.origin,
        "^/settings/organizations(?:[/?]|$)": backend.origin,
        "^/organization(?:[/?]|$)": backend.origin,
        [`^${acceptInvitationHref}(?:[/?]|$)`]: backend.origin
      }
    }
  })
  onTestFinished(() => frontend.close())
  await frontend.listen()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = () =>
    browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 } })
  const owner = await page()
  const member = await page()
  const recipient = await page()
  async function post(caller: APIRequestContext, path: string, data: unknown) {
    const response = await caller.post(path, {
      headers: { Origin: origin },
      data
    })
    expect(response.status()).toBe(200)
    return response
  }
  async function signup(
    caller: APIRequestContext,
    username: string,
    verify = false
  ) {
    const email = `${username}@example.test`
    await post(caller, "/api/auth/sign-up/email", {
      name: username,
      username,
      email,
      password: fixture.password
    })
    if (verify) {
      await post(caller, "/api/auth/email-otp/send-verification-otp", {
        email,
        type: "email-verification"
      })
      expect(otp).toBeTypeOf("string")
      await post(caller, "/api/auth/email-otp/verify-email", { email, otp })
      otp = undefined
    }
    return email
  }
  const create = async (caller: APIRequestContext, slug: string) =>
    decodeOrganization(
      await (
        await post(caller, settings, { action: "create", slug, name: slug })
      ).json()
    ).activeOrganizationId
  const invite = async (id: string, email: string) =>
    decodeInvitation(
      await (await post(owner.request, people(id), { email })).json()
    ).invitation.id
  return {
    origin,
    owner,
    member,
    recipient,
    page,
    post,
    signup,
    create,
    invite
  }
}

it("only offers pending cancellation to an authorized sender in the opened organization", async () => {
  const { origin, owner, member, recipient, post, signup, create, invite } =
    await openFixture()
  await signup(owner.request, "cancel.sender")
  const memberEmail = await signup(member.request, "cancel.member", true)
  const recipientEmail = await signup(recipient.request, "cancel.guest", true)
  const opened = await create(owner.request, "opened-cancel")
  const selected = await create(owner.request, "selected-cancel")
  await post(member.request, `${inbox}/accept`, {
    invitationId: await invite(opened, memberEmail)
  })
  const memberActive = await create(member.request, "member-active")
  const invitationId = await invite(opened, recipientEmail)
  const cancel = `${people(opened)}/cancel-invitation`
  const path = "/organization/@opened-cancel/people"
  const inviteButton = "Cancel invitation"
  const invitePage = `${acceptInvitationHref}?invitationId=${invitationId}`
  expect((await recipient.goto(invitePage))?.status()).toBe(200)
  const [memberCapability] = await Promise.all([
    member.waitForResponse(
      (response) => new URL(response.url()).pathname === cancel
    ),
    member.goto(path)
  ])
  expect(memberCapability.status()).toBe(200)
  expect(await memberCapability.json()).toStrictEqual({
    organizationId: opened,
    canCancel: false
  })
  const memberTable = member.getByRole("table", { name: "Invitations" })
  await memberTable.getByText("No invitations yet.", { exact: true }).waitFor()
  expect(await memberTable.getByText(recipientEmail).count()).toBe(0)
  expect(
    await member
      .getByRole("button", {
        name: "Invite member",
        exact: true,
        includeHidden: true
      })
      .count()
  ).toBe(0)
  expect(
    await memberTable
      .getByRole("button", { name: inviteButton, exact: true })
      .count()
  ).toBe(0)

  const before = await recipient.request.get(inbox)
  expect(before.status()).toBe(200)
  const pending = await before.json()
  expect(pending).toMatchObject({ invitations: [{ id: invitationId }] })
  const denied = await member.request.post(cancel, {
    headers: { Origin: origin },
    data: { invitationId }
  })
  expect(denied.status()).toBe(403)
  expect(await denied.json()).toStrictEqual({ code: "FORBIDDEN" })
  const after = await recipient.request.get(inbox)
  expect(after.status()).toBe(200)
  expect(await after.json()).toStrictEqual(pending)

  let mismatched = true
  const { promise: released, resolve: release } =
    Promise.withResolvers<undefined>()
  const writes: unknown[] = []
  let rosterReads = 0
  owner.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === people(opened)
    )
      rosterReads += 1
  })
  await owner.route(`**${cancel}`, async (route) => {
    const request = route.request()
    if (request.method() !== "POST") return route.continue()
    writes.push(request.postDataJSON())
    if (!mismatched) return route.continue()
    await released
    return route.fulfill({
      json: {
        action: "cancel",
        organizationId: opened,
        invitationId: "wrong-id"
      }
    })
  })
  try {
    await owner.goto(path)
    const ownerRow = owner.getByRole("row").filter({ hasText: recipientEmail })
    const control = ownerRow.getByRole("button", {
      name: inviteButton,
      exact: true
    })
    await control.waitFor({ timeout: 3000 })
    await ownerRow.getByText("Pending", { exact: true }).waitFor()
    const acceptedRow = owner.getByRole("row").filter({ hasText: memberEmail })
    await acceptedRow.getByText("Accepted", { exact: true }).waitFor()
    expect(
      await acceptedRow.getByRole("button", { name: inviteButton }).count()
    ).toBe(0)
    const feedback = owner
      .getByRole("status")
      .filter({ hasText: "Invitation canceled." })
    const readsBefore = rosterReads
    await control.press("Enter")
    await expect.poll(() => control.getAttribute("aria-disabled")).toBe("true")
    expect(await control.evaluate((node) => node.matches(":focus"))).toBe(true)
    await owner.keyboard.press("Enter")
    release(undefined)
    await ownerRow
      .getByRole("alert")
      .getByText("Could not cancel invitation.")
      .waitFor()
    expect(writes).toStrictEqual([{ invitationId }])
    expect(rosterReads).toBe(readsBefore)
    expect(await feedback.count()).toBe(0)
    expect(await control.evaluate((node) => node.matches(":focus"))).toBe(true)
    await ownerRow.getByText("Pending", { exact: true }).waitFor()
    mismatched = false
    await control.press("Enter")
    await feedback.waitFor()
    await ownerRow.getByText("Canceled", { exact: true }).waitFor()
    await expect
      .poll(() => feedback.evaluate((node) => node.matches(":focus")))
      .toBe(true)
    expect(await control.count()).toBe(0)
    expect(writes).toStrictEqual([{ invitationId }, { invitationId }])
    await expect.poll(() => rosterReads).toBe(readsBefore + 1)
    for (const [caller, organizationId] of [
      [owner.request, selected],
      [member.request, memberActive]
    ] as const) {
      const session = await caller.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(await session.json()).toMatchObject({
        session: { activeOrganizationId: organizationId }
      })
    }
    const recipientRead = await recipient.request.get(inbox)
    expect(await recipientRead.json()).toStrictEqual({ invitations: [] })
    const accept = await recipient.request.post(`${inbox}/accept`, {
      headers: { Origin: origin },
      data: { invitationId }
    })
    expect(accept.status()).toBe(404)
    expect(await accept.json()).toStrictEqual({ code: "NOT_FOUND" })
    const canceledPreview = await recipient.request.get(invitePage)
    expect(canceledPreview.status()).toBe(404)
    expect(await canceledPreview.text()).toBe("")
  } finally {
    release(undefined)
  }
}, 45_000)

it("selects eligible invitations and reports partial confirmation without crossing organization scope", async () => {
  const {
    origin,
    owner,
    member,
    recipient,
    page,
    post,
    signup,
    create,
    invite
  } = await openFixture()
  const staleRecipient = await page()
  await signup(owner.request, "bulk.owner")
  const memberEmail = await signup(member.request, "bulk.member", true)
  const recipientEmail = await signup(
    recipient.request,
    "bulk.a.recipient",
    true
  )
  const staleEmail = await signup(
    staleRecipient.request,
    "bulk.z.recipient",
    true
  )
  const opened = await create(owner.request, "bulk-opened")
  const active = await create(owner.request, "bulk-active")
  await post(member.request, `${inbox}/accept`, {
    invitationId: await invite(opened, memberEmail)
  })
  const memberActive = await create(member.request, "bulk-member-active")
  const confirmedId = await invite(opened, recipientEmail)
  const middleId = await invite(opened, "bulk.m.recipient@example.test")
  const staleId = await invite(opened, staleEmail)
  const foreignId = await invite(active, recipientEmail)
  const rosterPath = "/organization/@bulk-opened/people"
  const cancelPath = `${people(opened)}/cancel-invitation`
  const bulk = "Cancel selected invitations"
  const headers = { Origin: origin }
  const selectAll = "Select all rows on this page"

  await member.goto(rosterPath)
  const memberTable = member.getByRole("table", { name: "Invitations" })
  await memberTable.getByText("No invitations yet.", { exact: true }).waitFor()
  expect(await memberTable.getByRole("cell").allTextContents()).toStrictEqual([
    "No invitations yet."
  ])
  expect(await memberTable.getByRole("checkbox").count()).toBe(0)
  expect(await member.getByRole("button", { name: bulk }).count()).toBe(0)

  const { promise: released, resolve: release } =
    Promise.withResolvers<undefined>()
  const writes: unknown[] = []
  let refreshes = 0
  owner.on("request", (request) => {
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === people(opened)
    )
      refreshes += 1
  })
  await owner.route(`**${cancelPath}`, async (route) => {
    const request = route.request()
    if (request.method() !== "POST") return route.continue()
    writes.push(request.postDataJSON())
    await released
    return route.continue()
  })
  try {
    await owner.goto(rosterPath)
    const table = owner.getByRole("table", { name: "Invitations" })
    const selection = (email: string) =>
      table
        .getByRole("row")
        .filter({ hasText: email })
        .getByRole("checkbox", { name: "Select row" })
    const all = table.getByRole("checkbox", { name: selectAll })
    await all.waitFor({ timeout: 3000 })
    await table.getByText(recipientEmail, { exact: true }).waitFor()
    expect(await selection(memberEmail).isDisabled()).toBe(true)
    await selection(recipientEmail).press("Space")
    expect(await all.getAttribute("aria-checked")).toBe("mixed")
    await selection(staleEmail).click({ modifiers: ["Shift"] })
    expect(await all.getAttribute("aria-checked")).toBe("true")
    expect(
      await selection("bulk.m.recipient@example.test").getAttribute(
        "aria-checked"
      )
    ).toBe("true")
    await all.press("Space")
    expect(await all.getAttribute("aria-checked")).toBe("false")
    const search = owner.getByRole("searchbox", { name: "Search invitations" })
    await search.fill(recipientEmail)
    await all.press("Space")
    await owner.getByText("1 selected", { exact: true }).waitFor()
    await search.fill("")
    expect(await all.getAttribute("aria-checked")).toBe("mixed")
    await all.press("Space")
    await owner.getByText("3 selected", { exact: true }).waitFor()
    const trigger = owner.getByRole("button", { name: bulk, exact: true })
    await trigger.press("Enter")
    const dialog = owner.getByRole("alertdialog", { name: bulk })
    await dialog
      .getByText("Cancel the selected pending invitations?", { exact: true })
      .waitFor()
    const dismiss = dialog.getByRole("button", { name: "Cancel", exact: true })
    expect(await dismiss.evaluate((el) => el.matches(":focus"))).toBe(true)
    const dialogBox = await dialog.boundingBox()
    const dismissBox = await dismiss.boundingBox()
    const confirmBox = await dialog
      .getByRole("button", { name: bulk, exact: true })
      .boundingBox()
    expect([
      dialogBox?.width,
      dismissBox?.width,
      confirmBox?.width
    ]).toStrictEqual([320, 288, 288])
    expect(confirmBox?.y).toBeLessThan(dismissBox?.y ?? 0)
    await owner.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() => trigger.evaluate((el) => el.matches(":focus")))
      .toBe(true)
    expect(writes).toStrictEqual([])
    await trigger.press("Enter")
    const confirmation = dialog.getByRole("button", { name: bulk, exact: true })
    const readsBefore = refreshes
    await confirmation.press("Enter")
    await dialog
      .getByRole("status")
      .getByText("Canceling 3 invitations…")
      .waitFor()
    expect(await confirmation.isDisabled()).toBe(true)
    await owner.keyboard.press("Escape")
    expect(await dialog.isVisible()).toBe(true)
    await post(staleRecipient.request, `${inbox}/accept`, {
      invitationId: staleId
    })
    release(undefined)
    await dialog.waitFor({ state: "hidden" })
    const outcome = owner.getByRole("status").filter({
      hasText: "2 invitations canceled. 1 cancellation not confirmed."
    })
    await outcome.waitFor()
    await expect
      .poll(() => outcome.evaluate((el) => el.matches(":focus")))
      .toBe(true)
    expect(writes).toHaveLength(3)
    expect(writes).toStrictEqual(
      expect.arrayContaining([
        { invitationId: confirmedId },
        { invitationId: middleId },
        { invitationId: staleId }
      ])
    )
    await expect.poll(() => refreshes).toBe(readsBefore + 1)
    await table
      .getByRole("row")
      .filter({ hasText: recipientEmail })
      .getByText("Canceled", { exact: true })
      .waitFor()
    await table
      .getByRole("row")
      .filter({ hasText: staleEmail })
      .getByText("Accepted", { exact: true })
      .waitFor()
    expect(await trigger.count()).toBe(0)
    const recipientAccept = await recipient.request.post(`${inbox}/accept`, {
      headers,
      data: { invitationId: confirmedId }
    })
    expect(recipientAccept.status()).toBe(404)
    const inboxResponse = await recipient.request.get(inbox)
    expect(await inboxResponse.json()).toStrictEqual({
      invitations: [expect.objectContaining({ id: foreignId })]
    })
    for (const [caller, organizationId] of [
      [owner.request, active],
      [member.request, memberActive]
    ] as const) {
      const session = await caller.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(await session.json()).toMatchObject({
        session: { activeOrganizationId: organizationId }
      })
    }
  } finally {
    release(undefined)
  }
}, 45_000)
