import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const endpoint = "/api/auth/organization-settings"
const settingsPath = "/organization/@people-north/settings"
const peoplePath = "/organization/@people-north/members"

async function expectRosterGeometry(page: Page) {
  const measurements = []
  for (const width of [390, 1000]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      await expect
        .poll(() =>
          page.evaluate(() => document.documentElement.dataset["mode"])
        )
        .toBe(colorScheme)
      for (const kind of ["Members", "Invitations"]) {
        const region = page.getByRole("region", { name: kind })
        const heading = await region
          .getByRole("heading", { name: kind })
          .evaluate((element) => {
            const style = getComputedStyle(element)
            return [style.fontSize, style.lineHeight, style.fontWeight]
          })
        const invite = await region
          .getByRole("button", { name: "Invite member", exact: true })
          .evaluate((element) => {
            const style = getComputedStyle(element)
            return [style.height, style.borderRadius]
          })
        const search = region.getByRole("searchbox", {
          name: `Search ${kind.toLowerCase()}`
        })
        const searchGeometry = await search.evaluate((element) => {
          const group = element.parentElement
          if (!group) throw new Error("Expected a search group")
          const icon = group.querySelector("svg")
          const control = getComputedStyle(element)
          const outer = getComputedStyle(group)
          return {
            placeholder: element.getAttribute("placeholder"),
            control: [
              control.height,
              control.borderRadius,
              control.borderTopWidth
            ],
            group: [outer.height, outer.borderRadius, outer.borderTopWidth],
            width: group.getBoundingClientRect().width,
            sectionWidth: element.closest("section")?.getBoundingClientRect()
              .width,
            icon: icon
              ? [getComputedStyle(icon).width, getComputedStyle(icon).height]
              : null,
            iconAtStart:
              icon !== null &&
              icon.getBoundingClientRect().right <=
                element.getBoundingClientRect().left,
            restShadow: outer.boxShadow
          }
        })
        await search.focus()
        await expect
          .poll(() =>
            search.evaluate((element) => element.matches(":focus-visible"))
          )
          .toBe(true)
        const focus = await search.evaluate((element) => {
          const group = element.parentElement
          if (!group) throw new Error("Expected a search group")
          return {
            group: getComputedStyle(group).boxShadow.includes("3px"),
            control: getComputedStyle(element).boxShadow
          }
        })
        await search.blur()
        const focusFromSearchIcon = async () => {
          await region.getByRole("group").locator("svg").click()
          await expect
            .poll(() =>
              search.evaluate((element) => element === document.activeElement)
            )
            .toBe(true)
          await search.blur()
        }
        if (width === 390 && colorScheme === "light")
          await focusFromSearchIcon()
        measurements.push({
          context: `${width}px ${colorScheme} ${kind}`,
          heading,
          invite,
          placeholder: searchGeometry.placeholder,
          control: searchGeometry.control,
          group: searchGeometry.group,
          width:
            searchGeometry.width === searchGeometry.sectionWidth
              ? "full"
              : searchGeometry.width,
          icon: searchGeometry.icon,
          iconAtStart: searchGeometry.iconAtStart,
          restShadow: searchGeometry.restShadow,
          focus
        })
      }
    }
  }
  expect(measurements).toStrictEqual(
    measurements.map(({ context }) => ({
      context,
      heading: ["14px", "20px", "600"],
      invite: ["28px", "8px"],
      placeholder: "Search...",
      control: ["32px", "0px", "0px"],
      group: ["32px", "10px", "1px"],
      width: context.startsWith("390px") ? "full" : 220,
      icon: ["16px", "16px"],
      iconAtStart: true,
      restShadow: "none",
      focus: { group: true, control: "none" }
    }))
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: "light" })
}

it("navigates from Settings to People and creates a member invitation only in the opened organization", async () => {
  const viteCacheDir = await mkdtemp(join(tmpdir(), "effectcn-people-browser-"))
  try {
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      enableOrganizationSettings: true,
      organizationOptions: {
        viewPaths: {
          settings: { organizations: "workspaces" },
          organization: { settings: "profile", people: "members" }
        }
      },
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
        const headers = { Origin: site.origin }
        const signedUp = await page.request.post(
          `${site.origin}/api/auth/sign-up/email`,
          {
            headers,
            data: {
              name: "People Owner",
              username: "people.owner",
              email: "people-owner@example.test",
              password: fixture.password
            }
          }
        )
        expect(signedUp.status()).toBe(200)
        for (const [name, slug] of [
          ["North People", "people-north"],
          ["South People", "people-south"]
        ]) {
          const created = await page.request.post(`${site.origin}${endpoint}`, {
            headers,
            data: { action: "create", name, slug }
          })
          expect(created.status()).toBe(200)
        }
        const readMemberships = async () => {
          const response = await page.request.get(`${site.origin}${endpoint}`)
          expect(response.status()).toBe(200)
          return response.json() as Promise<{
            activeOrganizationId: string
            organizations: { id: string; slug: string }[]
          }>
        }
        const before = await readMemberships()
        const north = before.organizations.find(
          ({ slug }) => slug === "people-north"
        )
        const south = before.organizations.find(
          ({ slug }) => slug === "people-south"
        )
        if (!north || !south)
          throw new Error("Expected both organization memberships")
        expect(before.activeOrganizationId).toBe(south.id)
        await page.goto(`${site.origin}${settingsPath}`)
        await page
          .getByRole("heading", { name: "Organization profile", exact: true })
          .waitFor({ timeout: 5000 })
        const people = page.getByRole("link", { name: "People", exact: true })
        await people.waitFor({ timeout: 5000 })
        await people.click()
        expect(new URL(page.url()).pathname).toBe(peoplePath)
        await page
          .getByRole("button", { name: "Switch organization: North People" })
          .waitFor()
        expect(
          await page
            .getByRole("heading", { name: "Organization profile", exact: true })
            .count()
        ).toBe(0)
        const members = page.getByRole("table", { name: "Members" })
        await members.getByText("People Owner", { exact: true }).waitFor()
        const invitations = page.getByRole("table", { name: "Invitations" })
        await invitations.getByText("No invitations yet.").waitFor()
        const invite = { name: "Invite member", exact: true }
        const trigger = page
          .getByRole("region", { name: "Members" })
          .getByRole("button", invite)
        const emptyTrigger = invitations
          .getByRole("cell")
          .getByRole("button", invite)
        expect(await trigger.count()).toBe(1)
        expect(await emptyTrigger.count()).toBe(1)
        expect(await page.getByRole("button", invite).count()).toBe(2)
        await expectRosterGeometry(page)
        const dialog = page.getByRole("dialog", invite)
        const email = dialog.getByLabel("Email", { exact: true })
        for (const opener of [trigger, emptyTrigger]) {
          await opener.click()
          await expect
            .poll(() =>
              email.evaluate((element) => element === document.activeElement)
            )
            .toBe(true)
          expect(await page.getByRole("dialog").count()).toBe(1)
          await page.keyboard.press("Escape")
          await dialog.waitFor({ state: "hidden" })
          await expect
            .poll(() =>
              opener.evaluate((element) => element === document.activeElement)
            )
            .toBe(true)
        }
        await trigger.click()
        const guest = "people-guest@example.test"
        await email.fill(guest)
        const posted = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              `${endpoint}/people/${north.id}` &&
            response.request().method() === "POST"
        )
        await dialog
          .getByRole("button", { name: "Invite member", exact: true })
          .click()
        const response = await posted
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toStrictEqual({
          email: guest
        })
        await page
          .getByRole("status")
          .getByText("Invitation created", { exact: true })
          .waitFor()
        await invitations.getByText(guest, { exact: true }).waitFor()
        expect(await emptyTrigger.count()).toBe(0)
        expect(await page.getByRole("button", invite).count()).toBe(1)
        const other = await page.request.get(
          `${site.origin}${endpoint}/people/${south.id}`
        )
        expect(other.status()).toBe(200)
        expect(await other.json()).toMatchObject({
          organizationId: south.id,
          invitations: []
        })
        expect((await readMemberships()).activeOrganizationId).toBe(south.id)
        await page.getByRole("link", { name: "Settings", exact: true }).click()
        expect(new URL(page.url()).pathname).toBe(
          "/organization/@people-north/profile"
        )
        await page.goto(`${site.origin}${settingsPath}?from=bookmark#team`)
        await page
          .getByRole("button", { name: "Switch organization: North People" })
          .press("ArrowDown")
        await page
          .getByRole("menuitem", { name: "South People" })
          .press("Enter")
        await page.waitForURL(
          `${site.origin}/organization/@people-south/profile?from=bookmark#team`
        )
        await page
          .getByRole("button", { name: "Switch organization: South People" })
          .press("ArrowDown")
        await page.getByRole("menuitem", { name: "Personal" }).press("Enter")
        await page.waitForURL(
          `${site.origin}/settings/account?from=bookmark#team`
        )
        const organizations = page.getByRole("link", {
          name: "Organizations",
          exact: true
        })
        await organizations.waitFor()
        expect(await organizations.getAttribute("href")).toBe(
          "/settings/workspaces"
        )
        await page.goto(`${site.origin}/settings/organizations`)
        const manageNorth = page.getByRole("link", {
          name: "Manage North People"
        })
        await manageNorth.waitFor()
        expect(await manageNorth.getAttribute("href")).toBe(
          "/organization/@people-north/profile"
        )
        expect(await readMemberships()).toStrictEqual(before)
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}, 30_000)
