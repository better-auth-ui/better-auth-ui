import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page, type Route } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const teams = `${settings}/teams/`
const pagePath = (slug: string, segment: string) =>
  `/organization/@${slug}/${segment}`

async function withSite(
  enabled: boolean,
  run: (
    site: Awaited<ReturnType<typeof startExampleSite>>,
    page: () => Promise<Page>,
    readOtp: () => string | undefined
  ) => Promise<void>,
  limits: { maximumTeams?: number; maximumMembersPerTeam?: number } = {}
) {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-teams-page-"))
  try {
    let otp: string | undefined
    const site = await startExampleSite({
      port: await availablePort(),
      database: "fixture",
      dev: true,
      inspect: false,
      enableOrganizationSettings: true,
      enableOrganizationDynamicRoles: true,
      enableOrganizationTeams: true,
      ...(enabled && { enableOrganizationTeamAdministration: true }),
      ...limits,
      captureVerificationOtp: (code) => {
        otp = code
      },
      viteCacheDir
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath
          ? {
              executablePath,
              args: ["--disable-background-networking"]
            }
          : {}
      )
      try {
        const open = async () => {
          const page = await browser.newPage({
            baseURL: site.origin,
            viewport: { width: 360, height: 820 }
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
        }
        await run(site, open, () => otp)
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

function client(page: Page, origin: string) {
  const post = (path: string, data: unknown) =>
    page.request.post(path, { data, headers: { Origin: origin } })
  return {
    post,
    async signup(username: string, displayName = username) {
      const email = `${username}@example.test`
      const response = await post("/api/auth/sign-up/email", {
        name: displayName,
        username,
        email,
        password: fixture.password
      })
      expect(response.status()).toBe(200)
      const { user } = (await response.json()) as { user: { id: string } }
      return { email, userId: user.id }
    },
    async create(slug: string, name: string) {
      const response = await post(settings, { action: "create", slug, name })
      expect(response.status()).toBe(200)
      const { activeOrganizationId } = (await response.json()) as {
        activeOrganizationId: string
      }
      return activeOrganizationId
    },
    async headers() {
      const cookies = await page.context().cookies(origin)
      return new Headers({
        Cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; ")
      })
    },
    async selection() {
      const response = await page.request.get(
        "/api/auth/get-session?disableRefresh=true"
      )
      expect(response.status()).toBe(200)
      const { session } = (await response.json()) as {
        session: {
          activeOrganizationId: string | null
          activeTeamId: string | null
          updatedAt: string
        }
      }
      return session
    }
  }
}

it("keeps Teams unavailable with only own-team reads enabled, without hiding Roles or Profile", async () => {
  await withSite(false, async ({ origin }, open) => {
    const page = await open()
    const actor = client(page, origin)
    await actor.signup("teams.optout")
    await actor.create("optout", "Opt-out profile")
    expect((await page.goto(pagePath("optout", "settings")))?.status()).toBe(
      200
    )
    const nav = page.getByRole("navigation", {
      name: "Organization",
      exact: true
    })
    expect(
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .inputValue()
    ).toBe("Opt-out profile")
    expect(await nav.getByRole("link").allTextContents()).toStrictEqual([
      "Settings",
      "People",
      "Roles"
    ])
    const hiddenPath = `${pagePath("optout", "teams")}?teamsEnabled=true`
    expect((await page.request.get(hiddenPath)).status()).toBe(404)
    expect((await page.goto(pagePath("optout", "roles")))?.status()).toBe(200)
    await page.getByText("No dynamic roles yet.", { exact: true }).waitFor()
  })
}, 40_000)

it("keeps a stale-limit draft, rechecks capacity once, and never replays team creation", async () => {
  await withSite(
    true,
    async ({ origin }, open) => {
      const page = await open()
      const owner = client(page, origin)
      await owner.signup("team.capacity.owner")
      const opened = await owner.create("team-capacity", "Team capacity")
      const path = `${settings}/team-create/${opened}`
      const catalogue = `${teams}${opened}`
      const attempts: unknown[] = []
      const statuses: number[] = []
      let catalogueReads = 0
      await page.route("**/api/**", async (route) => {
        const request = route.request()
        const pathname = new URL(request.url()).pathname
        if (pathname === catalogue && request.method() === "GET")
          catalogueReads++
        if (pathname !== path || request.method() !== "POST")
          return route.fallback()
        attempts.push(request.postDataJSON() as unknown)
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        statuses.push(response.status())
        return route.fulfill({ response })
      })
      await page.goto(pagePath("team-capacity", "teams"))
      const panel = page.getByRole("region", { name: "Teams", exact: true })
      const trigger = panel.getByRole("button", {
        name: "Create team",
        exact: true
      })
      await trigger.click()
      const dialog = page.getByRole("dialog", {
        name: "Create team",
        exact: true
      })
      const draft = dialog.getByRole("textbox", { name: "Name", exact: true })
      const submit = dialog.getByRole("button", {
        name: "Create team",
        exact: true
      })
      await draft.fill("  Keep this draft  ")
      const fillSlot = await owner.post(path, { name: "Occupied slot" })
      expect(fillSlot.status()).toBe(201)
      await fillSlot.dispose()
      const readsBefore = catalogueReads
      await submit.click()
      const limit = "You have reached the team limit for this organization."
      await dialog
        .getByRole("alert")
        .getByText(limit, { exact: true })
        .waitFor()
      expect(await draft.inputValue()).toBe("  Keep this draft  ")
      expect(await submit.isDisabled()).toBe(true)
      await expect.poll(() => catalogueReads).toBe(readsBefore + 1)
      await dialog.locator("form").evaluate((form) => {
        if (form instanceof HTMLFormElement) form.requestSubmit()
      })
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
      await dialog.waitFor({ state: "hidden" })
      await panel.getByText("Occupied slot", { exact: true }).waitFor()
      await panel.getByText(limit, { exact: true }).waitFor()
      expect(await trigger.isDisabled()).toBe(true)
      const refresh = panel.getByRole("button", {
        name: "Refresh teams",
        exact: true
      })
      await expect
        .poll(() =>
          refresh.evaluate((element) => element === document.activeElement)
        )
        .toBe(true)
      expect(catalogueReads).toBe(readsBefore + 1)
      expect(attempts).toStrictEqual([{ name: "Keep this draft" }])
      expect(statuses).toStrictEqual([409])
      expect(
        await panel.getByText("Keep this draft", { exact: true }).count()
      ).toBe(0)
    },
    { maximumTeams: 1 }
  )
}, 40_000)

it("opens scoped Teams by keyboard, shows loading and recovery, and clears rows on membership loss", async () => {
  await withSite(true, async (site, open, readOtp) => {
    const ownerPage = await open()
    const page = await open()
    const owner = client(ownerPage, site.origin)
    const actor = client(page, site.origin)
    const { userId: ownerId } = await owner.signup("teams.page.owner")
    const { email, userId } = await actor.signup("teams.page.reader")
    const opened = await owner.create("opened", "Opened profile")
    const sent = await actor.post("/api/auth/email-otp/send-verification-otp", {
      email,
      type: "email-verification"
    })
    expect(sent.status()).toBe(200)
    const otp = readOtp()
    if (!otp) throw new Error("Missing synthetic verification code")
    expect(
      (
        await actor.post("/api/auth/email-otp/verify-email", { email, otp })
      ).status()
    ).toBe(200)
    const invited = await owner.post(`${settings}/people/${opened}`, { email })
    expect(invited.status()).toBe(200)
    const { invitation } = (await invited.json()) as {
      invitation: { id: string }
    }
    expect(
      (
        await actor.post(`${settings}/user-invitations/accept`, {
          invitationId: invitation.id
        })
      ).status()
    ).toBe(200)
    const active = await actor.create("active", "Active profile")
    const teamFixture = site.organizationTeamFixture
    const roleFixture = site.organizationDynamicRoleFixture
    if (!teamFixture || !roleFixture)
      throw new Error("Missing in-process fixture methods")
    const ownerHeaders = await owner.headers()
    const actorHeaders = await actor.headers()
    const design = await teamFixture.createTeam({
      headers: ownerHeaders,
      body: { organizationId: opened, name: "Design studio" }
    })
    for (const memberId of [ownerId, userId]) {
      await teamFixture.addTeamMember({
        headers: ownerHeaders,
        body: { organizationId: opened, teamId: design.id, userId: memberId }
      })
    }
    // The reader can see this team in the catalogue without a roster action.
    await teamFixture.createTeam({
      headers: ownerHeaders,
      body: { organizationId: opened, name: "Research" }
    })
    const activeTeam = await teamFixture.createTeam({
      headers: actorHeaders,
      body: { organizationId: active, name: "Active organization only" }
    })
    await teamFixture.addTeamMember({
      headers: actorHeaders,
      body: { organizationId: active, teamId: activeTeam.id, userId }
    })
    await teamFixture.setActiveTeam({
      headers: actorHeaders,
      body: { teamId: activeTeam.id }
    })
    await roleFixture.createOrgRole({
      headers: ownerHeaders,
      body: {
        organizationId: opened,
        role: "reporting",
        permission: { invitation: ["create"] }
      }
    })
    const before = await actor.selection()
    expect(before).toMatchObject({
      activeOrganizationId: active,
      activeTeamId: activeTeam.id
    })
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    expect((await page.goto(pagePath("opened", "settings")))?.status()).toBe(
      200
    )
    expect(
      await page
        .getByRole("textbox", { name: "Name", exact: true })
        .inputValue()
    ).toBe("Opened profile")
    const nav = page.getByRole("navigation", {
      name: "Organization",
      exact: true
    })
    const teamLink = nav.getByRole("link", { name: "Teams", exact: true })
    const roles = nav.getByRole("link", { name: "Roles", exact: true })
    await roles.click()
    await page
      .getByRole("rowheader", { name: "reporting", exact: true })
      .waitFor()
    const block = Promise.withResolvers<Route>()
    const blockRoster = Promise.withResolvers<Route>()
    const rosterPath = `${settings}/team-roster/${opened}/${design.id}`
    const requests: string[] = []
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      requests.push(`${request.method()} ${url.pathname}`)
      if (
        requests.filter((entry) => entry.endsWith(`${teams}${opened}`))
          .length === 1 &&
        url.pathname === `${teams}${opened}`
      ) {
        block.resolve(route)
        return
      }
      if (
        url.pathname === rosterPath &&
        requests.filter((entry) => entry.endsWith(rosterPath)).length === 1
      ) {
        blockRoster.resolve(route)
        return
      }
      return route.continue()
    })
    await roles.focus()
    await page.keyboard.press("Tab")
    expect(
      await teamLink.evaluate(
        (element) =>
          element === document.activeElement &&
          element.matches(":focus-visible")
      )
    ).toBe(true)
    await page.keyboard.press("Enter")
    const panel = page.getByRole("region", { name: "Teams", exact: true })
    const loading = panel.getByText("Loading teams…", { exact: true })
    await loading.waitFor()
    expect(new URL(page.url()).pathname).toBe(pagePath("opened", "teams"))
    expect(await teamLink.getAttribute("aria-current")).toBe("page")
    expect(
      await panel.getByText("Design studio", { exact: true }).count()
    ).toBe(0)
    await (await block.promise).fulfill({ status: 503 })
    await panel
      .getByRole("alert")
      .getByText("Could not load teams.", { exact: true })
      .waitFor()
    const refresh = panel.getByRole("button", {
      name: "Refresh teams",
      exact: true
    })
    await refresh.focus()
    await page.keyboard.press("Enter")
    await panel.getByText("Design studio", { exact: true }).waitFor()
    expect(
      await refresh.evaluate((element) => element === document.activeElement)
    ).toBe(true)
    expect(
      await panel.getByText("Active organization only", { exact: true }).count()
    ).toBe(0)
    await panel.getByText("Research", { exact: true }).waitFor()
    expect(requests.some((entry) => entry.includes("/team-roster/"))).toBe(
      false
    )
    const trigger = panel.getByRole("button", {
      name: "View members of Design studio",
      exact: true
    })
    expect(
      await panel
        .getByRole("button", { name: "View members of Research", exact: true })
        .count()
    ).toBe(0)
    expect(await panel.getByRole("button").allTextContents()).toStrictEqual([
      "Refresh teams",
      "View members"
    ])
    expect(
      await panel
        .getByRole("button", { name: "Create team", exact: true })
        .count()
    ).toBe(0)
    await refresh.focus()
    await page.keyboard.press("Tab")
    expect(
      await trigger.evaluate((element) => element === document.activeElement)
    ).toBe(true)
    await page.keyboard.press("Enter")
    const dialog = page.getByRole("dialog", {
      name: "Team members: Design studio",
      exact: true
    })
    await dialog.getByText("Loading team members…", { exact: true }).waitFor()
    await (await blockRoster.promise).fulfill({ status: 503 })
    await dialog
      .getByRole("alert")
      .getByText("Could not load team members.", { exact: true })
      .waitFor()
    const recheck = dialog.getByRole("button", {
      name: "Refresh team members",
      exact: true
    })
    const close = dialog.getByRole("button", { name: "Close", exact: true })
    expect(
      await close.evaluate((element) => element === document.activeElement)
    ).toBe(true)
    await page.keyboard.press("Tab")
    expect(
      await recheck.evaluate((element) => element === document.activeElement)
    ).toBe(true)
    await page.keyboard.press("Enter")
    const name = dialog.getByText("teams.page.owner", { exact: true })
    await name.waitFor()
    expect(await dialog.getByRole("listitem").allTextContents()).toStrictEqual(
      expect.arrayContaining(["teams.page.owner", "teams.page.reader"])
    )
    expect(await dialog.getByRole("listitem").count()).toBe(2)
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() =>
        trigger.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    await page.keyboard.press("Enter")
    await name.waitFor()
    const roster = await ownerPage.request.get(`${settings}/people/${opened}`)
    expect(roster.status()).toBe(200)
    const { members } = (await roster.json()) as {
      members: { id: string; email: string }[]
    }
    const member = members.find((entry) => entry.email === email)
    if (!member) throw new Error("Missing fixture membership")
    const removed = await owner.post(
      `${settings}/people/${opened}/remove-member/${member.id}`,
      {}
    )
    expect(removed.status()).toBe(200)
    await recheck.click()
    await dialog
      .getByRole("alert")
      .getByText("You do not have access to this team’s members.", {
        exact: true
      })
      .waitFor()
    expect(await name.count()).toBe(0)
    await close.click()
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() =>
        trigger.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    const openedRosterRead = `GET ${rosterPath}`
    expect(
      requests.filter((entry) => entry.includes("/team-roster/"))
    ).toStrictEqual([
      openedRosterRead,
      openedRosterRead,
      openedRosterRead,
      openedRosterRead
    ])
    await refresh.click()
    await panel
      .getByRole("alert")
      .getByText("You do not have access to teams for this organization.", {
        exact: true
      })
      .waitFor()
    expect(
      await panel.getByText("Design studio", { exact: true }).count()
    ).toBe(0)
    const openedRead = `GET ${teams}${opened}`
    expect(requests.filter((entry) => entry.includes(teams))).toStrictEqual([
      openedRead,
      openedRead,
      openedRead
    ])
    expect(requests.every((entry) => entry.startsWith("GET "))).toBe(true)
    expect(await actor.selection()).toStrictEqual(before)
    expect(errors).toStrictEqual([])
  })
}, 45_000)

it("creates a team by keyboard in the opened organization and reconciles an uncertain receipt without retrying", async () => {
  await withSite(true, async (site, open) => {
    const page = await open()
    const actor = client(page, site.origin)
    const { userId } = await actor.signup("teams.create.actor")
    const opened = await actor.create("create-opened", "Create opened")
    const active = await actor.create("create-active", "Create active")
    const fixtureTeams = site.organizationTeamFixture
    if (!fixtureTeams) throw new Error("Missing in-process team fixture")
    const headers = await actor.headers()
    const activeTeam = await fixtureTeams.createTeam({
      headers,
      body: { organizationId: active, name: "Active team" }
    })
    await fixtureTeams.addTeamMember({
      headers,
      body: { organizationId: active, teamId: activeTeam.id, userId }
    })
    await fixtureTeams.setActiveTeam({
      headers,
      body: { teamId: activeTeam.id }
    })
    const before = await actor.selection()
    expect(before).toMatchObject({
      activeOrganizationId: active,
      activeTeamId: activeTeam.id
    })
    const createPath = `${settings}/team-create/${opened}`
    const pending = Promise.withResolvers<Route>()
    const posted: unknown[] = []
    const reads: string[] = []
    let uncertainStatus: number | undefined
    await page.route("**/api/**", async (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (req.method() === "GET") reads.push(path)
      if (req.method() !== "POST" || path !== createPath)
        return route.continue()
      posted.push(req.postDataJSON())
      if (posted.length === 1) {
        pending.resolve(route)
        return
      }
      if (posted.length === 2) {
        // Persist via the real fixture, then simulate a lost confirmation at the client.
        const saved = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        uncertainStatus = saved.status()
        await saved.dispose()
        return route.fulfill({ status: 503, json: { code: "UNCONFIRMED" } })
      }
      return route.abort()
    })
    expect(
      (await page.goto(pagePath("create-opened", "teams")))?.status()
    ).toBe(200)
    const panel = page.getByRole("region", { name: "Teams", exact: true })
    await panel.getByText("No teams yet.", { exact: true }).waitFor()
    const trigger = panel.getByRole("button", {
      name: "Create team",
      exact: true
    })
    const refresh = panel.getByRole("button", {
      name: "Refresh teams",
      exact: true
    })
    const dialog = page.getByRole("dialog", {
      name: "Create team",
      exact: true
    })
    const name = dialog.getByRole("textbox", { name: "Name", exact: true })
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
    const submit = dialog.getByRole("button", {
      name: "Create team",
      exact: true
    })
    const focusIs = (locator: typeof trigger) =>
      locator.evaluate((element) => element === document.activeElement)
    await refresh.focus()
    await page.keyboard.press("Tab")
    expect(await focusIs(trigger)).toBe(true)
    await page.keyboard.press("Enter")
    await name.waitFor()
    expect(await focusIs(name)).toBe(true)
    await name.fill("Cancelled draft")
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect.poll(() => focusIs(trigger)).toBe(true)
    await page.keyboard.press("Enter")
    expect(await name.inputValue()).toBe("")
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await expect.poll(() => focusIs(trigger)).toBe(true)
    expect(posted).toStrictEqual([])

    await page.keyboard.press("Enter")
    await name.fill("   ")
    await page.keyboard.press("Enter")
    await dialog
      .getByRole("alert")
      .getByText("Enter a team name.", { exact: true })
      .waitFor()
    expect(posted).toStrictEqual([])
    await name.fill("  Studio  ")
    const created = page.waitForResponse(
      (response) => new URL(response.url()).pathname === createPath
    )
    await page.keyboard.press("Enter")
    const held = await pending.promise
    expect(await submit.isDisabled()).toBe(true)
    await page.keyboard.press("Escape")
    expect(await dialog.isVisible()).toBe(true)
    await dialog.locator("form").evaluate((element) => {
      if (element instanceof HTMLFormElement) element.requestSubmit()
    })
    expect(posted).toStrictEqual([{ name: "Studio" }])
    await held.continue()
    const receipt = await created
    expect(receipt.status()).toBe(201)
    const studio = (await receipt.json()) as {
      organizationId: string
      team: { id: string; name: string }
    }
    expect(studio.organizationId).toBe(opened)
    await dialog.waitFor({ state: "hidden" })
    await panel.getByText("Studio", { exact: true }).waitFor()
    expect(
      await panel
        .getByRole("button", { name: "View members of Studio", exact: true })
        .count()
    ).toBe(0)

    await trigger.click()
    await name.fill("  Reconciled  ")
    const readsBefore = reads.filter(
      (path) => path === `${teams}${opened}`
    ).length
    await name.press("Enter")
    await dialog
      .getByRole("alert")
      .getByText(
        "Could not confirm creation. Check the team list before trying again.",
        { exact: true }
      )
      .waitFor()
    expect(uncertainStatus).toBe(201)
    expect(await name.inputValue()).toBe("  Reconciled  ")
    expect(await submit.isDisabled()).toBe(true)
    await expect
      .poll(() => reads.filter((path) => path === `${teams}${opened}`).length)
      .toBe(readsBefore + 1)
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await panel.getByText("Reconciled", { exact: true }).waitFor()
    expect(posted).toStrictEqual([{ name: "Studio" }, { name: "Reconciled" }])
    const catalogue = await page.request.get(`${teams}${opened}`)
    expect(catalogue.status()).toBe(200)
    const { organizationId, teams: persisted } = (await catalogue.json()) as {
      organizationId: string
      teams: { id: string; name: string; canListMembers: boolean }[]
    }
    expect(organizationId).toBe(opened)
    expect(persisted).toStrictEqual([
      { ...studio.team, canListMembers: false },
      { id: expect.any(String), name: "Reconciled", canListMembers: false }
    ])
    const own = await page.request.get(`${settings}/user-teams/${opened}`)
    expect(own.status()).toBe(200)
    expect(await own.json()).toStrictEqual({
      organizationId: opened,
      teams: []
    })
    expect(await actor.selection()).toStrictEqual(before)
  })
}, 45_000)

it("renames the exact opened team by keyboard and reloads after an unconfirmed receipt without a retry", async () => {
  await withSite(true, async (site, open) => {
    const page = await open()
    const actor = client(page, site.origin)
    const { userId } = await actor.signup("teams.rename.actor")
    const opened = await actor.create("rename-opened", "Rename opened")
    const active = await actor.create("rename-active", "Rename active")
    const fixtureTeams = site.organizationTeamFixture
    if (!fixtureTeams) throw new Error("Missing in-process team fixture")
    const headers = await actor.headers()
    const seed = async (organizationId: string) => {
      const team = await fixtureTeams.createTeam({
        headers,
        body: { organizationId, name: "Matching team" }
      })
      await fixtureTeams.addTeamMember({
        headers,
        body: { organizationId, teamId: team.id, userId }
      })
      return team
    }
    const target = await seed(opened)
    const other = await seed(active)
    await fixtureTeams.setActiveTeam({ headers, body: { teamId: other.id } })
    const before = await actor.selection()
    expect(before).toMatchObject({
      activeOrganizationId: active,
      activeTeamId: other.id
    })
    const path = `${settings}/team-rename/${opened}/${target.id}`
    const rosterPath = `${settings}/team-roster/${opened}/${target.id}`
    const snapshot = async (url: string) => {
      const response = await page.request.get(url)
      expect(response.status()).toBe(200)
      return (await response.json()) as unknown
    }
    const rosterBefore = await snapshot(rosterPath)
    const activeBefore = await snapshot(`${teams}${active}`)
    const pending = Promise.withResolvers<Route>()
    const writes: { path: string; input: unknown }[] = []
    let persistedStatus: number | undefined
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      if (request.method() !== "POST") return route.continue()
      const location = new URL(request.url()).pathname
      writes.push({ path: location, input: request.postDataJSON() })
      if (location !== path) return route.abort()
      if (writes.length === 1) {
        pending.resolve(route)
        return
      }
      if (writes.length === 2) {
        const saved = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        persistedStatus = saved.status()
        await saved.dispose()
        return route.fulfill({ status: 503, json: { code: "UNCONFIRMED" } })
      }
      return route.abort()
    })
    expect(
      (await page.goto(pagePath("rename-opened", "teams")))?.status()
    ).toBe(200)
    const panel = page.getByRole("region", { name: "Teams", exact: true })
    const rename = (name: string) =>
      panel.getByRole("button", { name: `Rename ${name}`, exact: true })
    const dialog = page.getByRole("dialog", {
      name: "Rename team",
      exact: true
    })
    const field = dialog.getByRole("textbox", { name: "Name", exact: true })
    const save = dialog.getByRole("button", {
      name: "Save changes",
      exact: true
    })
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
    const focusIs = (button: ReturnType<typeof rename>) =>
      button.evaluate((element) => element === document.activeElement)
    const trigger = rename(target.name)
    await trigger.focus()
    await page.keyboard.press("Enter")
    expect(await field.inputValue()).toBe(target.name)
    expect(await focusIs(field)).toBe(true)
    await field.fill("Discarded")
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect.poll(() => focusIs(trigger)).toBe(true)
    await page.keyboard.press("Enter")
    expect(await field.inputValue()).toBe(target.name)
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await expect.poll(() => focusIs(trigger)).toBe(true)
    expect(writes).toStrictEqual([])

    await page.keyboard.press("Enter")
    await field.fill("  ")
    await field.press("Enter")
    await dialog
      .getByRole("alert")
      .getByText("Enter a team name.", { exact: true })
      .waitFor()
    expect(writes).toStrictEqual([])
    await field.fill("  Opened rename  ")
    await field.press("Enter")
    const held = await pending.promise
    expect(await save.isDisabled()).toBe(true)
    await page.keyboard.press("Escape")
    expect(await dialog.isVisible()).toBe(true)
    await dialog.locator("form").evaluate((element) => {
      if (element instanceof HTMLFormElement) element.requestSubmit()
    })
    expect(writes).toStrictEqual([{ path, input: { name: "Opened rename" } }])
    await held.continue()
    await dialog.waitFor({ state: "hidden" })
    const renamedTrigger = rename("Opened rename")
    await renamedTrigger.waitFor()
    await expect.poll(() => focusIs(renamedTrigger)).toBe(true)

    await page.keyboard.press("Enter")
    await field.fill("  Persisted despite uncertainty  ")
    await field.press("Enter")
    await dialog
      .getByRole("alert")
      .getByText(
        "Could not confirm rename. Check the team list before trying again.",
        { exact: true }
      )
      .waitFor()
    expect(await field.inputValue()).toBe("  Persisted despite uncertainty  ")
    expect(await save.isDisabled()).toBe(true)
    expect(persistedStatus).toBe(200)
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await rename("Persisted despite uncertainty").waitFor()
    expect(writes).toStrictEqual([
      { path, input: { name: "Opened rename" } },
      { path, input: { name: "Persisted despite uncertainty" } }
    ])
    expect(await snapshot(`${settings}/user-teams/${opened}`)).toStrictEqual({
      organizationId: opened,
      teams: [{ id: target.id, name: "Persisted despite uncertainty" }]
    })
    expect(await snapshot(rosterPath)).toStrictEqual(rosterBefore)
    expect(await snapshot(`${teams}${active}`)).toStrictEqual(activeBefore)
    expect(await actor.selection()).toStrictEqual(before)
  })
}, 45_000)

it("confirms the exact opened team, refreshes after removal or uncertainty, and reports active and last team restrictions", async () => {
  await withSite(true, async (site, open) => {
    const page = await open()
    const actor = client(page, site.origin)
    const { userId } = await actor.signup("teams.delete.actor")
    const opened = await actor.create("delete-opened", "Delete opened")
    const active = await actor.create("delete-active", "Delete active")
    const fixtureTeams = site.organizationTeamFixture
    if (!fixtureTeams) throw new Error("Missing in-process team fixture")
    const headers = await actor.headers()
    const seed = async (organizationId: string, name: string) => {
      const team = await fixtureTeams.createTeam({
        headers,
        body: { organizationId, name }
      })
      await fixtureTeams.addTeamMember({
        headers,
        body: { organizationId, teamId: team.id, userId }
      })
      return team
    }
    const target = await seed(opened, "Design")
    const uncertain = await seed(opened, "Research")
    const kept = await seed(opened, "Support")
    const other = await seed(active, "Design")
    await seed(active, "Other retained")
    await fixtureTeams.setActiveTeam({ headers, body: { teamId: other.id } })
    const before = await actor.selection()
    expect(before).toMatchObject({
      activeOrganizationId: active,
      activeTeamId: other.id
    })
    const removal = (org: string, id: string) =>
      `${settings}/team-removal/${org}/${id}`
    const rosterPath = `${settings}/team-roster/${opened}/`
    const snapshot = async (path: string) => {
      const response = await page.request.get(path)
      expect(response.status()).toBe(200)
      return (await response.json()) as unknown
    }
    const activeBefore = await snapshot(`${teams}${active}`)
    const peopleBefore = await snapshot(`${settings}/people/${opened}`)
    const keptRoster = await snapshot(`${rosterPath}${kept.id}`)
    const pending = Promise.withResolvers<Route>()
    const writes: { path: string; input: unknown }[] = []
    const reads: string[] = []
    let persistedStatus: number | undefined
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (request.method() === "GET") reads.push(path)
      if (request.method() !== "POST") return route.continue()
      writes.push({ path, input: request.postDataJSON() })
      if (
        path === removal(opened, target.id) &&
        writes.filter((write) => write.path === path).length === 1
      ) {
        pending.resolve(route)
        return
      }
      if (path === removal(opened, uncertain.id)) {
        // The real fixture removes the team, but the browser loses the acknowledgement.
        const saved = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        persistedStatus = saved.status()
        await saved.dispose()
        return route.fulfill({ status: 503, json: { code: "UNCONFIRMED" } })
      }
      return route.continue()
    })
    expect(
      (await page.goto(pagePath("delete-active", "teams")))?.status()
    ).toBe(200)
    const panel = page.getByRole("region", { name: "Teams", exact: true })
    const remove = (name: string) =>
      panel.getByRole("button", { name: `Delete ${name}`, exact: true })
    const dialog = page.getByRole("alertdialog", {
      name: "Delete team",
      exact: true
    })
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
    const confirm = dialog.getByRole("button", {
      name: "Delete team",
      exact: true
    })
    const refresh = panel.getByRole("button", {
      name: "Refresh teams",
      exact: true
    })
    const focusIs = (locator: ReturnType<typeof remove>) =>
      locator.evaluate((element) => element === document.activeElement)
    await remove(other.name).click()
    await confirm.click()
    await dialog
      .getByRole("alert")
      .getByText("You cannot delete the active team.", { exact: true })
      .waitFor()
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await remove(other.name).waitFor()

    expect(
      (await page.goto(pagePath("delete-opened", "teams")))?.status()
    ).toBe(200)
    const trigger = remove(target.name)
    await trigger.focus()
    await page.keyboard.press("Enter")
    await dialog.getByText(target.name, { exact: true }).waitFor()
    expect(await focusIs(cancel)).toBe(true)
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect.poll(() => focusIs(trigger)).toBe(true)
    await page.keyboard.press("Enter")
    await cancel.waitFor()
    await page.keyboard.press("Enter")
    await dialog.waitFor({ state: "hidden" })
    await expect.poll(() => focusIs(trigger)).toBe(true)
    const activeWrite = { path: removal(active, other.id), input: {} }
    expect(writes).toStrictEqual([activeWrite])

    await page.keyboard.press("Enter")
    await confirm.click()
    const held = await pending.promise
    expect(await confirm.isDisabled()).toBe(true)
    await page.keyboard.press("Escape")
    expect(await dialog.isVisible()).toBe(true)
    await dialog.locator("form").evaluate((element) => {
      if (element instanceof HTMLFormElement) element.requestSubmit()
    })
    const targetWrite = { path: removal(opened, target.id), input: {} }
    expect(writes).toStrictEqual([activeWrite, targetWrite])
    await held.continue()
    await dialog.waitFor({ state: "hidden" })
    await remove(kept.name).waitFor()
    expect(await remove(target.name).count()).toBe(0)
    await expect.poll(() => focusIs(refresh)).toBe(true)

    await remove(uncertain.name).click()
    const beforeReads = reads.filter(
      (path) => path === `${teams}${opened}`
    ).length
    await confirm.click()
    await dialog
      .getByRole("alert")
      .getByText(
        "Could not confirm deletion. Check the team list before trying again.",
        { exact: true }
      )
      .waitFor()
    expect(await confirm.isDisabled()).toBe(true)
    expect(persistedStatus).toBe(200)
    await expect
      .poll(() => reads.filter((path) => path === `${teams}${opened}`).length)
      .toBe(beforeReads + 1)
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await remove(kept.name).waitFor()
    expect(await remove(uncertain.name).count()).toBe(0)
    await remove(kept.name).click()
    await confirm.click()
    await dialog
      .getByRole("alert")
      .getByText("The last team in this organization cannot be deleted.", {
        exact: true
      })
      .waitFor()
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await remove(kept.name).waitFor()
    expect(writes).toStrictEqual([
      activeWrite,
      targetWrite,
      { path: removal(opened, uncertain.id), input: {} },
      { path: removal(opened, kept.id), input: {} }
    ])
    expect(await snapshot(`${settings}/user-teams/${opened}`)).toStrictEqual({
      organizationId: opened,
      teams: [{ id: kept.id, name: kept.name }]
    })
    for (const id of [target.id, uncertain.id]) {
      const response = await page.request.get(`${rosterPath}${id}`)
      expect(response.status()).toBe(404)
      expect(await response.json()).toStrictEqual({ code: "NOT_FOUND" })
    }
    expect(await snapshot(`${rosterPath}${kept.id}`)).toStrictEqual(keptRoster)
    expect(await snapshot(`${settings}/people/${opened}`)).toStrictEqual(
      peopleBefore
    )
    expect(await snapshot(`${teams}${active}`)).toStrictEqual(activeBefore)
    expect(await actor.selection()).toStrictEqual(before)
  })
}, 45_000)

it("pages existing members by user ID and adds without acquiring roster access or retrying an uncertain receipt", async () => {
  await withSite(true, async (site, open, readOtp) => {
    const page = await open()
    const actor = client(page, site.origin)
    const { userId } = await actor.signup("teams.add.actor")
    const opened = await actor.create("add-opened", "Add opened")
    const active = await actor.create("add-active", "Add active")
    const teamFixture = site.organizationTeamFixture
    if (!teamFixture) throw new Error("Missing in-process team fixture")
    const headers = await actor.headers()
    const team = await teamFixture.createTeam({
      headers,
      body: { organizationId: opened, name: "Design" }
    })
    const other = await teamFixture.createTeam({
      headers,
      body: { organizationId: active, name: "Other team" }
    })
    await teamFixture.addTeamMember({
      headers,
      body: { organizationId: active, teamId: other.id, userId }
    })
    await teamFixture.setActiveTeam({ headers, body: { teamId: other.id } })
    const actorBefore = await actor.selection()
    const members: { userId: string; page: Page }[] = []
    for (let index = 0; index < 11; index++) {
      const memberPage = await open()
      const member = client(memberPage, site.origin)
      const { userId: memberId, email } = await member.signup(
        `teams.add.member${index}`,
        "Same label"
      )
      const sent = await member.post(
        "/api/auth/email-otp/send-verification-otp",
        { email, type: "email-verification" }
      )
      expect(sent.status()).toBe(200)
      const otp = readOtp()
      if (!otp) throw new Error("Missing synthetic verification code")
      expect(
        (
          await member.post("/api/auth/email-otp/verify-email", { email, otp })
        ).status()
      ).toBe(200)
      const invite = await actor.post(`${settings}/people/${opened}`, { email })
      expect(invite.status()).toBe(200)
      const { invitation } = (await invite.json()) as {
        invitation: { id: string }
      }
      expect(
        (
          await member.post(`${settings}/user-invitations/accept`, {
            invitationId: invitation.id
          })
        ).status()
      ).toBe(200)
      members.push({ userId: memberId, page: memberPage })
    }
    const snapshot = async (url: string) => {
      const response = await page.request.get(url)
      expect(response.status()).toBe(200)
      return (await response.json()) as unknown
    }
    const peoplePath = `${settings}/people/${opened}`
    const rosterPath = `${settings}/team-roster/${opened}/${team.id}`
    const candidates = `${settings}/team-member-candidates/${opened}/${team.id}`
    const path = `${settings}/team-member-add/${opened}/${team.id}`
    const people = await snapshot(peoplePath)
    const otherBefore = await snapshot(`${teams}${active}`)
    expect((await page.request.get(rosterPath)).status()).toBe(404)
    const writes: unknown[] = []
    const candidateReads: string[] = []
    const rosterReads: string[] = []
    const pending = Promise.withResolvers<Route>()
    let uncertainStatus: number | undefined
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (request.method() === "GET") {
        if (url.pathname === candidates) candidateReads.push(url.search)
        if (url.pathname.startsWith(`${settings}/team-roster/`))
          rosterReads.push(url.pathname)
        return route.continue()
      }
      expect(request.method()).toBe("POST")
      expect(url.pathname).toBe(path)
      writes.push(request.postDataJSON())
      if (writes.length === 1) {
        pending.resolve(route)
        return
      }
      if (writes.length === 2) {
        const saved = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        uncertainStatus = saved.status()
        await saved.dispose()
        return route.fulfill({ status: 503, json: { code: "UNCONFIRMED" } })
      }
      return route.abort()
    })
    expect((await page.goto(pagePath("add-opened", "teams")))?.status()).toBe(
      200
    )
    const panel = page.getByRole("region", { name: "Teams", exact: true })
    const trigger = panel.getByRole("button", {
      name: "Add member to Design",
      exact: true
    })
    const dialog = page.getByRole("dialog", {
      name: "Add team member",
      exact: true
    })
    const select = dialog.getByRole("combobox", {
      name: "Organization member",
      exact: true
    })
    const more = dialog.getByRole("button", {
      name: "Load more members",
      exact: true
    })
    const submit = dialog.getByRole("button", {
      name: "Add member",
      exact: true
    })
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
    await trigger.focus()
    await page.keyboard.press("Enter")
    await more.waitFor()
    expect(
      await cancel.evaluate((element) => element === document.activeElement)
    ).toBe(true)
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() =>
        trigger.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    expect(writes).toStrictEqual([])
    await page.keyboard.press("Enter")
    await more.waitFor()
    const firstPage = await select
      .locator("option")
      .evaluateAll((options) =>
        options.flatMap((option) =>
          option instanceof HTMLOptionElement && option.value
            ? [option.value]
            : []
        )
      )
    expect(firstPage).toHaveLength(10)
    const target = members.find((member) => !firstPage.includes(member.userId))
    if (!target) throw new Error("No candidate on the second page")
    await more.click()
    await expect
      .poll(() => select.locator(`option[value="${target.userId}"]`).count())
      .toBe(1)
    const continuation = new URLSearchParams(candidateReads.at(-1))
    expect(continuation.get("after")).toBe(firstPage.at(-1))
    expect(
      await select.locator(`option[value="${target.userId}"]`).textContent()
    ).toContain(target.userId)
    await select.selectOption(target.userId)
    expect(writes).toStrictEqual([])
    await submit.click()
    const held = await pending.promise
    expect(await submit.isDisabled()).toBe(true)
    await dialog.locator("form").evaluate((element) => {
      if (element instanceof HTMLFormElement) element.requestSubmit()
    })
    expect(writes).toStrictEqual([{ userId: target.userId }])
    await held.continue()
    await dialog.getByText("Member added.", { exact: true }).waitFor()
    await more.waitFor()
    expect(await select.inputValue()).toBe("")
    expect(new URLSearchParams(candidateReads.at(-1)).has("after")).toBe(false)

    const second = members.find((member) => firstPage.includes(member.userId))
    if (!second) throw new Error("Missing a candidate on the first page")
    await select.selectOption(second.userId)
    const readsBeforeUncertainty = candidateReads.length
    await submit.click()
    await dialog
      .getByRole("alert")
      .getByText(
        "Could not confirm the assignment. Check the refreshed candidates before trying again.",
        { exact: true }
      )
      .waitFor()
    expect(uncertainStatus).toBe(200)
    expect(
      await dialog
        .getByText(`Selected member: Same label (${second.userId})`, {
          exact: true
        })
        .count()
    ).toBe(1)
    expect(await submit.isDisabled()).toBe(true)
    await expect
      .poll(() => candidateReads.length)
      .toBe(readsBeforeUncertainty + 1)
    expect(new URLSearchParams(candidateReads.at(-1)).has("after")).toBe(false)
    await dialog.locator("form").evaluate((element) => {
      if (element instanceof HTMLFormElement) element.requestSubmit()
    })
    await cancel.click()
    await dialog.waitFor({ state: "hidden" })
    await expect
      .poll(() =>
        trigger.evaluate((element) => element === document.activeElement)
      )
      .toBe(true)
    expect(
      await panel
        .getByRole("button", { name: "View members of Design", exact: true })
        .count()
    ).toBe(0)
    expect(rosterReads).toStrictEqual([])
    expect(writes).toStrictEqual([
      { userId: target.userId },
      { userId: second.userId }
    ])

    const recipientRoster = await target.page.request.get(rosterPath)
    expect(recipientRoster.status()).toBe(200)
    expect(await recipientRoster.json()).toStrictEqual({
      organizationId: opened,
      teamId: team.id,
      members: [
        { id: expect.any(String), label: "Same label" },
        { id: expect.any(String), label: "Same label" }
      ]
    })
    expect(await snapshot(peoplePath)).toStrictEqual(people)
    expect(await snapshot(`${teams}${active}`)).toStrictEqual(otherBefore)
    expect(await actor.selection()).toStrictEqual(actorBefore)
  })
}, 45_000)

it("rechecks a stale team seat once without resending, and reopens the picker after removal", async () => {
  await withSite(
    true,
    async (site, open, readOtp) => {
      const page = await open()
      const targetPage = await open()
      const owner = client(page, site.origin)
      const recipient = client(targetPage, site.origin)
      const { userId: occupant } = await owner.signup("teams.seat.operator")
      const target = await recipient.signup(
        "teams.seat.target",
        "Seat candidate"
      )
      const opened = await owner.create("stale-seat", "Stale seat")
      expect(
        (
          await recipient.post("/api/auth/email-otp/send-verification-otp", {
            email: target.email,
            type: "email-verification"
          })
        ).status()
      ).toBe(200)
      const otp = readOtp()
      if (!otp) throw new Error("Missing synthetic verification code")
      expect(
        (
          await recipient.post("/api/auth/email-otp/verify-email", {
            email: target.email,
            otp
          })
        ).status()
      ).toBe(200)
      const invite = await owner.post(`${settings}/people/${opened}`, {
        email: target.email
      })
      expect(invite.status()).toBe(200)
      const {
        invitation: { id }
      } = (await invite.json()) as { invitation: { id: string } }
      expect(
        (
          await recipient.post(`${settings}/user-invitations/accept`, {
            invitationId: id
          })
        ).status()
      ).toBe(200)
      const provider = site.organizationTeamFixture
      if (!provider) throw new Error("Missing in-process Teams fixture")
      const { id: teamId } = await provider.createTeam({
        headers: await owner.headers(),
        body: { organizationId: opened, name: "Design" }
      })
      const candidatePath = `${settings}/team-member-candidates/${opened}/${teamId}`
      const addPath = `${settings}/team-member-add/${opened}/${teamId}`
      const rosterPath = `${settings}/team-roster/${opened}/${teamId}`
      const candidateReads: string[] = []
      const writes: unknown[] = []
      const statuses: number[] = []
      let rosterReads = 0
      await page.route("**/api/**", async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.pathname === rosterPath) rosterReads++
        if (url.pathname === candidatePath) candidateReads.push(url.search)
        if (url.pathname !== addPath || request.method() !== "POST")
          return route.fallback()
        writes.push(request.postDataJSON() as unknown)
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        statuses.push(response.status())
        return route.fulfill({ response })
      })
      await page.goto(pagePath("stale-seat", "teams"))
      await page
        .getByRole("button", { name: "Add member to Design", exact: true })
        .click()
      const dialog = page.getByRole("dialog", {
        name: "Add team member",
        exact: true
      })
      const picker = dialog.getByRole("combobox", {
        name: "Organization member",
        exact: true
      })
      const submit = dialog.getByRole("button", {
        name: "Add member",
        exact: true
      })
      await picker.selectOption(target.userId)
      const fill = await owner.post(addPath, { userId: occupant })
      expect(fill.status()).toBe(200)
      await fill.dispose()
      await submit.click()
      const limit = "You have reached the member limit for this team."
      await dialog.getByText(limit, { exact: true }).waitFor()
      await dialog
        .getByText(`Selected member: Seat candidate (${target.userId})`, {
          exact: true
        })
        .waitFor()
      const refresh = dialog.getByRole("button", {
        name: "Refresh candidates",
        exact: true
      })
      await refresh.waitFor()
      expect(await picker.isDisabled()).toBe(true)
      expect(await submit.isDisabled()).toBe(true)
      await dialog.locator("form").evaluate((form) => {
        if (form instanceof HTMLFormElement) form.requestSubmit()
      })
      expect(candidateReads).toStrictEqual(["?limit=10", "?limit=10"])
      expect(writes).toStrictEqual([{ userId: target.userId }])
      expect(statuses).toStrictEqual([409])
      expect((await targetPage.request.get(rosterPath)).status()).toBe(404)
      const remove = await owner.post(
        `${settings}/team-member-remove/${opened}/${teamId}`,
        { userId: occupant }
      )
      expect(remove.status()).toBe(200)
      await remove.dispose()
      await refresh.click()
      await expect.poll(() => picker.isEnabled()).toBe(true)
      expect(await picker.inputValue()).toBe("")
      expect(await submit.isDisabled()).toBe(true)
      expect(writes).toStrictEqual([{ userId: target.userId }])
      await picker.selectOption(target.userId)
      await submit.click()
      await dialog.getByText("Member added.", { exact: true }).waitFor()
      await refresh.waitFor()
      expect(candidateReads).toStrictEqual(
        Array.from({ length: 4 }, () => "?limit=10")
      )
      expect(writes).toStrictEqual([
        { userId: target.userId },
        { userId: target.userId }
      ])
      expect(statuses).toStrictEqual([409, 200])
      expect(rosterReads).toBe(0)
      expect((await targetPage.request.get(rosterPath)).status()).toBe(200)
    },
    { maximumMembersPerTeam: 1 }
  )
}, 40_000)

it("removes the confirmed roster row and reconciles a mismatched receipt without retry", async () => {
  await withSite(true, async (site, open, readOtp) => {
    const page = await open()
    const owner = client(page, site.origin)
    const { userId: ownerId } = await owner.signup(
      "teams.rowremove.owner",
      "Roster operator"
    )
    const organizationId = await owner.create("row-remove", "Roster removal")
    const peoplePath = `${settings}/people/${organizationId}`
    const recipients: { userId: string; page: Page }[] = []
    for (const name of ["first", "second"]) {
      const recipientPage = await open()
      const recipient = client(recipientPage, site.origin)
      const user = await recipient.signup(
        `teams.rowremove.${name}`,
        "Same member"
      )
      expect(
        (
          await recipient.post("/api/auth/email-otp/send-verification-otp", {
            email: user.email,
            type: "email-verification"
          })
        ).status()
      ).toBe(200)
      const otp = readOtp()
      if (!otp) throw new Error("Missing synthetic verification code")
      expect(
        (
          await recipient.post("/api/auth/email-otp/verify-email", {
            email: user.email,
            otp
          })
        ).status()
      ).toBe(200)
      const invitation = await owner.post(peoplePath, { email: user.email })
      expect(invitation.status()).toBe(200)
      const {
        invitation: { id }
      } = (await invitation.json()) as { invitation: { id: string } }
      expect(
        (
          await recipient.post(`${settings}/user-invitations/accept`, {
            invitationId: id
          })
        ).status()
      ).toBe(200)
      recipients.push({ ...user, page: recipientPage })
    }
    const provider = site.organizationTeamFixture
    if (!provider) throw new Error("Missing in-process team fixture")
    const headers = await owner.headers()
    const seed = async (name: string) => {
      const team = await provider.createTeam({
        headers,
        body: { organizationId, name }
      })
      for (const userId of [
        ownerId,
        ...recipients.map((recipient) => recipient.userId)
      ]) {
        await provider.addTeamMember({
          headers,
          body: { organizationId, teamId: team.id, userId }
        })
      }
      return team
    }
    const main = await seed("Design")
    const kept = await seed("Research")
    const path = `${settings}/team-roster/${organizationId}/${main.id}`
    const keptPath = `${settings}/team-roster/${organizationId}/${kept.id}`
    const mutation = `${settings}/team-member-remove/${organizationId}/${main.id}`
    const snapshot = async (url: string) => {
      const response = await page.request.get(url)
      expect(response.status()).toBe(200)
      return (await response.json()) as unknown
    }
    const initial = (await snapshot(path)) as {
      members: { id: string; label: string }[]
    }
    const duplicates = initial.members.filter(
      ({ label }) => label === "Same member"
    )
    expect(duplicates).toHaveLength(2)
    const [first, second] = duplicates
    const operatorRow = initial.members.find(
      ({ label }) => label === "Roster operator"
    )
    const reader = recipients[0]?.page
    if (!first || !second || !operatorRow || !reader)
      throw new Error("Missing fixture roster assignments or reader")
    const otherBefore = await snapshot(keptPath)
    const peopleBefore = await snapshot(peoplePath)
    const selectionBefore = await owner.selection()
    await reader.goto(pagePath("row-remove", "teams"))
    await reader
      .getByRole("button", { name: "View members of Design", exact: true })
      .click()
    const readOnly = reader.getByRole("dialog", {
      name: "Team members: Design",
      exact: true
    })
    await readOnly.getByText("Roster operator", { exact: true }).waitFor()
    expect(
      await readOnly.getByRole("button", { name: /^Remove /u }).count()
    ).toBe(0)

    const writes: unknown[] = []
    const statuses: number[] = []
    let rosterReads = 0
    await page.route("**/api/**", async (route) => {
      const request = route.request()
      const { pathname } = new URL(request.url())
      if (pathname === path && request.method() === "GET") rosterReads++
      if (pathname !== mutation || request.method() !== "POST")
        return route.fallback()
      writes.push(request.postDataJSON() as unknown)
      const response = await route.fetch()
      statuses.push(response.status())
      if (writes.length !== 2) return route.fulfill({ response })
      const receipt = (await response.json()) as {
        organizationId: string
        teamId: string
        userId: string
        teamMemberId: string
        action: string
      }
      expect(receipt.teamMemberId).toBe(first.id)
      await response.dispose()
      return route.fulfill({
        status: 200,
        json: { ...receipt, teamMemberId: second.id }
      })
    })
    await page.goto(pagePath("row-remove", "teams"))
    const trigger = page.getByRole("button", {
      name: "View members of Design",
      exact: true
    })
    await trigger.click()
    const roster = page.getByRole("dialog", {
      name: "Team members: Design",
      exact: true
    })
    const close = roster.getByRole("button", { name: "Close", exact: true })
    const duplicateActions = roster.getByRole("button", {
      name: "Remove Same member",
      exact: true
    })
    const rowDialog = page.getByRole("alertdialog", {
      name: "Remove team member",
      exact: true
    })
    const cancel = rowDialog.getByRole("button", {
      name: "Cancel",
      exact: true
    })
    const confirm = rowDialog.getByRole("button", {
      name: "Remove member",
      exact: true
    })
    const focused = (control: typeof close) =>
      expect
        .poll(() =>
          control.evaluate((element) => element === document.activeElement)
        )
        .toBe(true)
    await duplicateActions.nth(0).click()
    await rowDialog.getByText("Same member", { exact: true }).waitFor()
    await rowDialog.getByText("Design", { exact: true }).waitFor()
    await focused(cancel)
    await page.keyboard.press("Escape")
    await rowDialog.waitFor({ state: "hidden" })
    await focused(duplicateActions.nth(0))
    expect(writes).toStrictEqual([])
    expect(await snapshot(path)).toStrictEqual(initial)

    await duplicateActions.nth(1).click()
    await confirm.click()
    await roster.getByText("Member removed.", { exact: true }).waitFor()
    await focused(close)
    await expect.poll(() => duplicateActions.count()).toBe(1)
    expect(((await snapshot(path)) as typeof initial).members).toStrictEqual(
      initial.members.filter(({ id }) => id !== second.id)
    )
    const readsBefore = rosterReads
    await duplicateActions.click()
    await confirm.click()
    await roster
      .getByText(
        "Could not confirm removal. Check the refreshed roster before trying again.",
        { exact: true }
      )
      .waitFor()
    await expect.poll(() => duplicateActions.count()).toBe(0)
    await expect.poll(() => rosterReads).toBe(readsBefore + 1)
    await focused(close)
    expect(((await snapshot(path)) as typeof initial).members).toStrictEqual([
      operatorRow
    ])
    expect(writes).toStrictEqual([
      { teamMemberId: second.id },
      { teamMemberId: first.id }
    ])
    expect(statuses).toStrictEqual([200, 200])

    await roster
      .getByRole("button", { name: "Remove Roster operator", exact: true })
      .click()
    await provider.removeTeamMember({
      headers,
      body: { organizationId, teamId: main.id, userId: ownerId }
    })
    await confirm.click()
    await roster
      .getByText("You do not have access to remove this team member.", {
        exact: true
      })
      .waitFor()
    expect(
      await roster.getByText("Roster operator", { exact: true }).count()
    ).toBe(0)
    expect(await rowDialog.count()).toBe(0)
    expect(statuses).toStrictEqual([200, 200, 404])
    expect(writes).toStrictEqual([
      { teamMemberId: second.id },
      { teamMemberId: first.id },
      { teamMemberId: operatorRow.id }
    ])
    expect(await snapshot(keptPath)).toStrictEqual(otherBefore)
    expect(await snapshot(peoplePath)).toStrictEqual(peopleBefore)
    expect(await owner.selection()).toStrictEqual(selectionBefore)
  })
}, 45_000)
