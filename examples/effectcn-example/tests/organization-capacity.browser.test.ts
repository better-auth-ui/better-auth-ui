import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import type { OrganizationCapacityPolicy } from "../server/organization-capacity-policy"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const invite = "Invite member"
const trigger = (page: Page, roster: "Members" | "Invitations") =>
  page
    .getByRole("region", { name: roster, exact: true })
    .getByRole("button", { name: invite, exact: true })

async function openFixture(
  organizationCapacityPolicy: OrganizationCapacityPolicy,
  captureVerificationOtp?: (code: string) => void
) {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-capacity-"))
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationCapacityPolicy,
    ...(captureVerificationOtp && { captureVerificationOtp }),
    viteCacheDir
  })
  onTestFinished(() => site.close())
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(5000)
  const endpoint = `${site.origin}/api/auth/organization-settings`
  const headers = { Origin: site.origin }
  const signedIn = await page.request.post(
    `${site.origin}/api/auth/sign-in/email`,
    {
      headers,
      data: { email: fixture.email, password: fixture.password }
    }
  )
  expect(signedIn.status()).toBe(200)
  for (const slug of ["north", "south"]) {
    const created = await page.request.post(endpoint, {
      headers,
      data: { action: "create", name: `Capacity ${slug}`, slug }
    })
    expect(created.status()).toBe(200)
  }
  const readMemberships = async (target = page) => {
    const response = await target.request.get(endpoint)
    expect(response.status()).toBe(200)
    return response.json() as Promise<{
      activeOrganizationId: string
      organizations: { id: string; slug: string }[]
    }>
  }
  const memberships = await readMemberships()
  const north = memberships.organizations.find(({ slug }) => slug === "north")
  const south = memberships.organizations.find(({ slug }) => slug === "south")
  if (!north || !south) throw new Error("Expected north and south memberships")
  expect(memberships.activeOrganizationId).toBe(south.id)
  const people = (id: string) => `${endpoint}/people/${id}`
  const readPeople = async (id: string, target = page) => {
    const response = await target.request.get(people(id))
    expect(response.status()).toBe(200)
    return response.json() as Promise<{
      organizationId: string
      canInvite: boolean
      capacity?: { membershipFull?: boolean; invitationLimitReached?: boolean }
      invitations: { email: string }[]
    }>
  }
  const openPeople = async (slug: string, target = page) => {
    await target.goto(`${site.origin}/organization/@${slug}/people`)
    await target.getByRole("table", { name: "Members" }).waitFor()
  }
  return {
    page,
    browser,
    origin: site.origin,
    endpoint,
    north,
    south,
    headers,
    memberships,
    readMemberships,
    people,
    readPeople,
    openPeople
  }
}

it("disables only the Members trigger when membership is full and still sends from Invitations", async () => {
  const {
    page,
    north,
    south,
    memberships,
    readMemberships,
    readPeople,
    openPeople,
    people
  } = await openFixture({ membershipLimit: 1 })
  expect(await readPeople(north.id)).toMatchObject({
    organizationId: north.id,
    canInvite: true,
    invitations: []
  })
  expect((await readPeople(north.id)).capacity).toStrictEqual({
    membershipFull: true
  })
  await openPeople(north.slug)
  expect(await trigger(page, "Members").isDisabled()).toBe(true)
  await trigger(page, "Invitations").click()
  const dialog = page.getByRole("dialog", { name: invite })
  const guest = "membership-capacity-guest@example.test"
  await dialog.getByLabel("Email", { exact: true }).fill(guest)
  const [created] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === people(north.id) &&
        response.request().method() === "POST"
    ),
    dialog.getByRole("button", { name: invite }).click()
  ])
  expect(created.status()).toBe(200)
  expect(created.request().postDataJSON()).toStrictEqual({ email: guest })
  await page
    .getByRole("table", { name: "Invitations" })
    .getByText(guest, { exact: true })
    .waitFor()
  expect((await readPeople(north.id)).invitations).toStrictEqual([
    expect.objectContaining({ email: guest })
  ])
  expect((await readPeople(south.id)).invitations).toStrictEqual([])
  expect(await readMemberships()).toStrictEqual(memberships)
}, 60_000)

it("omits both invite openers when only the active organization grants permission", async () => {
  let otp: string | undefined
  const {
    page,
    browser,
    origin,
    endpoint,
    north,
    headers,
    people,
    readMemberships,
    readPeople,
    openPeople
  } = await openFixture({}, (code) => {
    otp = code
  })
  const member = await browser.newPage({
    viewport: { width: 390, height: 844 }
  })
  const name = "Scoped Capacity Member"
  const email = "scoped-capacity-member@example.test"
  const post = async (target: Page, url: string, data: unknown) => {
    const response = await target.request.post(url, { headers, data })
    expect(response.status()).toBe(200)
    return response
  }
  await post(member, `${origin}/api/auth/sign-up/email`, {
    name,
    email,
    username: "scoped.capacity.member",
    password: fixture.password
  })
  await post(member, `${origin}/api/auth/email-otp/send-verification-otp`, {
    email,
    type: "email-verification"
  })
  expect(otp).toBeTypeOf("string")
  await post(member, `${origin}/api/auth/email-otp/verify-email`, {
    email,
    otp
  })
  const prepared = await post(page, people(north.id), { email })
  const { invitation } = (await prepared.json()) as {
    invitation: { id: string }
  }
  await post(member, `${endpoint}/user-invitations/accept`, {
    invitationId: invitation.id
  })
  const activeSlug = "scoped-capacity-owner"
  await post(member, endpoint, {
    action: "create",
    slug: activeSlug,
    name: "Scoped Capacity Owner"
  })
  const memberships = await readMemberships(member)
  expect(memberships.organizations).toContainEqual(
    expect.objectContaining({ id: north.id })
  )
  expect(memberships.organizations).toContainEqual(
    expect.objectContaining({
      id: memberships.activeOrganizationId,
      slug: activeSlug
    })
  )
  const opened = await readPeople(north.id, member)
  const active = await readPeople(memberships.activeOrganizationId, member)
  expect(opened).toMatchObject({ organizationId: north.id, canInvite: false })
  expect(opened).not.toHaveProperty("capacity")
  expect(active).toMatchObject({
    organizationId: memberships.activeOrganizationId,
    canInvite: true
  })

  const posts: string[] = []
  member.on("request", (request) => {
    if (request.method() === "POST" && request.url().startsWith(endpoint)) {
      posts.push(request.url())
    }
  })
  await openPeople(north.slug, member)
  expect(new URL(member.url()).pathname).toBe("/organization/@north/people")
  await member
    .getByRole("table", { name: "Members" })
    .getByText(name, { exact: true })
    .waitFor()
  await member.getByRole("table", { name: "Invitations" }).waitFor()
  for (const roster of ["Members", "Invitations"] as const) {
    const region = member.getByRole("region", { name: roster, exact: true })
    expect(
      await region
        .getByRole("button", { name: invite, exact: true, includeHidden: true })
        .count()
    ).toBe(0)
  }
  expect(await member.getByRole("dialog", { name: invite }).count()).toBe(0)

  // A positive control for the very same actor, without changing the session.
  await openPeople(activeSlug, member)
  for (const roster of ["Members", "Invitations"] as const) {
    await trigger(member, roster).waitFor()
    expect(await trigger(member, roster).isEnabled()).toBe(true)
  }
  expect(posts).toStrictEqual([])
  expect(await readMemberships(member)).toStrictEqual(memberships)
  expect(await readPeople(north.id, member)).toStrictEqual(opened)
  expect(
    await readPeople(memberships.activeOrganizationId, member)
  ).toStrictEqual(active)
}, 60_000)

it("dismisses a draft with the keyboard Close button and restores focus to the opener", async () => {
  const { page, north, readPeople, openPeople, people } = await openFixture({})
  const before = await readPeople(north.id)
  await openPeople(north.slug)
  const posts: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().startsWith(people(""))) {
      posts.push(request.url())
    }
  })
  const dialog = page.getByRole("dialog", { name: invite })
  const email = dialog.getByLabel("Email", { exact: true })
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
  const submit = dialog.getByRole("button", { name: invite, exact: true })
  const close = dialog.getByRole("button", { name: "Close", exact: true })
  for (const roster of ["Members", "Invitations"] as const) {
    const opener = trigger(page, roster)
    await opener.press("Enter")
    await email.waitFor()
    await expect
      .poll(() => email.evaluate((node) => node.matches(":focus")))
      .toBe(true)
    await email.fill("unsent-guest@example.test")
    for (const control of [cancel, submit, close]) {
      await page.keyboard.press("Tab")
      expect(
        await control.evaluate((node) => node.matches(":focus-visible"))
      ).toBe(true)
    }
    await page.keyboard.press("Enter")
    await dialog.waitFor({ state: "hidden" })
    expect(await opener.evaluate((node) => node.matches(":focus"))).toBe(true)

    await opener.press("Enter")
    expect(await email.inputValue()).toBe("")
    if (roster === "Members") {
      await page.keyboard.press("Escape")
    } else {
      await cancel.click()
    }
    await dialog.waitFor({ state: "hidden" })
    expect(await opener.evaluate((node) => node.matches(":focus"))).toBe(true)
  }
  expect(posts).toStrictEqual([])
  expect(await readPeople(north.id)).toStrictEqual(before)
}, 60_000)

it("ignores unrecognized hints without losing a recognized flag or the roster", async () => {
  const { page, north, people, openPeople } = await openFixture({
    membershipLimit: 1
  })
  await page.route(people(north.id), async (route) => {
    const response = await route.fetch()
    const snapshot: Record<string, unknown> = await response.json()
    await route.fulfill({
      response,
      json: {
        ...snapshot,
        capacity: {
          membershipFull: true,
          invitationLimitReached: "true",
          futureHint: true
        }
      }
    })
  })
  await openPeople(north.slug)
  expect(await trigger(page, "Members").isDisabled()).toBe(true)
  expect(await trigger(page, "Invitations").isEnabled()).toBe(true)
}, 60_000)

it("keeps the stale draft after a scoped invitation-limit denial and blocks resubmission", async () => {
  const {
    page,
    north,
    south,
    headers,
    memberships,
    readMemberships,
    readPeople,
    openPeople,
    people
  } = await openFixture({ invitationLimit: 1 })
  const activeBefore = await readPeople(south.id)
  expect(activeBefore.capacity).toStrictEqual({ invitationLimitReached: false })
  await openPeople(north.slug)
  await trigger(page, "Invitations").click()
  const dialog = page.getByRole("dialog", { name: invite })
  const email = dialog.getByLabel("Email", { exact: true })
  const draft = "stale-capacity-guest@example.test"
  await email.fill(draft)
  const filled = await page.request.post(people(north.id), {
    headers,
    data: { email: "last-capacity-slot@example.test" }
  })
  expect(filled.status()).toBe(200)
  const openedAtLimit = await readPeople(north.id)
  expect(openedAtLimit.canInvite).toBe(true)
  expect(openedAtLimit.capacity).toStrictEqual({ invitationLimitReached: true })

  const posts: unknown[] = []
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().startsWith(people(""))) {
      posts.push({ url: request.url(), body: request.postDataJSON() })
    }
  })
  const submit = dialog.getByRole("button", { name: invite, exact: true })
  const [denial] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === people(north.id) &&
        response.request().method() === "POST"
    ),
    submit.click()
  ])
  expect(denial.status()).toBe(409)
  expect(await denial.json()).toStrictEqual({
    code: "INVITATION_LIMIT_REACHED"
  })
  const copy = "This organization has reached its invitation limit."
  expect(await dialog.getByRole("alert").textContent()).toBe(copy)
  expect(await email.inputValue()).toBe(draft)
  expect(await submit.isDisabled()).toBe(true)
  await email.fill("edited-capacity-guest@example.test")
  await dialog.locator("form").dispatchEvent("submit")
  expect(await submit.isDisabled()).toBe(true)
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await dialog.waitFor({ state: "hidden" })
  expect(posts).toStrictEqual([
    { url: people(north.id), body: { email: draft } }
  ])
  expect(await readPeople(north.id)).toStrictEqual(openedAtLimit)
  expect(await readPeople(south.id)).toStrictEqual(activeBefore)

  await openPeople(north.slug)
  expect(await trigger(page, "Invitations").isDisabled()).toBe(true)
  await trigger(page, "Members").click()
  await dialog.getByRole("alert").getByText(copy, { exact: true }).waitFor()
  expect(await submit.isDisabled()).toBe(true)
  await openPeople(south.slug)
  expect(await trigger(page, "Invitations").isEnabled()).toBe(true)
  expect(await trigger(page, "Members").isEnabled()).toBe(true)
  expect(await readMemberships()).toStrictEqual(memberships)
}, 60_000)
