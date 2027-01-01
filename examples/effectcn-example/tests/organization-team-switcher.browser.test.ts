import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Route } from "playwright"
import { build } from "vite"
import { expect, it } from "vitest"
import { fixture, startExample } from "../server/example"

const settings = "/api/auth/organization-settings"
const userTeams = `${settings}/user-teams/`
const fixtureEntry = "virtual:team-switcher-fixture"
const fixtureSource = `
import { Effect } from 'effect'
import { BrowserHost } from 'effect/ui/html'
import { TeamSwitcher } from '/src/components/auth/organization/team-switcher.ts'
import { teamSwitcherLayer } from '/src/components/auth/organization/team-switcher-live.ts'
import '/src/styles.css'
const root = document.querySelector('#app')
const { id: organizationId } = JSON.parse(decodeURIComponent(root.dataset.organizationContext))
const output = document.createElement('output')
output.setAttribute('aria-label', 'Application team')
output.value = 'none'
root.replaceChildren()
root.after(output)
Effect.runFork(Effect.scoped(Effect.gen(function* () {
  const mounted = yield* BrowserHost.mountEffect(TeamSwitcher, { organizationId, teamId: null }, root, {
    onEmit: ({ organizationId: target, teamId }) => {
      if (target !== organizationId) throw new Error('Selection escaped its scope')
      output.value = teamId ?? 'none'
      mounted.setProps({ organizationId, teamId })
    }
  })
  return yield* Effect.never
})).pipe(Effect.provide(teamSwitcherLayer())))
`

async function bundle() {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-team-switcher-"))
  try {
    const built = await build({
      cacheDir,
      configLoader: "runner",
      publicDir: false,
      logLevel: "warn",
      plugins: [
        {
          name: "team-switcher-fixture",
          resolveId: (id) => (id === fixtureEntry ? `\0${id}` : undefined),
          load: (id) => (id === `\0${fixtureEntry}` ? fixtureSource : undefined)
        }
      ],
      build: {
        write: false,
        rolldownOptions: {
          input: fixtureEntry,
          output: { entryFileNames: "team-fixture.js" }
        }
      }
    })
    if (!("output" in built))
      throw new Error("Expected a standalone fixture bundle")
    return built.output
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
}

it("reads persisted teams for the opened route and changes only application selection by keyboard", async () => {
  const assets = await bundle()
  const css = assets
    .filter((asset) => asset.fileName.endsWith(".css"))
    .map((asset) => `<link rel="stylesheet" href="/${asset.fileName}">`)
    .join("")
  const server = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    enableOrganizationTeams: true,
    renderOrganizationDocument: () =>
      Promise.resolve(
        `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1">${css}</head><body><main id="app"></main><script type="module" src="/team-fixture.js"></script></body></html>`
      )
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath
        ? { executablePath, args: ["--disable-background-networking"] }
        : {}
    )
    try {
      const page = await browser.newPage({
        baseURL: server.origin,
        viewport: { width: 390, height: 844 }
      })
      page.setDefaultTimeout(3000)
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      const sessionPath = "/api/auth/get-session?disableRefresh=true"
      const post = (path: string, data: unknown) =>
        page.request.post(path, { data, headers: { Origin: server.origin } })
      const signup = await post("/api/auth/sign-up/email", {
        name: "Team viewer",
        username: "team.viewer",
        email: "team-viewer@example.test",
        password: fixture.password
      })
      expect(signup.status()).toBe(200)
      const { user } = (await signup.json()) as { user: { id: string } }
      const createOrganization = async (slug: string) => {
        const response = await post(settings, {
          action: "create",
          name: slug,
          slug
        })
        expect(response.status()).toBe(200)
        const { activeOrganizationId } = (await response.json()) as {
          activeOrganizationId: string
        }
        return activeOrganizationId
      }
      const opened = await createOrganization("opened-team-preview")
      const active = await createOrganization("active-team-preview")
      const teamFixture = server.organizationTeamFixture
      if (!teamFixture) throw new Error("Fixture team methods unavailable")
      const headers = new Headers({
        Cookie: (await page.context().cookies(server.origin))
          .map(({ name, value }) => `${name}=${value}`)
          .join("; ")
      })
      const createTeam = (organizationId: string, name: string) =>
        teamFixture.createTeam({ headers, body: { organizationId, name } })
      const seed = async (organizationId: string, name: string) => {
        const team = await createTeam(organizationId, name)
        await teamFixture.addTeamMember({
          headers,
          body: { organizationId, teamId: team.id, userId: user.id }
        })
        return team.id
      }
      const design = await seed(opened, "Design studio")
      await createTeam(opened, "No membership")
      const other = await seed(active, "Other organization team")
      await teamFixture.setActiveTeam({ headers, body: { teamId: other } })
      const readSelection = async () => {
        const response = await page.request.get(sessionPath)
        expect(response.status()).toBe(200)
        const { session } = (await response.json()) as {
          session: {
            activeOrganizationId: string
            activeTeamId: string
            updatedAt: string
          }
        }
        return [
          session.activeOrganizationId,
          session.activeTeamId,
          session.updatedAt
        ]
      }
      const before = await readSelection()
      expect(before.slice(0, 2)).toStrictEqual([active, other])
      const fixtureRead = Promise.withResolvers<Route>()
      const calls: string[] = []
      await page.context().route("**/*", async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        if (url.origin !== server.origin) {
          errors.push(`Unexpected origin: ${url.origin}`)
          return route.abort()
        }
        const asset = assets.find(
          (output) => url.pathname === `/${output.fileName}`
        )
        if (asset?.type === "chunk")
          return route.fulfill({
            contentType: "text/javascript",
            body: asset.code
          })
        if (asset && url.pathname.endsWith(".css"))
          return route.fulfill({
            contentType: "text/css",
            body: String(asset.source)
          })
        if (
          asset &&
          url.pathname.endsWith(".woff2") &&
          typeof asset.source !== "string"
        )
          return route.fulfill({
            contentType: "font/woff2",
            body: Buffer.from(asset.source)
          })
        if (url.pathname.startsWith("/api/")) {
          calls.push(`${request.method()} ${url.pathname}${url.search}`)
          if (calls.length === 1 && url.pathname === `${userTeams}${opened}`) {
            fixtureRead.resolve(route)
            return
          }
        }
        return route.continue()
      })
      const documentResponse = await page.goto(
        "/organization/@opened-team-preview/settings"
      )
      expect(documentResponse?.status()).toBe(200)
      const loading = page.getByRole("button", {
        name: "Switch team: Loading teams…",
        exact: true
      })
      await loading.waitFor()
      expect(await loading.isDisabled()).toBe(true)
      await (await fixtureRead.promise).continue()
      const trigger = (name: string) =>
        page.getByRole("button", { name: `Switch team: ${name}`, exact: true })
      const menu = page.getByRole("menu")
      const choice = (name: string) =>
        menu.getByRole("menuitemradio", { name, exact: true })
      const state = page.getByLabel("Application team", { exact: true })
      const assertFocus = async (name: string) => {
        await expect
          .poll(() =>
            trigger(name).evaluate(
              (el) =>
                document.activeElement === el && el.matches(":focus-visible")
            )
          )
          .toBe(true)
      }
      await trigger("Select team").waitFor()
      expect(await trigger("Select team").isEnabled()).toBe(true)
      // The route fixture's switcher is the first interactive element.
      await page.keyboard.press("Tab")
      await assertFocus("Select team")
      await page.keyboard.press("ArrowDown")
      await choice("Design studio").waitFor()
      expect(
        await menu.getByRole("menuitemradio").allTextContents()
      ).toStrictEqual(["All teams", "Design studio"])
      expect(await choice("All teams").getAttribute("aria-checked")).toBe(
        "true"
      )
      await page.keyboard.press("ArrowDown")
      await page.keyboard.press("Enter")
      await menu.waitFor({ state: "hidden" })
      await assertFocus("Design studio")
      expect(await state.textContent()).toBe(design)
      await page.setViewportSize({ width: 1280, height: 844 })
      await page.keyboard.press("ArrowDown")
      await choice("Design studio").waitFor()
      expect(await choice("Design studio").getAttribute("aria-checked")).toBe(
        "true"
      )
      await page.keyboard.press("Escape")
      await menu.waitFor({ state: "hidden" })
      await assertFocus("Design studio")
      await page.keyboard.press("ArrowDown")
      await choice("All teams").waitFor()
      await page.keyboard.press("Enter")
      await menu.waitFor({ state: "hidden" })
      await assertFocus("Select team")
      expect(await state.textContent()).toBe("none")
      expect(calls).toStrictEqual([`GET ${userTeams}${opened}`])
      expect(await readSelection()).toStrictEqual(before)
      expect(errors).toStrictEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await server.close()
  }
}, 35_000)
