import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type APIRequestContext, type Page } from "playwright"
import sharp from "sharp"
import { createServer, type ViteDevServer } from "vite"
import { expect, it } from "vitest"
import { fixture, hostname, startExample } from "../server/example"
import { availablePort } from "./fixtures/account-settings-port"

const endpoint = "/api/auth/organization-settings"
const lifecycle = `${endpoint}/lifecycle`
const list = "/settings/workspaces"
const account = "/settings/account"
const settings = "/organization/~opened-b/profile"
const people = "/organization/~opened-b/members"

async function withFixture(
  run: (origin: string, takeOtp: () => string) => Promise<void>
) {
  const cacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-organization-lifecycle-")
  )
  let frontend: ViteDevServer | undefined
  let otp: string | undefined

  try {
    const port = await availablePort()
    const origin = `http://${hostname}:${port}`
    const renderDocument = async (path: string) => {
      if (!frontend) throw new Error("Fixture document renderer is not ready")
      const document = await readFile(
        new URL("../index.html", import.meta.url),
        "utf8"
      )
      return frontend.transformIndexHtml(path, document)
    }
    const backend = await startExample({
      port: 0,
      publicOrigin: origin,
      database: "fixture",
      enableAccountSettings: true,
      enableOrganizationSettings: true,
      organizationOptions: {
        slugPrefix: "~",
        viewPaths: {
          settings: { organizations: "workspaces" },
          organization: { settings: "profile", people: "members" }
        }
      },
      captureVerificationOtp: (code) => {
        otp = code
      },
      renderAccountDocument: () => renderDocument(account),
      renderOrganizationDocument: renderDocument
    })

    try {
      frontend = await createServer({
        cacheDir,
        server: {
          host: hostname,
          port,
          strictPort: true,
          hmr: false,
          watch: null,
          proxy: {
            "^/api/auth(?:/|$)": backend.origin,
            "^/settings/": backend.origin,
            "^/organization/": backend.origin
          }
        }
      })
      await frontend.listen()
      await run(origin, () => {
        const captured = otp
        otp = undefined
        if (!captured)
          throw new Error("No private fixture verification capture")
        return captured
      })
    } finally {
      try {
        await frontend?.close()
      } finally {
        await backend.close()
      }
    }
  } finally {
    await rm(cacheDir, { recursive: true, force: true })
  }
}

type Organization = {
  readonly id: string
  readonly name: string
  readonly slug: string
}
type Snapshot = {
  readonly organizations: readonly Organization[]
  readonly activeOrganizationId: string | null
}

async function signUp(caller: APIRequestContext, username: string) {
  const email = `${username}@example.test`
  const response = await caller.post("/api/auth/sign-up/email", {
    data: { username, name: username, email, password: fixture.password }
  })
  expect(response.status()).toBe(200)
  return email
}

async function create(caller: APIRequestContext, name: string, slug: string) {
  const response = await caller.post(endpoint, {
    data: { action: "create", name, slug }
  })
  expect(response.status()).toBe(200)
  const { organizations } = (await response.json()) as Snapshot
  const organization = organizations.find((entry) => entry.slug === slug)
  if (!organization)
    throw new Error("Fixture organization creation was not confirmed")
  return organization
}

async function joinOrganization({
  owner,
  member,
  email,
  takeOtp,
  target
}: {
  readonly owner: APIRequestContext
  readonly member: APIRequestContext
  readonly email: string
  readonly takeOtp: () => string
  readonly target: Organization
}) {
  const sent = await member.post("/api/auth/email-otp/send-verification-otp", {
    data: { email, type: "email-verification" }
  })
  expect(sent.status()).toBe(200)
  const verified = await member
    .post("/api/auth/email-otp/verify-email", {
      data: { email, otp: takeOtp() }
    })
    .catch(() => {
      throw new Error("Private fixture confirmation failed")
    })
  expect(verified.status()).toBe(200)
  const invited = await owner.post(`${endpoint}/people/${target.id}`, {
    data: { email }
  })
  expect(invited.status()).toBe(200)
  const { invitation } = (await invited.json()) as {
    invitation: { id: string }
  }
  const accepted = await member.post(`${endpoint}/user-invitations/accept`, {
    data: { invitationId: invitation.id }
  })
  expect(accepted.status()).toBe(200)
}

async function expectMemberships(
  caller: APIRequestContext,
  active: Organization,
  organizations: readonly Organization[]
) {
  const response = await caller.get(endpoint)
  expect(response.status()).toBe(200)
  const snapshot = (await response.json()) as Snapshot
  expect(snapshot.activeOrganizationId).toBe(active.id)
  expect(snapshot.organizations.map(({ id }) => id).sort()).toStrictEqual(
    organizations.map(({ id }) => id).sort()
  )
  const session = await caller.get("/api/auth/get-session?disableRefresh=true")
  expect(session.status()).toBe(200)
  expect(await session.json()).toMatchObject({
    session: { activeOrganizationId: active.id }
  })
}

async function expectFocused(
  page: Page,
  locator: ReturnType<Page["getByRole"]>
) {
  await expect
    .poll(() =>
      locator.evaluate((element) => element === document.activeElement)
    )
    .toBe(true)
  expect(await page.locator(":focus").count()).toBe(1)
}

it("matches shadcn danger action styles on routed settings and in the organization preview", async () => {
  await withFixture(async (origin) => {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        baseURL: origin,
        extraHTTPHeaders: { Origin: origin }
      })
      await signUp(page.request, "lifecycle.styles")
      await create(page.request, "Opened B", "opened-b")
      await page.goto(settings)
      const card = page.getByRole("region", { name: "Organization lifecycle" })
      const leave = card.getByRole("button", {
        name: "Leave organization",
        exact: true
      })
      const remove = card.getByRole("button", {
        name: "Delete organization",
        exact: true
      })
      await leave.waitFor()
      await remove.waitFor()
      await expect
        .poll(() =>
          page.getByRole("textbox", { name: "Name", exact: true }).inputValue()
        )
        .toBe("Opened B")

      const sample = (region: typeof card) =>
        region.evaluate(async (element) => {
          await document.fonts.ready
          await Promise.allSettled(
            element
              .getAnimations({ subtree: true })
              .map((animation) => animation.finished)
          )
          const content = element.firstElementChild
          const zone = element.parentElement
          const heading = zone?.firstElementChild
          const profile = zone?.previousElementSibling
          const firstRow = content?.firstElementChild
          const separator = firstRow?.nextElementSibling
          const nav = document.querySelector(
            ':is(nav, [role="tablist"])[aria-label="Organization"]'
          )
          if (
            !content ||
            !zone ||
            !heading ||
            !profile ||
            !firstRow ||
            !separator ||
            !nav
          ) {
            throw new Error(
              "Expected the complete organization settings layout"
            )
          }
          const rows = [...content.querySelectorAll("button")].map((button) => {
            const css = getComputedStyle(button)
            const row = button.parentElement
            const [title, description] = row?.querySelectorAll("p") ?? []
            if (!row || !title || !description) {
              throw new Error(
                "Expected an organization action with its description"
              )
            }
            return {
              height: button.getBoundingClientRect().height,
              width:
                Math.round(button.getBoundingClientRect().width * 100) / 100,
              alignment: getComputedStyle(row).flexDirection,
              rowGap: getComputedStyle(row).gap,
              descriptionGap:
                description.getBoundingClientRect().top -
                title.getBoundingClientRect().bottom,
              descriptionLine: getComputedStyle(description).lineHeight,
              font: css.fontSize,
              fontFamily: css.fontFamily,
              line:
                Math.round(Number(css.lineHeight.replace(/px$/u, "")) * 100) /
                100,
              weight: css.fontWeight,
              radius: css.borderTopLeftRadius,
              border: css.borderTop,
              background: css.backgroundColor,
              shadow:
                css.boxShadow
                  .replaceAll(/(?:, )?rgba\(0, 0, 0, 0\) 0px 0px 0px 0px/gu, "")
                  .replace(/^, /u, "") || "none",
              clip: css.backgroundClip,
              padding: css.paddingInlineStart,
              color: css.color
            }
          })
          return {
            width: innerWidth,
            theme: document.documentElement.dataset["mode"],
            rowWidth: firstRow.getBoundingClientRect().width,
            rows,
            padding: [
              getComputedStyle(element).paddingTop,
              getComputedStyle(element).paddingBottom,
              getComputedStyle(content).paddingLeft,
              getComputedStyle(content).paddingRight
            ],
            headingGap:
              element.getBoundingClientRect().top -
              heading.getBoundingClientRect().bottom,
            sectionGaps: [
              profile.getBoundingClientRect().top -
                nav.getBoundingClientRect().bottom,
              zone.getBoundingClientRect().top -
                profile.getBoundingClientRect().bottom
            ],
            separator: [
              separator.getBoundingClientRect().height,
              getComputedStyle(separator).marginTop,
              getComputedStyle(separator).marginBottom
            ],
            overflow: document.documentElement.scrollWidth - innerWidth
          }
        })
      const samples = []
      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme })
        await expect
          .poll(() =>
            page.evaluate(() => document.documentElement.dataset["mode"])
          )
          .toBe(theme)
        for (const width of [390, 654, 1280]) {
          await page.setViewportSize({ width, height: 844 })
          samples.push({ surface: "route", ...(await sample(card)) })
        }
      }

      // Mount the actual docs story source in a child viewport, not at the parent breakpoint.
      await page.route(`${origin}/organization-style-parent.html`, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><iframe title="Organization" data-organization-layout="host" src="/organization-style-story.html" width="654" style="height:var(--zaidan-story-height,680px)"></iframe>'
        })
      )
      await page.route(`${origin}/organization-style-story.html`, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html data-mode="dark"><script type="module">
            import { Organization } from "/src/organizations.stories.ts";
            document.body.append(Organization.render());
          </script></html>`
        })
      )
      await page.goto("/organization-style-parent.html")
      const frame = page.frameLocator('iframe[title="Organization"]')
      const previewCard = frame.getByRole("region", {
        name: "Organization lifecycle"
      })
      await previewCard
        .getByRole("button", { name: "Delete organization", exact: true })
        .waitFor()
      const preview = await sample(previewCard)
      expect([
        await page.evaluate(() => innerWidth),
        preview.width
      ]).toStrictEqual([1280, 654])
      samples.push({ surface: "story iframe", ...preview })

      for (const {
        surface,
        width,
        theme,
        rows,
        rowWidth,
        ...spacing
      } of samples) {
        const label = `${surface}: ${width}px ${theme}`
        const inDocs = surface === "story iframe"
        const gap = width >= 768 || inDocs ? 24 : 16
        expect.soft(spacing, label).toEqual({
          padding: ["16px", "16px", "16px", "16px"],
          headingGap: 12,
          sectionGaps: [gap, gap],
          separator: [1, "16px", "16px"],
          overflow: 0
        })
        const mobile = width < 640
        const dark = theme === "dark"
        expect.soft(rows, label).toEqual(
          [134.75, 138.66].map((intrinsicWidth) => ({
            height: 28,
            width: mobile ? rowWidth : intrinsicWidth,
            alignment: mobile ? "column" : "row",
            rowGap: "16px",
            descriptionGap: 2,
            descriptionLine: inDocs ? "21px" : "16px",
            font: "12.8px",
            fontFamily: '"Geist Variable", sans-serif',
            line: 18.29,
            weight: "500",
            radius: "8px",
            border: dark
              ? "1px solid oklch(1 0 0 / 0.15)"
              : "1px solid oklch(0.922 0 0)",
            background: dark ? "oklab(1 0 0 / 0.045)" : "oklch(1 0 0)",
            shadow: "none",
            clip: "padding-box",
            padding: "10px",
            color: dark
              ? "oklch(0.704 0.191 22.216)"
              : "oklch(0.577 0.245 27.325)"
          }))
        )
      }
    } finally {
      await browser.close()
    }
  })
}, 40_000)

it.each([
  { action: "leave", storage: "available" },
  { action: "delete", storage: "available" },
  { action: "delete", storage: "unavailable" }
] as const)(
  "confirms $action for opened B without switching active A (storage: $storage)",
  async ({ action, storage }) => {
    await withFixture(async (origin, takeOtp) => {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const options = {
          baseURL: origin,
          extraHTTPHeaders: { Origin: origin },
          viewport: { width: 390, height: 844 }
        }
        const page = await browser.newPage(options)
        if (storage === "unavailable") {
          await page.addInitScript(() => {
            Object.defineProperty(window, "sessionStorage", {
              get() {
                throw new DOMException("Storage disabled", "SecurityError")
              }
            })
          })
        }
        const owner = action === "leave" ? await browser.newPage(options) : page
        const email = await signUp(page.request, "lifecycle.actor")
        if (owner !== page) await signUp(owner.request, "lifecycle.owner")
        const target = await create(owner.request, "Opened B", "opened-b")
        const png = await sharp({
          create: { width: 16, height: 16, channels: 3, background: "#6655ff" }
        })
          .png()
          .toBuffer()
        const stored = await owner.request.post(
          `${endpoint}/profile/${target.id}`,
          {
            data: {
              action: "logo",
              logo: `data:image/png;base64,${png.toString("base64")}`
            }
          }
        )
        expect(stored.status()).toBe(200)
        if (owner !== page)
          await joinOrganization({
            owner: owner.request,
            member: page.request,
            email,
            takeOtp,
            target
          })
        const active = await create(page.request, "Active A", "active-a")
        await expectMemberships(page.request, active, [active, target])

        const writes: string[] = []
        const reads: string[] = []
        page.on("request", (request) => {
          const path = new URL(request.url()).pathname
          if (!path.startsWith(`${lifecycle}/`)) return
          if (request.method() === "POST") writes.push(path)
          if (request.method() === "GET") reads.push(path)
        })

        const danger = page.getByRole("heading", {
          name: "Danger zone",
          exact: true
        })
        const leaveSuccess = page.getByText("You left the organization", {
          exact: true
        })
        const deleteSuccess = page.getByText(
          "Organization deleted successfully",
          {
            exact: true
          }
        )
        const noSuccess = async () => {
          expect(await leaveSuccess.or(deleteSuccess).count()).toBe(0)
        }
        const retained = page.getByRole("link", {
          name: "Manage Active A",
          exact: true
        })
        for (const href of [list, `${list}?success=leave&action=delete`]) {
          await page.goto(href)
          await retained.waitFor()
          await noSuccess()
        }
        await page.goto(people)
        await page
          .getByRole("heading", { name: "Opened B", exact: true })
          .waitFor()
        await page
          .getByRole("navigation", { name: "Organization", exact: true })
          .waitFor()
        expect(await danger.count()).toBe(0)
        expect(reads).toStrictEqual([])
        await page.goto(account)
        await page
          .getByRole("navigation", { name: "Settings", exact: true })
          .getByRole("link", { name: "Account", exact: true })
          .waitFor({ timeout: 5000 })
        expect(await danger.count()).toBe(0)
        expect(reads).toStrictEqual([])
        await page.goto(`${settings}?from=bookmark#profile`)
        await danger.waitFor({ timeout: 5000 })
        await page
          .getByRole("button", {
            name: "Switch organization: Opened B",
            exact: true
          })
          .waitFor()
        expect(
          await page
            .getByRole("link", { name: "Settings", exact: true })
            .getAttribute("aria-current")
        ).toBe("page")
        expect(
          await page
            .getByRole("link", { name: "People", exact: true })
            .getAttribute("href")
        ).toBe(people)
        const profile = page.getByRole("textbox", { name: "Name", exact: true })
        await expect.poll(() => profile.inputValue()).toBe("Opened B")
        expect(await profile.isEditable()).toBe(action === "delete")
        const headings = await page.locator("#app h2").allTextContents()
        expect(headings.indexOf("Organization profile")).toBeGreaterThanOrEqual(
          0
        )
        expect(headings.indexOf("Danger zone")).toBeGreaterThan(
          headings.indexOf("Organization profile")
        )

        const title =
          action === "leave" ? "Leave organization" : "Delete organization"
        const trigger = page
          .locator('button[aria-haspopup="dialog"]')
          .and(page.getByRole("button", { name: title, exact: true }))
        await trigger.waitFor()
        expect(
          await page
            .getByRole("button", { name: "Delete organization", exact: true })
            .count()
        ).toBe(action === "leave" ? 0 : 1)
        const dialog = page.getByRole("alertdialog", {
          name: title,
          exact: true
        })
        const cancel = dialog.getByRole("button", {
          name: "Cancel",
          exact: true
        })
        const confirm = dialog.getByRole("button", { name: title, exact: true })
        const description =
          action === "leave"
            ? "Leave this organization and lose access to its data and resources. You'll need a new invitation to rejoin."
            : "Permanently delete this organization and all of its data. All members will lose access and this cannot be undone."
        for (const { width, dismiss } of [
          { width: 390, dismiss: () => cancel.click() },
          { width: 1280, dismiss: () => page.keyboard.press("Escape") }
        ] as const) {
          await page.setViewportSize({ width, height: 844 })
          await trigger.press("Enter")
          await dialog.waitFor()
          expect(
            await dialog.evaluate((element) => element.matches("dialog:modal"))
          ).toBe(true)
          await expectFocused(page, cancel)
          const geometry = await dialog.evaluate((element) => {
            const referenced = (attribute: string) => {
              const id = element.getAttribute(attribute)
              const node = id
                ? element.querySelector(`#${CSS.escape(id)}`)
                : null
              if (!node) throw new Error(`Missing ${attribute} target`)
              return node
            }
            const labelNode = referenced("aria-labelledby")
            const warningNode = referenced("aria-describedby")
            const icon = labelNode.parentElement
              ?.querySelector("svg")
              ?.getBoundingClientRect()
            if (!icon) throw new Error("Missing confirmation icon")
            const box = element.getBoundingClientRect()
            return {
              width: box.width,
              height: box.height,
              overflow: element.scrollWidth - element.clientWidth,
              title: labelNode.textContent,
              description: warningNode.textContent,
              iconWidth: icon.width,
              iconRight: icon.right,
              iconBottom: icon.bottom,
              titleTop: labelNode.getBoundingClientRect().top,
              titleLeft: labelNode.getBoundingClientRect().left
            }
          })
          expect(geometry.title).toBe(title)
          expect(geometry.description).toBe(description)
          expect(geometry.width).toBe(width === 390 ? 320 : 384)
          const referenceHeight =
            action === "leave"
              ? { 390: 361.5, 1280: 267.5 }
              : { 390: 377.5, 1280: 283.5 }
          expect(
            Math.abs(geometry.height - referenceHeight[width])
          ).toBeLessThanOrEqual(10)
          expect(geometry.overflow).toBe(0)
          expect(geometry.iconWidth).toBe(24)
          expect(
            width === 390 ? geometry.titleTop : geometry.titleLeft
          ).toBeGreaterThan(
            width === 390 ? geometry.iconBottom : geometry.iconRight
          )
          expect((await cancel.boundingBox())?.height).toBe(32)
          expect((await confirm.boundingBox())?.height).toBe(32)
          expect(
            await dialog.getByText("Opened B", { exact: true }).isVisible()
          ).toBe(true)
          expect(
            await dialog.getByText("opened-b", { exact: true }).isVisible()
          ).toBe(true)
          expect(await dialog.locator("img").getAttribute("src")).toMatch(
            /^data:image\/png;base64,/u
          )
          expect(
            await dialog.getByText("Active A", { exact: true }).count()
          ).toBe(0)
          await dismiss()
          await dialog.waitFor({ state: "detached" })
          await expectFocused(page, trigger)
          const checkKeyboardFocus = async () => {
            await expect
              .poll(() =>
                trigger.evaluate((element) => ({
                  keyboardFocus: element.matches(":focus-visible"),
                  focusRing:
                    getComputedStyle(element).boxShadow.includes(
                      "0px 0px 0px 3px"
                    )
                }))
              )
              .toEqual({ keyboardFocus: true, focusRing: true })
          }
          if (width === 1280) await checkKeyboardFocus()
          expect(writes).toStrictEqual([])
          await noSuccess()
          await expectMemberships(page.request, active, [active, target])
        }

        await page.setViewportSize({ width: 390, height: 844 })
        const path = `${lifecycle}/${target.id}/${action}`
        await page.route(path, (route) => route.fulfill({ status: 403 }), {
          times: 1
        })
        await trigger.press("Enter")
        await confirm.click()
        const denied = dialog.getByRole("alert")
        await denied.waitFor()
        expect(await denied.textContent()).toBe(
          "Could not complete this organization action. Try again."
        )
        expect(page.url()).toBe(`${origin}${settings}?from=bookmark#profile`)
        expect(writes).toStrictEqual([path])
        await noSuccess()
        await expectMemberships(page.request, active, [active, target])
        await cancel.click()
        await dialog.waitFor({ state: "detached" })
        await page
          .getByRole("link", { name: "Organizations", exact: true })
          .first()
          .click()
        await page.waitForURL(list)
        await retained.waitFor()
        await noSuccess()
        await page.goto(account)
        await page.goto(`${settings}?from=bookmark#profile`)
        await trigger.waitFor()

        const { promise: held, resolve: release } =
          Promise.withResolvers<undefined>()
        let receipt: unknown
        await page.route(path, async (route) => {
          await held
          const response = await route.fetch({ maxRedirects: 0 })
          receipt = await response.json()
          await route.fulfill({ response })
        })
        try {
          await trigger.press("Enter")
          await confirm.click()
          await expect.poll(() => writes).toEqual([path, path])
          await dialog.locator('form[aria-busy="true"]').waitFor()
          expect(await confirm.isDisabled()).toBe(true)
          expect(await cancel.isDisabled()).toBe(true)
          expect(await trigger.isDisabled()).toBe(true)
          await expect
            .poll(() =>
              trigger.evaluate((element) => getComputedStyle(element).opacity)
            )
            .toBe("0.5")
          await page.keyboard.press("Escape")
          await page.keyboard.press("Enter")
          expect(
            await dialog.evaluate((element) => element.matches("dialog:modal"))
          ).toBe(true)
          expect(writes).toStrictEqual([path, path])
          await noSuccess()
          await expectMemberships(page.request, active, [active, target])
          const settled = page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname === path &&
              response.request().method() === "POST"
          )
          release(undefined)
          const response = await settled
          expect(response.status()).toBe(200)
          expect(response.request().postDataJSON()).toStrictEqual({})
          expect(receipt).toStrictEqual({ organizationId: target.id, action })
        } finally {
          release(undefined)
        }

        await page.waitForURL(list)
        expect(page.url()).toBe(`${origin}${list}`)
        const success = action === "leave" ? leaveSuccess : deleteSuccess
        const otherSuccess = action === "leave" ? deleteSuccess : leaveSuccess
        if (storage === "available") await success.waitFor({ timeout: 5000 })
        expect(await success.count()).toBe(storage === "available" ? 1 : 0)
        expect(await otherSuccess.count()).toBe(0)
        await retained.waitFor()
        if (storage === "unavailable") await noSuccess()
        await page.goBack()
        await page.waitForURL(account)
        await noSuccess()
        await page.goForward()
        await page.waitForURL(list)
        await retained.waitFor()
        await noSuccess()
        await page.reload()
        await retained.waitFor()
        await noSuccess()
        expect(
          await page
            .getByRole("link", { name: "Manage Opened B", exact: true })
            .count()
        ).toBe(0)
        await expectMemberships(page.request, active, [active])
        const checkRemainingOwner = async () => {
          await expectMemberships(owner.request, target, [target])
          const roster = await owner.request.get(
            `${endpoint}/people/${target.id}`
          )
          expect(roster.status()).toBe(200)
          expect(await roster.json()).toMatchObject({
            members: [{ role: "owner" }]
          })
        }
        if (owner !== page) await checkRemainingOwner()
        await page.goBack()
        await page.waitForURL(account)
        const rejectedBookmark = page.waitForResponse(`${origin}${settings}`)
        // Chromium treats the deliberately empty 404 document as a failed navigation.
        await expect(page.goto(settings)).rejects.toThrow(
          "net::ERR_HTTP_RESPONSE_CODE_FAILURE"
        )
        expect((await rejectedBookmark).status()).toBe(404)
        expect(await danger.count()).toBe(0)
        expect(writes).toStrictEqual([path, path])
        expect(reads).toStrictEqual([
          `${lifecycle}/${target.id}`,
          `${lifecycle}/${target.id}`
        ])
      } finally {
        await browser.close()
      }
    })
  },
  40_000
)
