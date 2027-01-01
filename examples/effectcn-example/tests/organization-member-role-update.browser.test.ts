import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import { chromium, type APIRequestContext } from "playwright"
import { createServer } from "vite"
import { expect, it, onTestFinished } from "vitest"
import { fixture, hostname, startExample } from "../server/example"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const people = (id: string) => `${settings}/people/${id}`
const edit = (organizationId: string, memberId: string) =>
  `${people(organizationId)}/member-roles/${memberId}`
const idResponse = Schema.decodeUnknownSync(
  Schema.Struct({ activeOrganizationId: Schema.String })
)
const inviteResponse = Schema.decodeUnknownSync(
  Schema.Struct({ invitation: Schema.Struct({ id: Schema.String }) })
)
const peopleResponse = Schema.decodeUnknownSync(
  Schema.Struct({
    members: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        email: Schema.String,
        role: Schema.String
      })
    )
  })
)

async function openFixture(paged: boolean) {
  let otp: string | undefined
  const port = await availablePort()
  const origin = `http://${hostname}:${port}`
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-edit-member-roles-"))
  onTestFinished(() => rm(cacheDir, { recursive: true, force: true }))
  const server = await startExample({
    port: 0,
    publicOrigin: origin,
    database: "fixture",
    enableOrganizationSettings: true,
    ...(paged && {
      organizationMemberPageSize: 1,
      organizationAllowMultipleRoles: true
    }),
    captureVerificationOtp: (code) => {
      otp = code
    },
    renderOrganizationDocument: async (path) =>
      frontend.transformIndexHtml(
        path,
        await readFile(new URL("../index.html", import.meta.url), "utf8")
      )
  })
  onTestFinished(() => server.close())
  const frontend = await createServer({
    cacheDir,
    server: {
      host: hostname,
      port,
      strictPort: true,
      proxy: {
        "^/api/auth(?:/|$)": server.origin,
        "^/organization(?:[/?]|$)": server.origin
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
  const page = async () => {
    const result = await browser.newPage({
      baseURL: origin,
      viewport: { width: 390, height: 844 }
    })
    result.setDefaultTimeout(5000)
    return result
  }
  const post = async (
    caller: APIRequestContext,
    path: string,
    data: unknown
  ) => {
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
      username,
      name: username,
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
    idResponse(
      await (
        await post(caller, settings, { action: "create", slug, name: slug })
      ).json()
    ).activeOrganizationId
  async function joinMember(
    owner: APIRequestContext,
    recipient: APIRequestContext,
    organizationId: string,
    email: string
  ) {
    const { invitation } = inviteResponse(
      await (await post(owner, people(organizationId), { email })).json()
    )
    await post(recipient, `${settings}/user-invitations/accept`, {
      invitationId: invitation.id
    })
  }
  return { page, post, signup, create, join: joinMember }
}

it.each([false, true])(
  "changes a scoped member role with a matching receipt (paged: %s)",
  async (paged) => {
    const app = await openFixture(paged)
    const owner = await app.page()
    const unauthorized = await app.page()
    const ownerEmail = await app.signup(owner.request, "edit.owner")
    const memberEmail = await app.signup(
      unauthorized.request,
      "edit.member",
      true
    )
    const opened = await app.create(owner.request, "edit-opened")
    const selected = await app.create(owner.request, "edit-selected")
    await app.join(owner.request, unauthorized.request, opened, memberEmail)
    const memberActive = await app.create(
      unauthorized.request,
      "edit-member-active"
    )
    if (paged) {
      for (const username of ["edit.extra.one", "edit.extra.two"]) {
        const peer = await app.page()
        const email = await app.signup(peer.request, username, true)
        await app.join(owner.request, peer.request, opened, email)
        await peer.close()
      }
    }
    const path = "/organization/@edit-opened/people"
    const members = (page: typeof owner) =>
      page.getByRole("table", { name: "Members" })
    const readMembers = async () =>
      peopleResponse(await (await owner.request.get(people(opened))).json())
        .members
    const initial = await readMembers()
    const ownerRow = initial.find(({ email }) => email === ownerEmail)
    if (!ownerRow) throw new Error("Missing fixture owner")
    await owner.goto(path)
    const roster = owner.getByRole("region", { name: "Members", exact: true })
    const table = members(owner)
    const dialog = owner.getByRole("dialog", {
      name: "Change role",
      exact: true
    })
    const filter = roster.getByRole("button", { name: "Filter by role" })
    const search = roster.getByRole("searchbox", { name: "Search members" })
    const targetEmail = paged ? undefined : memberEmail
    const openSecondPage = async () => {
      await filter.click()
      await roster
        .getByRole("menuitemradio", { name: "Member", exact: true })
        .click()
      await roster.getByText("1–1 of 3", { exact: true }).waitFor()
      await roster.getByRole("button", { name: "Next page" }).press("Enter")
      await roster.getByText("2–2 of 3", { exact: true }).waitFor()
    }
    const checkProtectedOwner = async () => {
      const protectedEditor = table
        .getByRole("row")
        .filter({ hasText: ownerEmail })
        .getByRole("button", { name: "Change role" })
      await protectedEditor.press("Enter")
      const protectedOwner = dialog.getByRole("radio", {
        name: "Owner",
        exact: true
      })
      expect(await protectedOwner.isChecked()).toBe(true)
      expect(await protectedOwner.isDisabled()).toBe(true)
      expect(
        await dialog
          .getByRole("radio", { name: "Member", exact: true })
          .isDisabled()
      ).toBe(true)
      expect(
        await dialog
          .getByRole("button", { name: "Save changes", exact: true })
          .isDisabled()
      ).toBe(true)
      await dialog
        .getByRole("button", { name: "Close", exact: true })
        .press("Enter")
      await dialog.waitFor({ state: "hidden" })
      await search.fill(memberEmail)
    }
    await (paged ? openSecondPage : checkProtectedOwner)()
    const targetRow =
      targetEmail === undefined
        ? table.getByRole("row").last()
        : table.getByRole("row").filter({ hasText: targetEmail })
    const targetText = await targetRow.innerText()
    const target = initial.find(({ email }) => targetText.includes(email))
    if (!target || target.email === ownerEmail)
      throw new Error("Expected a non-owner membership")
    const editor = targetRow.getByRole("button", {
      name: "Change role",
      exact: true
    })
    await editor.waitFor({ timeout: 3000 })
    const deniedRead = unauthorized.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.startsWith(
          `${people(opened)}/member-roles/`
        ) && response.status() === 403,
      { timeout: 3000 }
    )
    await Promise.all([deniedRead, unauthorized.goto(path)])
    await members(unauthorized).getByRole("row").last().waitFor()
    expect(
      await members(unauthorized)
        .getByRole("button", { name: "Change role" })
        .count()
    ).toBe(0)
    const reads: string[] = []
    owner.on("request", (request) => {
      const url = new URL(request.url())
      if (request.method() === "GET" && url.pathname === people(opened))
        reads.push(url.search)
    })
    const writes: unknown[] = []
    let mismatch = true
    await owner.route(`**${edit(opened, target.id)}`, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      writes.push(route.request().postDataJSON())
      return mismatch
        ? route.fulfill({
            json: {
              organizationId: opened,
              memberId: ownerRow.id,
              roles: ["admin"]
            }
          })
        : route.continue()
    })
    await editor.press("Enter")
    await dialog
      .getByText(
        "Choose the roles this member should have in the organization.",
        { exact: true }
      )
      .waitFor()
    const dialogBox = await dialog.boundingBox()
    const cancelBox = await dialog
      .getByRole("button", { name: "Cancel", exact: true })
      .boundingBox()
    const saveBox = await dialog
      .getByRole("button", { name: "Save changes", exact: true })
      .boundingBox()
    expect([dialogBox?.width, cancelBox?.width, saveBox?.width]).toStrictEqual([
      378, 346, 346
    ])
    await owner.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() => editor.evaluate((node) => node.matches(":focus")))
      .toBe(true)
    expect(writes).toStrictEqual([])
    expect(reads).toStrictEqual([])
    await editor.press("Enter")
    await dialog
      .getByRole(paged ? "checkbox" : "radio", { name: "Admin", exact: true })
      .press("Space")
    const submit = dialog.getByRole("button", {
      name: "Save changes",
      exact: true
    })
    await submit.press("Enter")
    await dialog
      .getByRole("alert")
      .getByText("Could not confirm the role update.")
      .waitFor()
    expect(await submit.evaluate((node) => node.matches(":focus"))).toBe(true)
    expect(reads).toStrictEqual([])
    expect(await readMembers()).toStrictEqual(initial)
    expect(
      await roster.getByText("Member role updated", { exact: true }).count()
    ).toBe(0)
    mismatch = false
    await submit.press("Enter")
    const feedback = roster
      .getByRole("status")
      .filter({ hasText: "Member role updated" })
    await feedback.waitFor()
    await expect
      .poll(() => feedback.evaluate((node) => node.matches(":focus")))
      .toBe(true)
    await expect.poll(() => reads.length).toBe(1)
    const desiredRoles = paged ? ["member", "admin"] : ["admin"]
    expect(writes).toStrictEqual([
      { roles: desiredRoles },
      { roles: desiredRoles }
    ])
    expect((await readMembers()).find(({ id }) => id === target.id)?.role).toBe(
      desiredRoles.join(",")
    )
    if (!paged) await targetRow.getByText("Admin", { exact: true }).waitFor()
    const retained = paged
      ? [
          new URLSearchParams(reads[0]).get("offset"),
          await filter.getAttribute("value")
        ]
      : [await search.inputValue()]
    expect(retained).toStrictEqual(paged ? ["1", "member"] : [memberEmail])
    for (const [caller, active] of [
      [owner.request, selected],
      [unauthorized.request, memberActive]
    ] as const) {
      const response = await caller.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(await response.json()).toMatchObject({
        session: { activeOrganizationId: active }
      })
    }
  },
  45_000
)
