import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Browser, type Locator, type Route } from "playwright"
import { build } from "vite"
import { afterAll, beforeAll, expect, it } from "vitest"

const origin = "http://member-pager.test"
const organizationId = "synthetic-roster"
const pageSize = 2
const longName =
  "Cam The Deliberately Long Synthetic Name for Regional Volunteer Coordinators and Interdepartmental Working Groups"
const longEmail =
  "cam.long.synthetic.address.for.volunteer.coordinators.and.interdepartmental.working.groups@example.test"
const identities = [
  ["Ada Alder", "ada@example.test", "member"],
  ["Ben Birch", "ben@example.test", "member"],
  [longName, longEmail, "member"],
  ["Dee Dogwood", "dee@example.test", "member"],
  ["Eli Elm", "eli@example.test", "owner"]
].map(([name, email, role], index) => ({
  id: `fixture-${index + 1}`,
  name,
  email,
  role
}))

const entry = "virtual:member-pager-browser"
const mount = `
import { Effect, Redacted } from 'effect'
import { BrowserHost } from 'effect/ui/html'
import { OrganizationPeople } from '/src/components/auth/organization/organization-people.ts'
import { PeopleResult, organizationPeopleCommandsLayer } from '/src/components/auth/organization/people-commands.ts'
import '/src/styles.css'

const organizationId = ${JSON.stringify(organizationId)}
const layer = organizationPeopleCommandsLayer({
  read: ({ organizationId: target, memberPage }) => Effect.gen(function* () {
    const query = new URLSearchParams({ organizationId: target, ...memberPage })
    const response = yield* Effect.promise(() => fetch('/members?' + query))
    if (!response.ok) throw new Error('Synthetic member read failed')
    const { members, total } = yield* Effect.promise(() => response.json())

    return PeopleResult.Loaded({ snapshot: Redacted.make({
      organizationId: target,
      members,
      memberPage: { limit: memberPage.limit, offset: memberPage.offset, total },
      invitations: [],
      canInvite: false
    }) })
  }),
  invite: () => { throw new Error('Unexpected invitation write') }
})

Effect.runFork(Effect.scoped(Effect.gen(function* () {
  yield* BrowserHost.mountEffect(OrganizationPeople, { organizationId, pageSize: ${pageSize} }, document.getElementById('root'))
  return yield* Effect.never
})).pipe(Effect.provide(layer)))
`

async function bundleRoster() {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-member-pager-"))
  try {
    const bundle = await build({
      cacheDir,
      configLoader: "runner",
      publicDir: false,
      logLevel: "warn",
      plugins: [
        {
          name: "member-pager-browser",
          resolveId: (id) => (id === entry ? `\0${entry}` : undefined),
          load: (id) => (id === `\0${entry}` ? mount : undefined)
        }
      ],
      build: {
        write: false,
        rolldownOptions: { input: entry, output: { entryFileNames: "app.js" } }
      }
    })
    if (!("output" in bundle)) throw new Error("Expected one roster bundle")
    return bundle.output
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
}

let assets: Awaited<ReturnType<typeof bundleRoster>>
let browser: Browser | undefined

beforeAll(async () => {
  assets = await bundleRoster()
  const executablePath = process.env["CHROMIUM_PATH"]
  browser = await chromium.launch(executablePath ? { executablePath } : {})
}, 30_000)

afterAll(async () => {
  await browser?.close()
})

function requireBrowser() {
  if (!browser) throw new Error("Chromium did not start")
  return browser
}

type Theme = "light" | "dark"
type Viewport = { readonly width: number; readonly theme: Theme }

const sendMembers = (
  route: Route,
  offset: number,
  total = identities.length
) => {
  const limit = Number(new URL(route.request().url()).searchParams.get("limit"))
  return route.fulfill({
    json: {
      members: identities.slice(offset, Math.min(total, offset + limit)),
      total
    }
  })
}

async function rosterBrowser(
  { width, theme }: Viewport,
  beforeFirstPage?: (
    region: Locator,
    requests: readonly number[]
  ) => Promise<void>
) {
  const context = await requireBrowser().newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: theme,
    serviceWorkers: "block"
  })
  const page = await context.newPage()
  page.setDefaultTimeout(2500)
  const requests: number[] = []
  const errors: string[] = []
  let receive: ((route: Route) => void) | undefined
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text())
  })

  try {
    await context.route("**/*", async (route) => {
      const request = route.request()
      const { origin: target, pathname, searchParams } = new URL(request.url())
      if (target === origin && request.method() === "GET") {
        if (pathname === "/" && request.isNavigationRequest()) {
          const styles = assets
            .filter(({ fileName }) => fileName.endsWith(".css"))
            .map(
              ({ fileName }) => `<link rel="stylesheet" href="/${fileName}">`
            )
            .join("")
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html lang="en" class="${theme}" data-mode="${theme}" style="color-scheme:${theme}">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">${styles}
<div id="root" style="padding:24px;max-width:1024px;margin-inline:auto;font-family:'Geist Variable',sans-serif"></div>
<script type="module" src="/app.js"></script></html>`
          })
        }
        if (pathname === "/members") {
          const offset = Number(searchParams.get("offset"))
          if (
            [0, 2, 4].includes(offset) &&
            searchParams.size === 3 &&
            searchParams.get("organizationId") === organizationId &&
            searchParams.get("offset") === String(offset) &&
            (searchParams.get("limit") === String(pageSize) ||
              (searchParams.get("limit") === "10" && offset === 0))
          ) {
            requests.push(offset)
            if (!receive) return sendMembers(route, offset)
            const ready = receive
            receive = undefined
            ready(route)
            return
          }
        }
        const asset = assets.find(({ fileName }) => `/${fileName}` === pathname)
        if (asset?.type === "chunk") {
          return route.fulfill({
            contentType: "text/javascript",
            body: asset.code
          })
        }
        if (asset && pathname.endsWith(".css")) {
          return route.fulfill({
            contentType: "text/css",
            body: String(asset.source)
          })
        }
        if (
          asset &&
          pathname.endsWith(".woff2") &&
          typeof asset.source !== "string"
        ) {
          return route.fulfill({
            contentType: "font/woff2",
            body: Buffer.from(asset.source)
          })
        }
      }
      errors.push(`Unexpected request: ${request.method()} ${request.url()}`)
      return route.abort()
    })
    const initial = beforeFirstPage ? Promise.withResolvers<Route>() : undefined
    receive = initial?.resolve
    await page.goto(origin)
    const region = page.getByRole("region", { name: "Members", exact: true })
    const table = region.getByRole("table", { name: "Members", exact: true })
    const pager = region.getByRole("navigation", { name: "Member pages" })
    const range = pager.getByRole("status")
    const next = pager.getByRole("button", { name: "Next page", exact: true })
    const previous = pager.getByRole("button", {
      name: "Previous page",
      exact: true
    })
    const waitForRange = (label: string) =>
      expect.poll(() => range.textContent()).toBe(label)

    await expect.poll(() => requests).toEqual([0])
    if (initial && beforeFirstPage) {
      const route = await initial.promise
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await beforeFirstPage(region, requests)
      await sendMembers(route, 0)
    }
    await waitForRange("1–2 of 5")
    await page.evaluate(() => document.fonts.ready.then(() => undefined))

    const holdRead = async (offset: number, activate: () => Promise<void>) => {
      expect(receive).toBeUndefined()
      const held = Promise.withResolvers<Route>()
      receive = held.resolve
      await activate()
      await expect.poll(() => requests.at(-1)).toBe(offset)
      const route = await held.promise
      return (total?: number) => sendMembers(route, offset, total)
    }

    return {
      page,
      region,
      table,
      range,
      next,
      previous,
      requests,
      errors,
      waitForRange,
      holdRead,
      close: () => context.close()
    }
  } catch (error) {
    await context.close()
    throw error
  }
}

async function focusedControl(locator: Locator) {
  return locator.evaluate((node) => {
    const { left, top, right, bottom, width, height } =
      node.getBoundingClientRect()
    return {
      active:
        document.activeElement === node
          ? "control"
          : document.activeElement?.tagName,
      focusVisible: node.matches(":focus-visible"),
      onScreen:
        width > 0 &&
        height > 0 &&
        left >= 0 &&
        top >= 0 &&
        right <= innerWidth &&
        bottom <= innerHeight
    }
  })
}

const visibleFocus = { active: "control", focusVisible: true, onScreen: true }
const widths = [344, 390, 720]
const viewports = (sizes: readonly number[]) =>
  sizes.flatMap((width) =>
    (["light", "dark"] as const).map((theme) => ({ width, theme }))
  )

it.each(viewports([390, 1280]))(
  "renders a noninteractive member table during the held first read ($width px, $theme)",
  async (viewport) => {
    const { region, table, requests, errors, close } = await rosterBrowser(
      viewport,
      async (pending, reads) => {
        expect(await pending.getAttribute("aria-busy")).toBe("true")
        const skeleton = pending.getByRole("table", {
          name: "Members",
          exact: true
        })
        expect(await skeleton.isVisible()).toBe(true)
        expect(
          await skeleton.getByRole("columnheader").allTextContents()
        ).toStrictEqual(["Member", "Role"])
        expect(
          await skeleton.locator("tbody > tr[aria-hidden=true] > td").count()
        ).toBe(2)
        expect(
          await pending
            .getByRole("combobox", { name: "Filter by role" })
            .isDisabled()
        ).toBe(true)
        expect(await pending.getByRole("button").count()).toBe(0)
        expect(
          await pending
            .getByRole("navigation", { name: "Member pages" })
            .count()
        ).toBe(0)
        const geometry = await pending.evaluate((element) => ({
          height: element.getBoundingClientRect().height,
          pageOverflow: document.documentElement.scrollWidth - innerWidth,
          panelOverflow: element.scrollWidth - element.clientWidth
        }))
        // The shadcn fixture is 164.5 CSS px; allow for the native selector and two-column layout.
        expect(Math.abs(geometry.height - 164.5)).toBeLessThan(12)
        expect(geometry.pageOverflow).toBe(0)
        expect(geometry.panelOverflow).toBe(0)
        expect(reads).toStrictEqual([0])
      }
    )
    try {
      expect(await region.getAttribute("aria-busy")).toBeNull()
      expect(
        await table.getByText("Ada Alder", { exact: true }).isVisible()
      ).toBe(true)
      expect(
        await region.getByRole("button", { name: "Filter by role" }).isEnabled()
      ).toBe(true)
      expect(requests).toStrictEqual([0])
      expect(errors).toStrictEqual([])
    } finally {
      await close()
    }
  },
  10_000
)

it.each(viewports([390, 1280]))(
  "toggles Role with the keyboard without replacing rows or refetching ($width px, $theme)",
  async (viewport) => {
    const {
      page,
      region,
      table,
      next,
      holdRead,
      waitForRange,
      requests,
      errors,
      close
    } = await rosterBrowser(viewport)
    try {
      const received = await holdRead(2, () => next.press("Enter"))
      await received()
      await waitForRange("3–4 of 5")
      const columns = region.getByRole("button", {
        name: "Columns",
        exact: true
      })
      const menu = page.getByRole("menu")
      const role = menu.getByRole("menuitemcheckbox", {
        name: "Role",
        exact: true
      })
      const roleHeader = table.getByRole("columnheader", {
        name: "Role",
        exact: true
      })
      const userHeader = table.getByRole("columnheader", {
        name: "Member",
        exact: true
      })
      const rows = table.locator("tbody > tr")
      const firstRow = rows.nth(0)
      const secondRow = rows.nth(1)
      const firstNode = await firstRow.evaluateHandle((row) => row)
      const secondNode = await secondRow.evaluateHandle((row) => row)
      await columns.press("ArrowDown")
      await role.waitFor()
      expect(
        await menu.getByRole("menuitemcheckbox").allTextContents()
      ).toStrictEqual(["Role"])
      expect(await role.getAttribute("aria-checked")).toBe("true")
      await page.keyboard.press("Enter")
      await roleHeader.waitFor({ state: "hidden" })
      await menu.waitFor({ state: "hidden" })
      await expect.poll(() => focusedControl(columns)).toEqual(visibleFocus)
      expect(await userHeader.isVisible()).toBe(true)
      expect(
        await firstRow.evaluate((row, node) => row === node, firstNode)
      ).toBe(true)
      expect(
        await secondRow.evaluate((row, node) => row === node, secondNode)
      ).toBe(true)
      expect(
        await firstRow.getByText(longEmail, { exact: true }).isVisible()
      ).toBe(true)
      expect(await firstRow.getByRole("cell").count()).toBe(2)
      await columns.press("ArrowDown")
      await role.waitFor()
      expect(await role.getAttribute("aria-checked")).toBe("false")
      await page.keyboard.press("Escape")
      await menu.waitFor({ state: "hidden" })
      await expect.poll(() => focusedControl(columns)).toEqual(visibleFocus)
      expect(await roleHeader.count()).toBe(0)
      await columns.press("ArrowDown")
      await role.waitFor()
      await page.keyboard.press("Enter")
      await roleHeader.waitFor()
      await waitForRange("3–4 of 5")
      expect(
        await firstRow.evaluate((row, node) => row === node, firstNode)
      ).toBe(true)
      expect(
        await secondRow.evaluate((row, node) => row === node, secondNode)
      ).toBe(true)
      expect(await firstRow.getByRole("cell").count()).toBe(3)
      expect(requests).toStrictEqual([0, 2])
      expect(errors).toStrictEqual([])
    } finally {
      await close()
    }
  },
  10_000
)

it.each(viewports([...widths, 1440]))(
  "keeps visible keyboard focus during delayed paging and at both boundaries ($width px, $theme)",
  async (viewport) => {
    const {
      page,
      region,
      table,
      range,
      next,
      previous,
      requests,
      errors,
      waitForRange,
      holdRead,
      close
    } = await rosterBrowser(viewport)
    try {
      expect(await previous.isDisabled()).toBe(true)
      expect(await next.isEnabled()).toBe(true)
      // Start from the document, so unavailable Previous must not enter the Tab order.
      await page.keyboard.press("Tab")
      const filter = region.getByRole("button", { name: "Filter by role" })
      expect(await focusedControl(filter)).toStrictEqual(visibleFocus)
      await page.keyboard.press("Tab")
      expect(
        await focusedControl(
          region.getByRole("button", { name: "Columns", exact: true })
        )
      ).toStrictEqual(visibleFocus)
      await page.keyboard.press("Tab")
      expect(
        await focusedControl(table.getByRole("button", { name: "Role" }))
      ).toStrictEqual(visibleFocus)
      for (const name of ["Ada Alder", "Ben Birch"]) {
        await page.keyboard.press("Tab")
        expect(
          await focusedControl(
            table.getByRole("button", {
              name: `View member identity: ${name}`,
              exact: true
            })
          )
        ).toStrictEqual(visibleFocus)
      }
      await page.keyboard.press("Tab")
      expect(
        await focusedControl(
          region.getByRole("button", { name: /^Rows per page:/u })
        )
      ).toStrictEqual(visibleFocus)
      await page.keyboard.press("Tab")
      expect(await focusedControl(next)).toStrictEqual(visibleFocus)

      const steps = [
        { direction: "Next", offset: 2, label: "3–4 of 5", from: "1–2 of 5" },
        { direction: "Next", offset: 4, label: "5–5 of 5", from: "3–4 of 5" },
        {
          direction: "Previous",
          offset: 2,
          label: "3–4 of 5",
          from: "5–5 of 5"
        },
        {
          direction: "Previous",
          offset: 0,
          label: "1–2 of 5",
          from: "3–4 of 5"
        }
      ] as const

      for (const { direction, offset, label, from } of steps) {
        const control = direction === "Next" ? next : previous
        const node = await control.evaluateHandle((element) => element)
        const rows = await table
          .locator("tr")
          .evaluateAll((elements) =>
            elements.map((row) =>
              [
                ...row.querySelectorAll(
                  "th:not(:last-child), td:not(:last-child)"
                )
              ]
                .map((cell) => cell.textContent)
                .join("")
            )
          )
        const release = await holdRead(offset, () => control.press("Enter"))
        try {
          expect(await region.getAttribute("aria-busy")).toBe("true")
          expect(await range.textContent()).toBe(from)
          expect(
            await table
              .locator("tr")
              .evaluateAll((elements) =>
                elements.map((row) =>
                  [
                    ...row.querySelectorAll(
                      "th:not(:last-child), td:not(:last-child)"
                    )
                  ]
                    .map((cell) => cell.textContent)
                    .join("")
                )
              )
          ).toStrictEqual(rows)
          expect(await next.isDisabled()).toBe(true)
          expect(await previous.isDisabled()).toBe(true)
          expect(
            await control.evaluate(
              (element, original) => element === original,
              node
            )
          ).toBe(true)
          const heldRequests = [...requests]
          await page.keyboard.press("Enter")
          await page.keyboard.press("Space")
          // Chromium can defer the blur caused by disabling a focused button.
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                requestAnimationFrame(() => {
                  requestAnimationFrame(() => {
                    resolve()
                  })
                })
              })
          )
          expect
            .soft(
              await focusedControl(control),
              `${direction} pending from ${from}`
            )
            .toEqual(visibleFocus)
          expect(requests).toStrictEqual(heldRequests)
        } finally {
          await release()
        }
        await waitForRange(label)
        expect(
          await control.evaluate(
            (element, original) => element === original,
            node
          )
        ).toBe(true)
        expect(await region.getAttribute("aria-busy")).toBeNull()
        expect(
          await table
            .locator("tr")
            .evaluateAll((elements) =>
              elements.map((row) =>
                [
                  ...row.querySelectorAll(
                    "th:not(:last-child), td:not(:last-child)"
                  )
                ]
                  .map((cell) => cell.textContent)
                  .join("")
              )
            )
        ).not.toStrictEqual(rows)
        expect(await next.isDisabled()).toBe(offset === 4)
        expect(await previous.isDisabled()).toBe(offset === 0)
        expect
          .soft(
            await focusedControl(control),
            `${direction} settled at ${label}`
          )
          .toEqual(visibleFocus)

        const checkDisabledPager = async () => {
          const settledRequests = [...requests]
          await page.keyboard.press("Enter")
          await page.keyboard.press("Space")
          expect(requests).toStrictEqual(settledRequests)
          await page.keyboard.press(offset === 4 ? "Shift+Tab" : "Tab")
          const available = offset === 4 ? previous : next
          expect
            .soft(
              await focusedControl(available),
              `Tab from disabled ${direction} at ${label}`
            )
            .toEqual(visibleFocus)
        }
        if (offset === 0 || offset === 4) await checkDisabledPager()
      }
      expect(requests).toStrictEqual([0, 2, 4, 2, 0])
      expect(errors).toStrictEqual([])
    } finally {
      await close()
    }
  }
)

it("preserves keyboard focus through a Last jump, shrink correction, and size change at 344 px", async () => {
  const {
    page,
    region,
    table,
    requests,
    errors,
    waitForRange,
    holdRead,
    close
  } = await rosterBrowser({ width: 344, theme: "light" })
  try {
    const last = region.getByRole("button", { name: "Last page" })
    const size = region.getByRole("button", { name: /^Rows per page:/u })
    // Filter, Columns, Role sort, the two member disclosures, size, Next, Last.
    for (let step = 0; step < 8; step++) {
      await page.keyboard.press("Tab")
    }
    expect(await focusedControl(last)).toStrictEqual(visibleFocus)
    const releaseJump = await holdRead(4, () => page.keyboard.press("Enter"))
    expect(await focusedControl(last)).toStrictEqual(visibleFocus)
    const releaseClamp = await holdRead(2, () => releaseJump(3))
    expect(await focusedControl(last)).toStrictEqual(visibleFocus)
    await releaseClamp(3)
    await waitForRange("3–3 of 3")
    expect(await last.isDisabled()).toBe(true)
    expect(await focusedControl(last)).toStrictEqual(visibleFocus)
    await page.keyboard.press("Enter")
    await page.keyboard.press("Space")
    expect(requests).toStrictEqual([0, 4, 2])

    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Shift+Tab")
    await page.keyboard.press("Shift+Tab")
    expect(await focusedControl(size)).toStrictEqual(visibleFocus)
    await size.press("ArrowDown")
    expect(
      await region.getByRole("menuitemradio").allTextContents()
    ).toStrictEqual(["2", "10", "20", "50"])
    await page.keyboard.press("ArrowDown")
    const releaseSize = await holdRead(0, () => page.keyboard.press("Enter"))
    expect(await size.isDisabled()).toBe(true)
    expect(await focusedControl(size)).toStrictEqual(visibleFocus)
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Space")
    expect(requests).toStrictEqual([0, 4, 2, 0])
    await releaseSize(3)
    await waitForRange("1–3 of 3")
    expect(await size.textContent()).toBe("Rows per page: 10")
    expect(await focusedControl(size)).toStrictEqual(visibleFocus)
    expect(await horizontalOverflow(table)).toStrictEqual({
      table: 0,
      reachable: 0,
      section: 0,
      document: 0
    })
    expect(errors).toStrictEqual([])
  } finally {
    await close()
  }
})

async function horizontalOverflow(table: Locator) {
  return table.evaluate((node) => {
    const wrapper = node.parentElement
    const region = node.closest("section")
    if (!wrapper || !region) throw new Error("Missing roster table container")
    wrapper.scrollLeft = wrapper.scrollWidth
    const reachable = wrapper.scrollLeft
    wrapper.scrollLeft = 0
    return {
      table: wrapper.scrollWidth - wrapper.clientWidth,
      reachable,
      section: region.scrollWidth - region.clientWidth,
      document: document.documentElement.scrollWidth - innerWidth
    }
  })
}

async function identityIsFullyVisible(locator: Locator) {
  return locator.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    const surface = node.closest("td,[role=dialog]")
    if (!surface) throw new Error("Missing identity surface")
    const bounds = node.getBoundingClientRect()
    const { left, right, top, bottom } = surface.getBoundingClientRect()
    const rects = globalThis.Array.from(range.getClientRects())
    return (
      rects.length > 0 &&
      rects.every(
        (rect) =>
          rect.left >= Math.max(left, bounds.left, 0) - 1 &&
          rect.right <= Math.min(right, bounds.right, innerWidth) + 1 &&
          rect.top >= top &&
          rect.bottom <= Math.min(bottom, innerHeight)
      )
    )
  })
}

it.each(viewports([390, 1280]))(
  "matches the reference pager button dimensions and accessible names ($width px, $theme)",
  async (viewport) => {
    const { region, requests, errors, close } = await rosterBrowser(viewport)
    try {
      const pager = region.getByRole("navigation", { name: "Member pages" })
      const buttons = pager.getByRole("button", {
        name: /^(First|Previous|Next|Last) page$/u
      })
      expect(await buttons.count()).toBe(4)
      for (const [index, label] of [
        "First page",
        "Previous page",
        "Next page",
        "Last page"
      ].entries()) {
        const button = buttons.nth(index)
        expect(await button.getAttribute("aria-label")).toBe(label)
        const icon = button.locator('svg[aria-hidden="true"]')
        expect(await icon.count()).toBe(1)
        expect(await icon.boundingBox()).toMatchObject({
          width: 16,
          height: 16
        })
        expect(await button.boundingBox()).toMatchObject({
          width: 28,
          height: 28
        })
      }
      const size = pager.getByRole("button", { name: /^Rows per page:/u })
      expect(await size.boundingBox()).toMatchObject({ height: 28 })
      await size.press("ArrowDown")
      const choices = region.getByRole("menuitemradio")
      expect(await choices.allTextContents()).toStrictEqual([
        "2",
        "10",
        "20",
        "50"
      ])
      await choices.first().press("Escape")
      expect(requests).toStrictEqual([0])
      expect(errors).toStrictEqual([])
    } finally {
      await close()
    }
  }
)

it.each(viewports([...widths, 1280]))(
  "bounds the row and reveals the full long identity without horizontal scrolling ($width px, $theme)",
  async (viewport) => {
    const {
      page,
      table,
      next,
      requests,
      errors,
      waitForRange,
      holdRead,
      close
    } = await rosterBrowser(viewport)
    const noOverflow = { table: 0, reachable: 0, section: 0, document: 0 }
    try {
      const shortPage = await horizontalOverflow(table)
      expect(shortPage).toStrictEqual(noOverflow)
      const release = await holdRead(2, () => next.click())
      try {
        expect(await horizontalOverflow(table)).toStrictEqual(shortPage)
      } finally {
        await release()
      }
      await waitForRange("3–4 of 5")
      const row = table.getByRole("row").filter({ hasText: longEmail })
      const rowBox = await row.boundingBox()
      expect(rowBox?.height).toBeLessThanOrEqual(55)
      const trigger = row.getByRole("button", {
        name: `View member identity: ${longName}`,
        exact: true
      })
      expect(
        await trigger.getByText(longName, { exact: true }).textContent()
      ).toBe(longName)
      expect(
        await trigger.getByText(longEmail, { exact: true }).textContent()
      ).toBe(longEmail)
      expect
        .soft(
          await horizontalOverflow(table),
          "long identity must not add horizontal scroll"
        )
        .toEqual(noOverflow)
      await trigger.press("Enter")
      const details = page.getByRole("dialog", {
        name: "Member identity",
        exact: true
      })
      await details.waitFor()
      for (const value of [longName, longEmail]) {
        const field = details.getByText(value, { exact: true })
        expect(await field.textContent()).toBe(value)
        expect(await identityIsFullyVisible(field)).toBe(true)
      }
      expect(await horizontalOverflow(table)).toStrictEqual(noOverflow)
      await page.keyboard.press("Escape")
      await details.waitFor({ state: "hidden" })
      await expect.poll(() => focusedControl(trigger)).toEqual(visibleFocus)
      await trigger.click()
      await details.waitFor()
      await details
        .getByRole("button", { name: "Close identity", exact: true })
        .click()
      await details.waitFor({ state: "hidden" })
      expect
        .soft(
          await identityIsFullyVisible(
            row.getByText("Member", { exact: true })
          ),
          "role is reachable without scrolling"
        )
        .toBe(true)
      expect(requests).toStrictEqual([0, 2])
      expect(errors).toStrictEqual([])
    } finally {
      await close()
    }
  }
)
