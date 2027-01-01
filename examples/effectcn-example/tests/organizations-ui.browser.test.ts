import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { expect, it, onTestFinished } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

it.each([
  {},
  { slugPrefix: "~", hideSlug: true },
  { slugPrefix: "", hideSlug: false }
])(
  "switches the session from the list and navigates from organization pages with options %j",
  verifyOrganizationNavigation,
  30_000
)

it("demonstrates the switcher’s settings destinations without navigating the preview", async () => {
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-switcher-preview-browser-")
  )
  onTestFinished(() => rm(viteCacheDir, { recursive: true, force: true }))
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture",
    viteCacheDir
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      await page.goto(`${site.origin}/auth/sign-in`)
      const before = page.url()
      await page.addScriptTag({
        type: "module",
        content: `import { renderOrganizationSwitcherPreview } from "/src/stories/organization/organization-switcher-preview.ts";
          document.body.append(renderOrganizationSwitcherPreview());`
      })
      const acme = page.getByRole("button", {
        name: "Switch organization: Acme Labs"
      })
      await acme.press("ArrowDown")
      const managing = page.getByRole("menuitem", {
        name: "Manage",
        exact: true
      })
      await managing.waitFor({ timeout: 1500 })
      await page.keyboard.press("Enter")
      const feedback = page
        .getByRole("status")
        .filter({ hasText: "/organization/@acme-labs/settings" })
      await feedback.waitFor({ timeout: 1500 })
      expect(page.url()).toBe(before)
      expect(await acme.getAttribute("aria-expanded")).toBe("false")

      await acme.press("ArrowDown")
      await page
        .getByRole("menuitem", { name: "Personal", exact: true })
        .press("Enter")
      await page
        .getByRole("button", { name: "Switch organization: Personal" })
        .press("ArrowDown")
      const settings = page.getByRole("menuitem", {
        name: "Settings",
        exact: true
      })
      expect(await settings.getAttribute("href")).toBe("/settings/account")
      await settings.click()
      await page
        .getByRole("status")
        .filter({ hasText: "/settings/account" })
        .waitFor()
      expect(page.url()).toBe(before)
      expect(page.context().pages()).toHaveLength(1)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}, 15_000)

async function verifyOrganizationNavigation(organizationOptions: {
  readonly hideSlug?: boolean
  readonly slugPrefix?: string
}) {
  const prefix = organizationOptions.slugPrefix ?? "@"
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-organizations-ui-browser-")
  )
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
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 }
      })
      const signup = async (target: Page, owner: "north" | "west") => {
        const response = await target.request.post(
          `${site.origin}/api/auth/sign-up/email`,
          {
            headers: { Origin: site.origin },
            data: {
              name: `Synthetic Owner ${owner}`,
              username: `fixture.${owner}owner`,
              email: `fixture-${owner}-owner@example.test`,
              password: fixture.password
            }
          }
        )
        expect(response.status()).toBe(200)
      }
      await signup(page, "north")
      await page.goto(`${site.origin}/settings/security`)
      await page
        .getByRole("heading", { name: "Active sessions", exact: true })
        .waitFor()
      await page
        .getByRole("navigation", { name: "Settings" })
        .getByRole("link", { name: "Organizations", exact: true })
        .click()
      expect(new URL(page.url()).pathname).toBe("/settings/organizations")
      const settings = page.getByRole("navigation", { name: "Settings" })
      expect(
        await settings
          .getByRole("link", { name: "Organizations" })
          .getAttribute("aria-current")
      ).toBe("page")
      await page.getByRole("heading", { name: "No organizations" }).waitFor()
      const switcherMenu = page.getByRole("menu", {
        name: /^Switch organization:/u
      })
      const headerCreate = switcherMenu.getByRole("menuitem", {
        name: "Create organization",
        exact: true
      })
      await page
        .getByRole("button", {
          name: "Switch organization: No active organization"
        })
        .press("ArrowDown")
      await headerCreate.waitFor()
      expect(await switcherMenu.getByRole("separator").count()).toBe(1)
      await headerCreate.press("Escape")

      const create = async (
        target: Page,
        name: string,
        slug: string,
        from: "list" | "empty" | "switcher" = "list"
      ) => {
        if (from === "switcher") {
          await target
            .getByRole("button", { name: /switch organization:/iu })
            .press("ArrowDown")
          await target
            .getByRole("menuitem", { name: "Create organization", exact: true })
            .press("Enter")
        } else {
          const trigger = target.getByRole("button", {
            name: "Create organization",
            exact: true
          })
          await (from === "empty" ? trigger.last() : trigger.first()).click()
        }
        const dialog = target.getByRole("dialog", {
          name: "Create organization"
        })
        await dialog
          .getByRole("textbox", { name: "Name", exact: true })
          .fill(name)
        const slugInput = dialog.getByRole("textbox", {
          name: "Slug",
          exact: true
        })
        const hidden = organizationOptions.hideSlug ?? from === "switcher"
        expect(await slugInput.count()).toBe(hidden ? 0 : 1)
        const checkSlug = async () => {
          await expect.poll(() => slugInput.inputValue()).toBe(slug)
          const addon = slugInput
            .locator("..")
            .locator('span[aria-hidden="true"]')
          expect(await addon.allTextContents()).toStrictEqual(
            prefix ? [prefix] : []
          )
          expect(await addon.isVisible()).toBe(Boolean(prefix))
        }
        if (!hidden) await checkSlug()
        const saved = target.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              "/api/auth/organization-settings" &&
            response.request().method() === "POST"
        )
        await dialog
          .getByRole("button", { name: "Create organization", exact: true })
          .click()
        const response = await saved
        expect(response.status()).toBe(200)
        expect(await response.json()).toMatchObject({
          organizations: expect.arrayContaining([
            { id: expect.any(String), name, slug }
          ])
        })
        await dialog.waitFor({ state: "hidden" })
        await target
          .getByRole("link", { name: `Manage ${name}`, exact: true })
          .waitFor()
      }

      await create(page, "North Studio", "north-studio", "empty")
      await create(page, "South Studio", "south-studio")
      const active = (name: string) =>
        page.getByRole("button", { name: `Switch organization: ${name}` })
      const south = active("South Studio")
      const accountMenu = page
        .locator("#account-menu")
        .getByRole("button", { name: "Account", exact: true })
      await accountMenu.waitFor()
      expect(await south.getAttribute("aria-haspopup")).toBe("menu")
      const showSwitcherSlug = organizationOptions.hideSlug === false
      const checkSwitcherSlug = async (
        row: ReturnType<Page["getByRole"]>,
        slug: string,
        visible: boolean
      ) => {
        const subtitle = row.getByText(`${prefix}${slug}`, { exact: true })
        expect
          .soft(visible ? await subtitle.isVisible() : await subtitle.count())
          .toBe(visible ? true : 0)
      }
      await checkSwitcherSlug(south, "south-studio", showSwitcherSlug)
      expect(
        await south.evaluate((element) => {
          const style = getComputedStyle(element)
          return {
            height: style.height,
            radius: style.borderRadius,
            textSize: style.fontSize,
            padding: [style.paddingInlineStart, style.paddingInlineEnd],
            border: [style.borderInlineStartWidth, style.borderInlineEndWidth]
          }
        })
      ).toStrictEqual({
        height: "50px",
        radius: "10px",
        textSize: "14px",
        padding: ["7px", "7px"],
        border: ["1px", "1px"]
      })
      expect(
        await page
          .locator("#app")
          .getByRole("button", { name: /switch organization/iu })
          .count()
      ).toBe(0)
      const select = async (from: string, to: string) => {
        await active(from).press("ArrowDown")
        const item = page.getByRole("menuitem", { name: to, exact: true })
        await item.waitFor()
        await item.press("Enter")
      }
      await south.press("ArrowDown")
      const northItem = page.getByRole("menuitem", {
        name: "North Studio",
        exact: true
      })
      await northItem.waitFor()
      await checkSwitcherSlug(northItem, "north-studio", showSwitcherSlug)
      await checkSwitcherSlug(
        page.getByRole("menu"),
        "south-studio",
        showSwitcherSlug
      )
      await northItem.press("Escape")
      await expect
        .poll(() =>
          south.evaluate((element) => element === document.activeElement)
        )
        .toBe(true)
      await select("South Studio", "North Studio")
      await active("North Studio").waitFor()
      await page.reload()
      await active("North Studio").waitFor()
      const readMemberships = async (): Promise<unknown> => {
        const response = await page.request.get(
          `${site.origin}/api/auth/organization-settings`
        )
        expect(response.status()).toBe(200)
        return response.json()
      }
      const memberships = await readMemberships()

      const manage = page.getByRole("link", {
        name: "Manage South Studio",
        exact: true
      })
      expect(await manage.getAttribute("href")).toBe(
        `/organization/${prefix}south-studio/settings`
      )
      const southPath = `/organization/${prefix}south-studio/settings`
      await active("North Studio").press("ArrowDown")
      await headerCreate.waitFor()
      expect(await switcherMenu.getByRole("separator").count()).toBe(2)
      expect(
        await headerCreate.evaluate((item) =>
          item.previousElementSibling?.getAttribute("role")
        )
      ).toBe("separator")
      await headerCreate.press("Escape")
      const checkIdentity = async (target: Page) => {
        const heading = target
          .locator("#app")
          .getByRole("heading", { name: "South Studio", exact: true })
        await heading.waitFor()
        await checkSwitcherSlug(
          heading.locator(".."),
          "south-studio",
          organizationOptions.hideSlug !== true
        )
      }
      const noJs = await browser.newPage({
        javaScriptEnabled: false,
        storageState: await page.context().storageState()
      })
      try {
        const response = await noJs.goto(`${site.origin}${southPath}`)
        expect(response?.status()).toBe(200)
        expect(new URL(noJs.url()).pathname).toBe(southPath)
        await checkIdentity(noJs)
      } finally {
        await noJs.close()
      }
      await manage.click()
      expect(new URL(page.url()).pathname).toBe(southPath)
      await page.getByRole("navigation", { name: "Organization" }).waitFor()
      await active("South Studio").waitFor()
      await checkIdentity(page)
      await checkSwitcherSlug(
        active("South Studio"),
        "south-studio",
        showSwitcherSlug
      )
      const people = page
        .getByRole("navigation", { name: "Organization" })
        .getByRole("link", { name: "People" })
      expect(await people.getAttribute("href")).toBe(
        `/organization/${prefix}south-studio/people`
      )
      expect(
        await page
          .getByRole("heading", { name: "North Studio", exact: true })
          .count()
      ).toBe(0)
      // The signed-in creator can delete this opened organization from Settings.
      await page
        .getByRole("button", { name: "Delete organization", exact: true })
        .waitFor()
      expect(await page.getByRole("button", { name: /delete/iu }).count()).toBe(
        1
      )
      expect(
        await page
          .getByRole("button", { name: /invite|edit|role|team/iu })
          .count()
      ).toBe(0)
      await people.click()
      await page.waitForURL(
        `${site.origin}/organization/${prefix}south-studio/people`
      )
      await active("South Studio").press("ArrowDown")
      const headerManage = switcherMenu.getByRole("menuitem", {
        name: "Manage",
        exact: true
      })
      await headerManage.waitFor({ timeout: 1500 })
      expect(await headerManage.count()).toBe(1)
      expect(await headerManage.getAttribute("href")).toBe(southPath)
      const gear = headerManage.locator('svg[aria-hidden="true"]')
      expect(await gear.isVisible()).toBe(true)
      expect(
        await headerManage.evaluate((item) => {
          const { height, borderTopWidth } = getComputedStyle(item)
          return { height, borderTopWidth }
        })
      ).toStrictEqual({ height: "28px", borderTopWidth: "1px" })
      await expect
        .poll(() =>
          headerManage.evaluate((item) => item === document.activeElement)
        )
        .toBe(true)
      await page.keyboard.press("Enter")
      await page.waitForURL(`${site.origin}${southPath}`)
      expect(await readMemberships()).toStrictEqual(memberships)
      await select("South Studio", "North Studio")
      await page.waitForURL(
        `${site.origin}/organization/${prefix}north-studio/settings`
      )
      await page
        .getByRole("heading", { name: "North Studio", exact: true })
        .waitFor()
      await select("North Studio", "South Studio")
      await page.waitForURL(
        `${site.origin}/organization/${prefix}south-studio/settings`
      )
      expect(await readMemberships()).toStrictEqual(memberships)
      await select("South Studio", "Personal")
      await page.waitForURL(`${site.origin}/settings/account`)
      expect(await readMemberships()).toStrictEqual(memberships)
      await page
        .getByRole("navigation", { name: "Settings" })
        .getByRole("link", { name: "Organizations", exact: true })
        .click()
      await active("North Studio").waitFor()

      const outsider = await browser.newPage()
      await signup(outsider, "west")
      await outsider.goto(`${site.origin}/settings/organizations`)
      await outsider
        .getByRole("heading", { name: "No organizations" })
        .waitFor()
      await create(outsider, "West Studio", "west-studio", "empty")
      expect(
        await outsider
          .getByRole("link", { name: /manage (north|south) studio/iu })
          .count()
      ).toBe(0)
      const nonmember = await outsider.request.get(
        `${site.origin}/organization/${prefix}north-studio/settings`,
        { headers: { Accept: "text/html" }, maxRedirects: 0 }
      )
      expect(nonmember.status()).toBe(404)
      expect(await nonmember.text()).toBe("")
      await page.reload()
      await active("North Studio").waitFor()
      expect(
        await page
          .getByRole("link", { name: "Manage West Studio", exact: true })
          .count()
      ).toBe(0)
      await create(page, "Header Studio", "header-studio", "switcher")

      const exerciseSwitcherOverride = async () => {
        await page.goto(`${site.origin}${southPath}`)
        await page.getByRole("navigation", { name: "Organization" }).waitFor()
        // Mount the public switcher with a consumer override on the same real route.
        await page.addScriptTag({
          type: "module",
          content: `import { Effect } from "/@id/effect";
          import { BrowserHost } from "/@id/effect/ui/html";
          import { OrganizationSwitcher } from "/src/components/auth/organization/organization-switcher.ts";
          import { organizationViewLayer } from "/src/components/auth/organization/live.ts";
          import { resolveOrganizationRoutes } from "/src/organization-route-config.ts";
          const organizationOptions = ${JSON.stringify(organizationOptions)};
          const routes = resolveOrganizationRoutes(organizationOptions);
          const app = Effect.gen(function* () {
            yield* BrowserHost.mountEffect(OrganizationSwitcher, {
              organizationOptions, slugPrefix: organizationOptions.slugPrefix,
              hideSlug: false, routeSlug: "south-studio"
            }, document.querySelector("#app"), {
              key: "local-override",
              onEmit: (event) => {
                if (event._tag === "NavigateToOrganization" && event.slug !== null)
                  location.assign(routes.href(event.slug, "settings"));
              }
            });
            return yield* Effect.never;
          });
          Effect.runFork(app.pipe(Effect.provide(organizationViewLayer()), Effect.scoped));`
        })
        const local = page.locator("#app").getByRole("button", {
          name: "Switch organization: South Studio",
          exact: true
        })
        await local.waitFor()
        await checkSwitcherSlug(local, "south-studio", true)
        await local.press("ArrowDown")
        await northItem.waitFor()
        await checkSwitcherSlug(northItem, "north-studio", true)
        const before = await readMemberships()
        await northItem.press("Enter")
        await page.waitForURL(
          `${site.origin}/organization/${prefix}north-studio/settings`
        )
        expect(await readMemberships()).toStrictEqual(before)
      }
      if (organizationOptions.hideSlug === true)
        await exerciseSwitcherOverride()
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}
