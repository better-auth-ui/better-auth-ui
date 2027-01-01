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
const remove = (organizationId: string, memberId: string) =>
  `${people(organizationId)}/remove-member/${memberId}`
const decodeOrg = Schema.decodeUnknownSync(
  Schema.Struct({ activeOrganizationId: Schema.String })
)
const decodeInvite = Schema.decodeUnknownSync(
  Schema.Struct({ invitation: Schema.Struct({ id: Schema.String }) })
)
const decodePeople = Schema.decodeUnknownSync(
  Schema.Struct({
    members: Schema.Array(
      Schema.Struct({ id: Schema.String, email: Schema.String })
    )
  })
)

async function openFixture(paged: boolean | number) {
  const pageSize = typeof paged === "number" ? paged : paged ? 1 : undefined
  let otp: string | undefined
  const port = await availablePort()
  const origin = `http://${hostname}:${port}`
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-remove-member-"))
  onTestFinished(() => rm(cacheDir, { recursive: true, force: true }))
  const server = await startExample({
    port: 0,
    publicOrigin: origin,
    database: "fixture",
    enableOrganizationSettings: true,
    ...(pageSize !== undefined && { organizationMemberPageSize: pageSize }),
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
    decodeOrg(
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
    const { invitation } = decodeInvite(
      await (await post(owner, people(organizationId), { email })).json()
    )
    await post(recipient, `${settings}/user-invitations/accept`, {
      invitationId: invitation.id
    })
  }
  return { page, post, signup, create, joinMember }
}

it.each([false, true])(
  "confirms only scoped removal and preserves the member window and sessions (paged: %s)",
  async (paged) => {
    const app = await openFixture(paged)
    const owner = await app.page()
    const ownerEmail = await app.signup(owner.request, "removal.owner")
    const opened = await app.create(owner.request, "removal-opened")
    const selected = await app.create(owner.request, "removal-selected")
    const recipients = []
    for (const username of ["removal.first", "removal.second"]) {
      const browser = await app.page()
      const email = await app.signup(browser.request, username, true)
      const other = await app.create(
        browser.request,
        username.replaceAll(".", "-")
      )
      await app.joinMember(owner.request, browser.request, opened, email)
      await app.post(browser.request, settings, {
        action: "switch",
        organizationId: opened
      })
      recipients.push({ browser, email, other })
    }
    const readMembers = async () =>
      decodePeople(await (await owner.request.get(people(opened))).json())
        .members
    const initial = await readMembers()
    const path = "/organization/@removal-opened/people"
    const label = "Remove member"
    await owner.goto(path)
    const roster = owner.getByRole("region", { name: "Members", exact: true })
    const table = roster.getByRole("table", { name: "Members" })
    const row = (email: string) =>
      table.getByRole("row").filter({ hasText: email })
    const filters = roster.getByRole("button", { name: "Filter by role" })
    const search = roster.getByRole("searchbox", { name: "Search members" })
    if (paged) {
      await filters.click()
      await roster
        .getByRole("menuitemradio", { name: "Member", exact: true })
        .click()
      await roster.getByText("1–1 of 2", { exact: true }).waitFor()
      await roster.getByRole("button", { name: "Last page" }).press("Enter")
      await roster.getByText("2–2 of 2", { exact: true }).waitFor()
    }
    const shown = paged
      ? await table.getByRole("row").last().innerText()
      : "removal.first@example.test"
    const target = initial.find(({ email }) => shown.includes(email))
    const recipient = recipients.find(({ email }) => email === target?.email)
    const other = initial.find(
      ({ email }) => email !== ownerEmail && email !== target?.email
    )
    if (!target || !recipient || !other)
      throw new Error("Missing the synthetic removal participants")
    const trigger = row(target.email).getByRole("button", {
      name: label,
      exact: true
    })
    await trigger.waitFor({ timeout: 3000 })
    const dialog = owner.getByRole("alertdialog", { name: label, exact: true })
    const cancellation = dialog.getByRole("button", {
      name: "Cancel",
      exact: true
    })
    const confirmation = dialog.getByRole("button", {
      name: label,
      exact: true
    })
    const status = roster
      .getByRole("status")
      .filter({ hasText: "Member removed" })
    const reads: string[] = []
    let capabilityReads = 0
    const writes: unknown[] = []
    const { promise: released, resolve: release } =
      Promise.withResolvers<undefined>()
    owner.on("request", (request) => {
      const url = new URL(request.url())
      if (request.method() === "GET" && url.pathname === people(opened))
        reads.push(url.search)
      if (
        request.method() === "GET" &&
        url.pathname === remove(opened, target.id)
      )
        capabilityReads += 1
    })
    await owner.route(`**${remove(opened, target.id)}`, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      writes.push(route.request().postDataJSON())
      await released
      return route.continue()
    })
    try {
      const deniedRead = recipient.browser.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.startsWith(
            `${people(opened)}/remove-member/`
          ) && response.status() === 403
      )
      await Promise.all([deniedRead, recipient.browser.goto(path)])
      expect(
        await recipient.browser
          .getByRole("button", { name: label, exact: true })
          .count()
      ).toBe(0)
      const exerciseUnconfirmedRemoval = async () => {
        expect(
          await row(ownerEmail).getByRole("button", { name: label }).count()
        ).toBe(0)
        await owner.route(`**${remove(opened, other.id)}`, (route) => {
          if (route.request().method() !== "POST") return route.continue()
          writes.push(route.request().postDataJSON())
          return route.fulfill({
            json: {
              organizationId: opened,
              memberId: target.id,
              action: "remove"
            }
          })
        })
        const uncertain = row(other.email).getByRole("button", {
          name: label,
          exact: true
        })
        await uncertain.press("Enter")
        await confirmation.press("Enter")
        await dialog
          .getByRole("alert")
          .getByText("Could not confirm member removal.")
          .waitFor()
        expect(await confirmation.isDisabled()).toBe(true)
        await owner.keyboard.press("Enter")
        expect(writes).toStrictEqual([{}])
        expect(reads).toStrictEqual([])
        expect(await status.count()).toBe(0)
        await cancellation.press("Enter")
        await dialog.waitFor({ state: "hidden" })
        expect(await uncertain.count()).toBe(0)
        expect(await readMembers()).toStrictEqual(initial)
        await search.fill(target.email)
        writes.length = 0
      }
      if (!paged) await exerciseUnconfirmedRemoval()
      const invitationTable = owner.getByRole("table", { name: "Invitations" })
      await invitationTable.waitFor()
      const invitationsBefore = await invitationTable.innerText()
      // The in-memory row grant is only for the trigger. Each open must reread it.
      const capabilityBeforeOpen = capabilityReads
      await trigger.press("Enter")
      await dialog.getByText(target.email, { exact: true }).waitFor()
      await dialog.getByText("Member", { exact: true }).waitFor()
      expect(
        await cancellation.evaluate((node) => node.matches(":focus"))
      ).toBe(true)
      expect([
        (await dialog.boundingBox())?.width,
        (await cancellation.boundingBox())?.width,
        (await confirmation.boundingBox())?.width
      ]).toStrictEqual([320, 288, 288])
      await cancellation.press("Enter")
      await dialog.waitFor({ state: "hidden" })
      await expect
        .poll(() => trigger.evaluate((node) => node.matches(":focus")))
        .toBe(true)
      await trigger.press("Enter")
      await dialog.waitFor()
      await owner.keyboard.press("Escape")
      await dialog.waitFor({ state: "hidden" })
      await expect
        .poll(() => trigger.evaluate((node) => node.matches(":focus")))
        .toBe(true)
      expect(writes).toStrictEqual([])
      expect(reads).toStrictEqual([])
      await trigger.press("Enter")
      await confirmation.press("Enter")
      await expect.poll(() => confirmation.isDisabled()).toBe(true)
      await owner.keyboard.press("Enter")
      await owner.keyboard.press("Escape")
      expect(await dialog.isVisible()).toBe(true)
      release(undefined)
      await status.waitFor()
      expect(capabilityReads).toBe(capabilityBeforeOpen + 3)
      await expect
        .poll(() => status.evaluate((node) => node.matches(":focus")))
        .toBe(true)
      expect(writes).toStrictEqual([{}])
      if (paged) await roster.getByText("1–1 of 1", { exact: true }).waitFor()
      else await row(target.email).waitFor({ state: "hidden" })
      expect(
        paged
          ? reads.map((query) => new URLSearchParams(query).get("offset"))
          : reads
      ).toStrictEqual(paged ? ["1", "0"] : [""])
      expect(
        paged ? await filters.getAttribute("value") : await search.inputValue()
      ).toBe(paged ? "member" : target.email)
      expect(await invitationTable.innerText()).toBe(invitationsBefore)
      expect((await readMembers()).map(({ id }) => id)).toStrictEqual(
        initial.filter(({ id }) => id !== target.id).map(({ id }) => id)
      )
      expect(
        (await recipient.browser.request.get(people(opened))).status()
      ).toBe(404)
      expect(
        (await recipient.browser.request.get(people(recipient.other))).status()
      ).toBe(200)
      const targetSession = await recipient.browser.request.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(await targetSession.json()).toMatchObject({
        user: { email: target.email },
        session: { activeOrganizationId: opened }
      })
      const ownerSession = await owner.request.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(await ownerSession.json()).toMatchObject({
        session: { activeOrganizationId: selected }
      })
    } finally {
      release(undefined)
    }
  },
  45_000
)

it.each([false, true])(
  "bulk removes only selected eligible members and reports uncertain results (paged: %s)",
  async (paged) => {
    const app = await openFixture(paged ? 2 : false)
    const owner = await app.page()
    const ownerEmail = await app.signup(owner.request, "bulk.owner")
    const opened = await app.create(owner.request, "bulk-members")
    const active = await app.create(owner.request, "bulk-selected")
    const recipients = []
    for (const suffix of ["a", "b", "c", "d"]) {
      const recipient = await app.page()
      const email = await app.signup(
        recipient.request,
        `bulk.member.${suffix}`,
        true
      )
      await app.joinMember(owner.request, recipient.request, opened, email)
      recipients.push({ email, recipient })
    }
    const read = async () =>
      decodePeople(await (await owner.request.get(people(opened))).json())
        .members
    const initial = await read()
    const readOrganization = await owner.request.get(people(active))
    expect(readOrganization.status()).toBe(200)
    const unrelated = (await readOrganization.json()) as unknown
    const path = "/organization/@bulk-members/people"
    const label = "Remove selected members"
    await owner.goto(path)
    const roster = owner.getByRole("region", { name: "Members", exact: true })
    const table = roster.getByRole("table", { name: "Members" })
    const all = table.getByRole("checkbox", {
      name: "Select all rows on this page"
    })
    const box = (email: string) =>
      table
        .getByRole("row")
        .filter({ hasText: email })
        .getByRole("checkbox", { name: "Select row", exact: true })
    const search = roster.getByRole("searchbox", { name: "Search members" })
    const filter = roster.getByRole("button", { name: "Filter by role" })
    const visibleMembers = async () => {
      const rendered = await table.innerText()
      return initial.filter(
        ({ email }) => email !== ownerEmail && rendered.includes(email)
      )
    }
    await all.waitFor({ timeout: 3000 })
    let retainedEmail: string | undefined
    const selectAcrossPages = async () => {
      await filter.click()
      await roster
        .getByRole("menuitemradio", { name: "Member", exact: true })
        .click()
      await roster.getByText("1–2 of 4", { exact: true }).waitFor()
      const [first] = await visibleMembers()
      if (!first) throw new Error("Missing first member page")
      retainedEmail = first.email
      await box(first.email).press("Space")
      await roster.getByText("1 selected", { exact: true }).waitFor()
      await roster.getByRole("button", { name: "Next page" }).press("Enter")
      await roster.getByText("3–4 of 4", { exact: true }).waitFor()
      await all.press("Space")
    }
    const selectRange = async () => {
      expect(await box(ownerEmail).isDisabled()).toBe(true)
      // Exercise the A–D range in a known order, independent of the server's source order.
      await table.getByRole("button", { name: "Member", exact: true }).click()
      await expect
        .poll(() =>
          table
            .getByRole("checkbox", { name: "Select row", disabled: false })
            .count()
        )
        .toBe(4)
      await box("bulk.member.a@example.test").press("Space")
      expect(await all.getAttribute("aria-checked")).toBe("mixed")
      await box("bulk.member.d@example.test").click({ modifiers: ["Shift"] })
      await roster.getByText("4 selected", { exact: true }).waitFor()
      await all.press("Space")
      await search.fill("bulk.member.a@example.test")
      await all.press("Space")
      await roster.getByText("1 selected", { exact: true }).waitFor()
      await search.fill("")
      await box("bulk.member.b@example.test").press("Space")
    }
    await (paged ? selectAcrossPages : selectRange)()
    await roster.getByText("2 selected", { exact: true }).waitFor()
    const visible = await visibleMembers()
    const [confirmed, uncertain] = paged
      ? visible
      : visible.filter(
          ({ email }) =>
            email === "bulk.member.a@example.test" ||
            email === "bulk.member.b@example.test"
        )
    if (!confirmed || !uncertain)
      throw new Error("Missing both selected memberships")
    const affected = recipients.find(({ email }) => email === confirmed.email)
    if (!affected) throw new Error("Missing selected synthetic account")
    const deniedLoad = affected.recipient.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.startsWith(
          `${people(opened)}/remove-member/`
        ) && response.status() === 403
    )
    await Promise.all([deniedLoad, affected.recipient.goto(path)])
    expect(
      await affected.recipient
        .getByRole("table", { name: "Members" })
        .getByRole("checkbox")
        .count()
    ).toBe(0)

    const { promise: barrier, resolve: release } =
      Promise.withResolvers<undefined>()
    const writes: { readonly target: string; readonly body: unknown }[] = []
    const reads: string[] = []
    owner.on("request", (request) => {
      const url = new URL(request.url())
      if (request.method() === "GET" && url.pathname === people(opened))
        reads.push(url.search)
    })
    for (const target of [confirmed, uncertain]) {
      await owner.route(`**${remove(opened, target.id)}`, async (route) => {
        if (route.request().method() !== "POST") return route.continue()
        writes.push({ target: target.id, body: route.request().postDataJSON() })
        await barrier
        return target.id === uncertain.id
          ? route.fulfill({
              json: {
                organizationId: opened,
                memberId: confirmed.id,
                action: "remove"
              }
            })
          : route.continue()
      })
    }
    try {
      const invitationTable = owner.getByRole("table", { name: "Invitations" })
      await invitationTable.waitFor()
      const invitationsBefore = await invitationTable.innerText()
      const trigger = roster.getByRole("button", { name: label, exact: true })
      const dialog = owner.getByRole("alertdialog", {
        name: label,
        exact: true
      })
      const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
      const confirm = dialog.getByRole("button", { name: label, exact: true })
      await trigger.press("Enter")
      await dialog
        .getByText(
          "Remove the selected members from this organization? They will lose access immediately."
        )
        .waitFor()
      expect(await cancel.evaluate((node) => node.matches(":focus"))).toBe(true)
      expect([
        (await dialog.boundingBox())?.width,
        (await cancel.boundingBox())?.width,
        (await confirm.boundingBox())?.width
      ]).toStrictEqual([320, 288, 288])
      await owner.keyboard.press("Escape")
      await dialog.waitFor({ state: "hidden" })
      await expect
        .poll(() => trigger.evaluate((node) => node.matches(":focus")))
        .toBe(true)
      expect(writes).toStrictEqual([])
      await trigger.press("Enter")
      await confirm.press("Enter")
      await dialog.getByText("Removing 2 members…").waitFor()
      expect(await confirm.isDisabled()).toBe(true)
      await owner.keyboard.press("Enter")
      await owner.keyboard.press("Escape")
      expect(await dialog.isVisible()).toBe(true)
      release(undefined)
      const result = roster
        .getByRole("status")
        .filter({ hasText: "1 member removed. 1 removal unconfirmed." })
      await result.waitFor()
      await expect
        .poll(() => result.evaluate((node) => node.matches(":focus")))
        .toBe(true)
      expect(writes).toHaveLength(2)
      expect(writes).toStrictEqual(
        expect.arrayContaining([
          { target: confirmed.id, body: {} },
          { target: uncertain.id, body: {} }
        ])
      )
      await expect.poll(() => reads.length).toBe(1)
      const checkRetainedSelection = async () => {
        expect(new URLSearchParams(reads[0]).get("offset")).toBe("2")
        expect(await filter.getAttribute("value")).toBe("member")
        await roster.getByText("3–3 of 3", { exact: true }).waitFor()
        await roster
          .getByRole("button", { name: "Previous page" })
          .press("Enter")
        if (retainedEmail === undefined)
          throw new Error("Missing retained selection")
        const retained = box(retainedEmail)
        await expect
          .poll(() => retained.getAttribute("aria-checked"))
          .toBe("true")
      }
      if (paged) await checkRetainedSelection()
      expect(await invitationTable.innerText()).toBe(invitationsBefore)
      expect((await read()).map(({ id }) => id)).toStrictEqual(
        initial.filter(({ id }) => id !== confirmed.id).map(({ id }) => id)
      )
      expect(
        await (await owner.request.get(people(active))).json()
      ).toStrictEqual(unrelated)
      expect(
        (await affected.recipient.request.get(people(opened))).status()
      ).toBe(404)
      const session = await owner.request.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(await session.json()).toMatchObject({
        session: { activeOrganizationId: active }
      })
    } finally {
      release(undefined)
    }
  },
  45_000
)
