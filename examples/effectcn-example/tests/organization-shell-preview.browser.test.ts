import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type Page } from "playwright"
import { createServer } from "vite"
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest"

let origin: string
let browser: Browser | undefined
let cleanUp: (() => Promise<void>) | undefined

beforeAll(async () => {
  const cacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-organization-preview-")
  )
  try {
    const server = await createServer({
      envDir: false,
      cacheDir,
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }
    })
    cleanUp = async () => {
      try {
        await server.close()
      } finally {
        await rm(cacheDir, { recursive: true, force: true })
      }
    }
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string")
      throw new Error("Expected a local preview server")
    origin = `http://127.0.0.1:${address.port}`
    const executablePath = process.env["CHROMIUM_PATH"]
    browser = await chromium.launch(executablePath ? { executablePath } : {})
  } catch (error) {
    if (!cleanUp) await rm(cacheDir, { recursive: true, force: true })
    throw error
  }
})

afterAll(async () => {
  try {
    await browser?.close()
  } finally {
    await cleanUp?.()
  }
})

type PreviewStory =
  | "Organization"
  | "OrganizationSettings"
  | "OrganizationPeople"
  | "OrganizationMembers"
  | "OrganizationInvitations"
type PreviewEmbed = "host" | "plain" | "foreign"

async function openPreview(story: PreviewStory, embed?: PreviewEmbed) {
  if (!browser) throw new Error("Expected a Chromium browser")
  const page = await browser.newPage({
    viewport: embed
      ? { width: 1280, height: 1000 }
      : { width: 390, height: 844 },
    serviceWorkers: "block"
  })
  page.setDefaultTimeout(7000)
  const requests: string[] = []
  const errors: string[] = []
  onTestFinished(async () => {
    await page.close()
    expect(requests).toStrictEqual([])
    expect(errors).toStrictEqual([])
  })
  page.on("pageerror", (error) => errors.push(error.message))
  const url = `${origin}/organization-preview-test.html`
  const parent = `${embed === "foreign" ? "http://foreign.example.test" : origin}/organization-preview-host.html`
  await page.route("**/*", (route) => {
    const request = route.request()
    if (embed && request.url() === parent && request.isNavigationRequest()) {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
          <div style="box-sizing:border-box;width:min(calc(100vw - 32px),${story === "Organization" || story === "OrganizationSettings" ? 656 : 836}px);border:1px solid">
            <iframe title="Organization preview" ${embed === "plain" ? "" : 'data-organization-layout="host"'} src="${url}" style="display:block;border:0;width:100%;height:var(--zaidan-story-height,680px)"></iframe>
          </div>`
      })
    }
    if (request.url() === url && request.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html data-mode="light"><meta name="viewport" content="width=device-width, initial-scale=1"><body><script type="module">
          import { ${story} as preview } from "/src/organizations.stories.ts";
          document.body.append(preview.render());
        </script></body></html>`
      })
    if (
      new URL(request.url()).origin === origin &&
      request.method() === "GET" &&
      ["script", "stylesheet", "font", "image"].includes(request.resourceType())
    )
      return route.continue()
    requests.push(`${request.method()} ${request.url()}`)
    return route.abort()
  })
  await page.goto(embed ? parent : url)
  expect(errors).toStrictEqual([])
  return page
}

async function observeLayout(page: Page, embedded: boolean) {
  const view = embedded
    ? page.frameLocator('iframe[title="Organization preview"]')
    : page
  await view
    .getByRole("button", { name: "Delete organization", exact: true })
    .waitFor()
  await view.getByRole("textbox", { name: "Slug", exact: true }).waitFor()
  return view.getByRole("main").evaluate(async (canvas) => {
    await document.fonts.ready
    const danger = canvas.querySelector('[aria-label="Organization lifecycle"]')
    const zone = danger?.parentElement
    const profile = zone?.previousElementSibling
    const profileCard = profile?.querySelector('[data-slot="card"]')
    const tabs = canvas.querySelector('[role="tablist"]')
    if (!danger || !zone || !profile || !profileCard)
      throw new Error("Expected profile and danger cards")
    const textFits = [...danger.querySelectorAll("p, button")].every(
      (element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        const card = danger.getBoundingClientRect()
        return [...range.getClientRects()].every(
          (rect) =>
            rect.left >= card.left &&
            rect.right <= card.right &&
            rect.top >= card.top &&
            rect.bottom <= card.bottom
        )
      }
    )
    const profileFields = [
      ...profileCard.querySelectorAll<HTMLInputElement>(
        'input:is([name="name"], [name="slug"])'
      )
    ]
    const profileFieldsFit =
      profileFields.length === 2 &&
      profileFields.every((field) => {
        const card = profileCard.getBoundingClientRect()
        const slug = field.name === "slug"
        const textboxFrame = slug ? field.parentElement : field
        if (!textboxFrame) return false
        const rect = textboxFrame.getBoundingClientRect()
        return (
          (slug
            ? field.value === "" && field.placeholder === "organization-slug"
            : field.value === "Acme Labs") &&
          field.scrollWidth <= field.clientWidth &&
          rect.left >= card.left &&
          rect.right <= card.right
        )
      })
    const style = getComputedStyle(canvas)
    const descriptions = [...danger.querySelectorAll("p")]
    return {
      profileFieldsFit,
      fitHeight:
        Math.ceil(canvas.getBoundingClientRect().height) === innerHeight,
      copyLineHeights: descriptions.map(
        (paragraph) => getComputedStyle(paragraph).lineHeight
      ),
      rowHeights: [
        ...danger.querySelectorAll('button[aria-haspopup="dialog"]')
      ].map((button) => {
        if (!button.parentElement)
          throw new Error("Expected the danger action row")
        return button.parentElement.getBoundingClientRect().height
      }),
      viewport: innerWidth,
      padding: [style.paddingTop, style.paddingInlineStart],
      cards: [
        profileCard.getBoundingClientRect().width,
        danger.getBoundingClientRect().width
      ],
      tabsToProfile: tabs
        ? profile.getBoundingClientRect().top -
          tabs.getBoundingClientRect().bottom
        : null,
      profileToDanger:
        zone.getBoundingClientRect().top -
        profile.getBoundingClientRect().bottom,
      horizontalOverflow: document.documentElement.scrollWidth - innerWidth,
      verticalOverflow: document.documentElement.scrollHeight - innerHeight,
      textFits,
      dangerVisible: danger.getBoundingClientRect().bottom <= innerHeight
    }
  })
}

it.each(["Organization", "OrganizationSettings"] as const)(
  "fits the opted-in %s embed to the live host layout",
  async (story) => {
    const page = await openPreview(story, "host")
    const iframe = page.getByTitle("Organization preview")
    for (const [width, viewport, padding, gap] of [
      [1280, 654, 40, 24],
      [767, 654, 40, 16],
      [768, 654, 40, 24],
      [639, 605, 16, 16],
      [640, 606, 40, 16],
      [390, 356, 16, 16]
    ] as const) {
      await page.setViewportSize({ width, height: 1000 })
      expect.soft(await page.evaluate(() => innerWidth)).toBe(width)
      await expect
        .poll(() => observeLayout(page, true), {
          timeout: 1500,
          message: `${width}px host`
        })
        .toMatchObject({
          copyLineHeights: ["24.5px", "21px", "24.5px", "21px"],
          ...(viewport === 654 ? { rowHeights: [68.5, 68.5] } : {}),
          viewport,
          padding: [`${padding}px`, `${padding}px`],
          cards: [viewport - 2 * padding, viewport - 2 * padding],
          tabsToProfile: story === "Organization" ? gap : null,
          profileToDanger: gap,
          horizontalOverflow: 0,
          verticalOverflow: 0,
          textFits: true,
          profileFieldsFit: true,
          fitHeight: true,
          dangerVisible: true
        })
    }

    // A settled frame should not keep rewriting its height in response to itself.
    expect(
      await iframe.evaluate(async (element) => {
        let updates = 0
        const observer = new MutationObserver(() => {
          updates += 1
        })
        observer.observe(element, { attributeFilter: ["style"] })
        for (let i = 0; i < 6; i += 1) {
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => {
              resolve()
            })
          })
        }
        observer.disconnect()
        return updates
      })
    ).toBe(0)

    const frame = page.frameLocator('iframe[title="Organization preview"]')
    await frame.getByRole("main").evaluate((canvas) => {
      canvas.remove()
    })
    await expect
      .poll(() =>
        iframe.evaluate((element) => element.getBoundingClientRect().height)
      )
      .toBe(680)
    await page.setViewportSize({ width: 1280, height: 1000 })
    expect(
      await iframe.evaluate((element) => element.getBoundingClientRect().height)
    ).toBe(680)
  },
  25_000
)

it.each(["plain", "foreign", "standalone"] as const)(
  "uses the local viewport for the %s preview",
  async (context) => {
    const embedded = context !== "standalone"
    const page = await openPreview(
      "Organization",
      embedded ? context : undefined
    )
    const layout = await observeLayout(page, embedded)
    const padding = embedded ? 40 : 16
    expect(layout).toMatchObject({
      viewport: embedded ? 654 : 390,
      padding: [`${padding}px`, `${padding}px`],
      tabsToProfile: 16,
      profileToDanger: 16,
      horizontalOverflow: 0,
      textFits: true,
      copyLineHeights: ["17.5px", "16px", "17.5px", "16px"]
    })
    const previewHeights = await page
      .getByTitle("Organization preview")
      .evaluateAll((elements) =>
        elements.map((element) => element.getBoundingClientRect().height)
      )
    expect(previewHeights).toStrictEqual(embedded ? [680] : [])
  },
  25_000
)

const named = (name: string) => ({ name, exact: true })
const heading = (page: Page, name: string) =>
  page.getByRole("heading", named(name))

async function expectSettings(page: Page, name: string) {
  await heading(page, "Organization profile").waitFor()
  await expect
    .poll(() => page.getByLabel("Name", { exact: true }).inputValue())
    .toBe(name)
  expect(await heading(page, "Danger zone").isVisible()).toBe(true)
  expect(await heading(page, "Members").isVisible()).toBe(false)
  expect(await heading(page, "Invitations").isVisible()).toBe(false)
}

it("navigates between Settings and People for one opened organization", async () => {
  const page = await openPreview("Organization")
  const tabs = page.getByRole("tablist", named("Organization"))
  const settings = tabs.getByRole("tab", named("Settings"))
  const people = tabs.getByRole("tab", named("People"))
  await expectSettings(page, "Acme Labs")
  expect(await settings.getAttribute("aria-selected")).toBe("true")
  expect(await people.getAttribute("aria-selected")).toBe("false")

  await page.getByLabel("Name", { exact: true }).fill("Acme Workshop")
  await page.getByRole("button", named("Save changes")).click()
  await page
    .getByText("Organization updated successfully", { exact: true })
    .waitFor()

  await settings.press("ArrowRight")
  await expect
    .poll(() => people.evaluate((tab) => document.activeElement === tab))
    .toBe(true)
  await page.keyboard.press("Enter")
  const roster = page.getByRole("tabpanel", named("People"))
  await roster.getByRole("heading", named("Members")).waitFor()
  await roster.getByText("Jane Doe", { exact: true }).waitFor()
  await roster.getByRole("heading", named("Invitations")).waitFor()
  await roster.getByText("taylor@example.test", { exact: true }).waitFor()
  expect(await settings.getAttribute("aria-selected")).toBe("false")
  expect(await people.getAttribute("aria-selected")).toBe("true")
  expect(await heading(page, "Organization profile").isVisible()).toBe(false)
  expect(await heading(page, "Danger zone").isVisible()).toBe(false)

  await settings.click()
  await expectSettings(page, "Acme Workshop")
  await page.getByRole("button", named("Delete organization")).click()
  const dialog = page.getByRole("alertdialog", named("Delete organization"))
  await dialog.getByText("Acme Workshop", { exact: true }).waitFor()
  expect(await dialog.getByText("acme", { exact: true }).isVisible()).toBe(true)
  await dialog.getByRole("button", named("Cancel")).click()
  await dialog.waitFor({ state: "detached" })
}, 25_000)

async function expectRosterLayout(page: Page) {
  const frame = page.frameLocator("iframe")
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect
      .poll(() =>
        frame.getByRole("main").evaluate((main) => ({
          inset: getComputedStyle(main).paddingLeft,
          contentWidth: main.firstElementChild?.getBoundingClientRect().width,
          fits: Math.ceil(main.getBoundingClientRect().height) === innerHeight
        }))
      )
      .toEqual({
        inset: width === 390 ? "16px" : "40px",
        contentWidth: width === 390 ? 324 : 754,
        fits: true
      })
  }
}

it("shows the representative People roster and fits both tables to the guide", async () => {
  const page = await openPreview("OrganizationPeople", "host")
  const frame = page.frameLocator("iframe")
  await frame.getByText("Jane Doe", { exact: true }).waitFor()
  await frame.getByText("John Smith", { exact: true }).waitFor()
  expect(await frame.getByRole("table").count()).toBe(2)
  for (const email of ["alex", "morgan", "taylor"]) {
    await frame.getByText(`${email}@example.test`, { exact: true }).waitFor()
  }
  await expectRosterLayout(page)
}, 25_000)

it.each(["OrganizationMembers", "OrganizationInvitations"] as const)(
  "renders only the requested %s table with authorized actions",
  async (story) => {
    const page = await openPreview(story, "host")
    const frame = page.frameLocator("iframe")
    const members = story === "OrganizationMembers"
    await frame
      .getByRole("heading", named(members ? "Members" : "Invitations"))
      .waitFor()
    expect(await frame.getByRole("table").count()).toBe(1)
    const row = frame
      .getByRole("row")
      .filter({ hasText: members ? "John Smith" : "alex@example.test" })
    if (members) {
      await row.getByRole("button", named("Change role")).click()
      const dialog = frame.getByRole("dialog")
      await dialog.getByRole("radio", named("Admin")).check()
      await dialog.getByRole("button", named("Save changes")).click()
      await row.getByText("Admin", { exact: true }).waitFor()
    } else {
      await row.getByRole("button", named("Cancel invitation")).click()
      await row.getByText("Canceled", { exact: true }).waitFor()
    }
    await expectRosterLayout(page)
  },
  25_000
)

it.each(["OrganizationPeople", "OrganizationInvitations"] as const)(
  "keeps mobile invitation Actions reachable inside %s without scrolling the document",
  async (story) => {
    const page = await openPreview(story, "host")
    await page.setViewportSize({ width: 390, height: 844 })
    const table = page
      .frameLocator("iframe")
      .getByRole("table")
      .filter({ hasText: "alex@example.test" })
    await table.waitFor()
    const layout = await table.evaluate((element) => {
      const scroller = element.parentElement
      const last = element.querySelector("thead th:last-child")
      if (!scroller || !last)
        throw new Error("Missing invitation table frame or final column")
      const overflow = document.documentElement.scrollWidth - innerWidth
      scroller.scrollLeft = scroller.scrollWidth
      const frame = scroller.getBoundingClientRect()
      const column = last.getBoundingClientRect()
      return {
        overflow,
        scrolled: scroller.scrollLeft > 0,
        lastColumn: last.textContent,
        reachable: column.left >= frame.left && column.right <= frame.right,
        documentOffset: scrollX
      }
    })
    const cancel = table.getByRole("button", named("Cancel invitation"))
    await cancel.focus()
    expect(
      await cancel.evaluate(
        (el) => document.activeElement === el && scrollX === 0
      )
    ).toBe(true)
    expect(layout).toStrictEqual({
      overflow: 0,
      scrolled: true,
      lastColumn: "Actions",
      reachable: true,
      documentOffset: 0
    })
  },
  25_000
)

it("applies permitted People actions to the local roster", async () => {
  const page = await openPreview("OrganizationPeople")
  const member = page.getByRole("row").filter({ hasText: "John Smith" })
  const invite = page.getByRole("row").filter({ hasText: "alex@example.test" })
  await member.getByRole("button", named("Change role")).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("radio", named("Admin")).check()
  await dialog.getByRole("button", named("Save changes")).click()
  await member.getByText("Admin", { exact: true }).waitFor()
  await invite.getByRole("button", named("Cancel invitation")).click()
  await invite.getByText("Canceled", { exact: true }).waitFor()
  await member.getByRole("button", named("Remove member")).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", named("Remove member"))
    .click()
  await member.waitFor({ state: "detached" })
  expect(
    await page.getByRole("row").filter({ hasText: "Demo Owner" }).isVisible()
  ).toBe(true)
}, 25_000)

it("allows the viewer to leave after another owner is appointed", async () => {
  const page = await openPreview("Organization")
  await page.getByRole("tab", named("People")).click()
  const successor = page.getByRole("row").filter({ hasText: "Jane Doe" })
  await successor.getByRole("button", named("Change role")).click()
  const roles = page.getByRole("dialog")
  await roles.getByRole("radio", named("Owner")).check()
  await roles.getByRole("button", named("Save changes")).click()
  await successor.getByText("Owner", { exact: true }).waitFor()
  const people = page.getByRole("tabpanel", named("People"))
  const settings = page.getByRole("tabpanel", named("Settings"))
  const self = people.getByRole("row").filter({ hasText: "Demo Owner" })
  const leave = named("Leave organization")
  await self.getByRole("button", leave).click()
  const confirmation = page.getByRole("alertdialog", leave)
  await confirmation.getByRole("button", named("Cancel")).click()
  await confirmation.waitFor({ state: "detached" })
  await page.getByRole("tab", named("Settings")).click()
  await settings.waitFor({ state: "visible" })
  await people.waitFor({ state: "hidden" })
  expect(await page.getByRole("tabpanel").count()).toBe(1)
  expect(await page.locator('[role="tabpanel"]:visible').count()).toBe(1)
  await settings.getByRole("button", leave).click()
  await page
    .getByRole("alertdialog")
    .getByRole("button", named("Leave organization"))
    .click()
  await page.getByText("You left the organization", { exact: true }).waitFor()
  await page.getByRole("tab", named("People")).click()
  // A previously mounted control must recheck authority after the viewer has left.
  await successor.getByRole("button", named("Change role")).click()
  await page.getByRole("alert").filter({ hasText: "permission" }).waitFor()
  expect(
    await page
      .getByRole("dialog")
      .getByRole("button", named("Save changes"))
      .count()
  ).toBe(0)
}, 25_000)

it("does not let the only synthetic owner leave via shell settings", async () => {
  const page = await openPreview("Organization")
  await page.getByRole("button", named("Leave organization")).click()
  const dialog = page.getByRole("alertdialog", named("Leave organization"))
  await dialog.getByRole("button", named("Leave organization")).click()
  await dialog.getByRole("alert").waitFor()
  expect(
    await page.getByText("You left the organization", { exact: true }).count()
  ).toBe(0)
}, 25_000)

it("mounts the singular settings composition without organization navigation", async () => {
  const page = await openPreview("OrganizationSettings")
  await expectSettings(page, "Acme Labs")
  expect(await page.getByRole("tablist").count()).toBe(0)
  expect(await page.getByRole("main").count()).toBe(1)

  await page.getByRole("button", named("Leave organization")).click()
  const dialog = page.getByRole("alertdialog", named("Leave organization"))
  await dialog.getByText("Acme Labs", { exact: true }).waitFor()
  expect(await dialog.getByText("acme", { exact: true }).isVisible()).toBe(true)
  await dialog.getByRole("button", named("Leave organization")).click()
  await page.getByText("You left the organization", { exact: true }).waitFor()
}, 25_000)
