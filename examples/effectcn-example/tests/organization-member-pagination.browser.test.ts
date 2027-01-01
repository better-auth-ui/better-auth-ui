import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, request, type APIRequestContext } from "playwright"
import { createServer, type ViteDevServer } from "vite"
import { expect, it } from "vitest"
import { fixture, hostname, startExample } from "../server/example"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"

async function withFixture(
  run: (origin: string, takeOtp: () => string) => Promise<void>,
  organizationMemberPageSize?: number
) {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-member-pagination-"))
  let frontend: ViteDevServer | undefined
  let otp: string | undefined
  try {
    const port = await availablePort()
    const origin = `http://${hostname}:${port}`
    const backend = await startExample({
      port: 0,
      publicOrigin: origin,
      database: "fixture",
      enableOrganizationSettings: true,
      ...(organizationMemberPageSize !== undefined && {
        organizationMemberPageSize
      }),
      captureVerificationOtp: (code) => {
        otp = code
      },
      renderOrganizationDocument: async (path) => {
        if (!frontend) throw new Error("Fixture document renderer is not ready")
        const html = await readFile(
          new URL("../index.html", import.meta.url),
          "utf8"
        )
        return frontend.transformIndexHtml(path, html)
      }
    })
    try {
      frontend = await createServer({
        cacheDir,
        server: {
          host: hostname,
          port,
          strictPort: true,
          proxy: {
            "^/api/auth(?:/|$)": backend.origin,
            "^/organization/": backend.origin
          }
        }
      })
      await frontend.listen()
      await run(origin, () => {
        const captured = otp
        otp = undefined
        if (!captured) throw new Error("Missing fixture verification code")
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

async function signUp(caller: APIRequestContext, username: string) {
  const email = `${username}@example.test`
  const response = await caller.post("/api/auth/sign-up/email", {
    data: {
      username: username.replaceAll("-", "."),
      name: username,
      email,
      password: fixture.password
    }
  })
  expect(response.status()).toBe(200)
  return email
}

async function create(caller: APIRequestContext, slug: string) {
  const response = await caller.post(settings, {
    data: { action: "create", slug, name: slug }
  })
  expect(response.status()).toBe(200)
  const snapshot = (await response.json()) as {
    readonly activeOrganizationId: string
  }
  return snapshot.activeOrganizationId
}

async function joinAsMember({
  origin,
  owner,
  people,
  username,
  takeOtp
}: {
  readonly origin: string
  readonly owner: APIRequestContext
  readonly people: string
  readonly username: string
  readonly takeOtp: () => string
}) {
  const member = await request.newContext({
    baseURL: origin,
    extraHTTPHeaders: { Origin: origin }
  })
  try {
    const email = await signUp(member, username)
    const sent = await member.post(
      "/api/auth/email-otp/send-verification-otp",
      {
        data: { email, type: "email-verification" }
      }
    )
    expect(sent.status()).toBe(200)
    const verified = await member
      .post("/api/auth/email-otp/verify-email", {
        data: { email, otp: takeOtp() }
      })
      .catch(() => {
        throw new Error("Fixture verification failed")
      })
    expect(verified.status()).toBe(200)
    const invited = await owner.post(people, { data: { email } })
    expect(invited.status()).toBe(200)
    const { invitation } = (await invited.json()) as {
      readonly invitation: { readonly id: string }
    }
    const accepted = await member.post(`${settings}/user-invitations/accept`, {
      data: { invitationId: invitation.id }
    })
    expect(accepted.status()).toBe(200)
  } finally {
    await member.dispose()
  }
}

async function expectDefaultPeopleRoute() {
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
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await signUp(page.request, "default-owner")
      const organizationId = await create(page.request, "default-workspace")
      const read = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname ===
            `${settings}/people/${organizationId}`
      )
      const document = await page.goto(
        "/organization/@default-workspace/people?organizationMemberPageSize=20"
      )
      expect(document?.status()).toBe(200)
      const response = await read
      expect(response.status()).toBe(200)
      expect(new URL(response.url()).search).toBe("")
      const members = page.getByRole("region", { name: "Members" })
      await members.getByText("default-owner", { exact: true }).waitFor()
      expect(
        await members
          .getByRole("searchbox", { name: "Search members" })
          .isVisible()
      ).toBe(true)
      expect(
        await members
          .getByRole("button", { name: "Member", exact: true })
          .isVisible()
      ).toBe(true)
      expect(
        await members.getByRole("navigation", { name: "Member pages" }).count()
      ).toBe(1)
      expect(
        await members
          .getByRole("button", { name: "Columns", exact: true })
          .count()
      ).toBe(1)
      expect(errors).toStrictEqual([])
    } finally {
      await browser.close()
    }
  })
}

it("paginates only the configured real opened organization without affecting active organization or invitations", async () => {
  await expectDefaultPeopleRoute()
  await withFixture(async (origin, takeOtp) => {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        baseURL: origin,
        extraHTTPHeaders: { Origin: origin },
        viewport: { width: 390, height: 844 }
      })
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await signUp(page.request, "pager-owner")
      const opened = await create(page.request, "paged-workspace")
      const active = await create(page.request, "active-workspace")
      expect(opened).not.toBe(active)
      const people = `${settings}/people/${opened}`
      for (let index = 0; index < 20; index++) {
        await joinAsMember({
          origin,
          owner: page.request,
          people,
          takeOtp,
          username: `pager-member-${index}`
        })
      }

      const requests: string[] = []
      const holdNext = Promise.withResolvers<boolean>()
      const nextFetched = Promise.withResolvers<boolean>()
      await page.route(`${origin}${people}*`, async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue()
          return
        }
        const { search } = new URL(route.request().url())
        requests.push(search)
        if (search === "?limit=20&offset=20") {
          const response = await route.fetch()
          nextFetched.resolve(true)
          await holdNext.promise
          await route.fulfill({ response })
          return
        }
        await route.continue()
      })

      try {
        await page.goto("/organization/@paged-workspace/settings")
        await page.getByRole("link", { name: "People", exact: true }).click()
        expect(new URL(page.url()).pathname).toBe(
          "/organization/@paged-workspace/people"
        )
        const members = page.getByRole("region", { name: "Members" })
        const invitations = page.getByRole("region", { name: "Invitations" })
        const rows = members.getByRole("row")
        const rowValues = () =>
          rows.evaluateAll((elements) =>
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
        const next = members.getByRole("button", {
          name: "Next page",
          exact: true
        })
        const previous = members.getByRole("button", {
          name: "Previous page",
          exact: true
        })
        const first = members.getByRole("button", { name: "First page" })
        const last = members.getByRole("button", { name: "Last page" })
        const size = members.getByRole("button", { name: /^Rows per page:/u })
        const range = members.getByRole("status").filter({ hasText: / of /u })
        await expect.poll(() => range.textContent()).toBe("1–20 of 21")
        const firstPage = await rowValues()
        expect(firstPage).toHaveLength(21)
        expect(await previous.isDisabled()).toBe(true)
        expect(await first.isDisabled()).toBe(true)
        expect(await size.textContent()).toBe("Rows per page: 20")
        await size.click()
        expect(
          await members.getByRole("menuitemradio").allTextContents()
        ).toStrictEqual(["10", "20", "50"])
        await members.getByRole("menuitemradio").first().press("Escape")
        expect(
          await invitations
            .getByRole("button", { name: /^Rows per page:/u })
            .textContent()
        ).toBe("Rows per page: 10")
        expect(
          await invitations
            .getByRole("button", { name: "Columns", exact: true })
            .count()
        ).toBe(1)
        expect(await members.getByRole("searchbox").count()).toBe(0)
        expect(
          await members
            .getByRole("button", { name: "Member", exact: true })
            .count()
        ).toBe(0)
        expect(await invitations.getByRole("searchbox").isVisible()).toBe(true)

        await last.click()
        await nextFetched.promise
        expect(await members.getAttribute("aria-busy")).toBe("true")
        expect(await first.isDisabled()).toBe(true)
        expect(await last.isDisabled()).toBe(true)
        expect(await size.isDisabled()).toBe(true)
        expect(await rowValues()).toStrictEqual(firstPage)
        const trigger = members.getByRole("button", {
          name: "Invite member",
          exact: true
        })
        expect(await trigger.isEnabled()).toBe(true)
        await trigger.click()
        const dialog = page.getByRole("dialog", { name: "Invite member" })
        const newGuest = "pager-guest@example.test"
        await dialog.getByLabel("Email", { exact: true }).fill(newGuest)
        await dialog
          .getByRole("button", { name: "Invite member", exact: true })
          .click()
        const guest = invitations.getByText(newGuest, { exact: true })
        await guest.waitFor()
        holdNext.resolve(true)
        await expect.poll(() => range.textContent()).toBe("21–21 of 21")
        expect((await rowValues()).slice(1)).toHaveLength(1)
        expect(firstPage).not.toContain((await rowValues())[1])
        expect(await guest.count()).toBe(1)
        expect(await next.isDisabled()).toBe(true)
        expect(await last.isDisabled()).toBe(true)
        await first.click()
        await expect.poll(() => range.textContent()).toBe("1–20 of 21")
        expect(await rowValues()).toStrictEqual(firstPage)

        await next.click()
        await expect.poll(() => range.textContent()).toBe("21–21 of 21")
        const filter = members.getByLabel("Filter by role")
        await filter.click()
        await page
          .getByRole("menuitemradio", { name: "Owner", exact: true })
          .click()
        await expect.poll(() => range.textContent()).toBe("1–1 of 1")
        expect(
          await members.getByText("pager-owner", { exact: true }).isVisible()
        ).toBe(true)
        await filter.click()
        await page
          .getByRole("menuitemradio", { name: "All", exact: true })
          .click()
        await expect.poll(() => range.textContent()).toBe("1–20 of 21")
        await next.click()
        await expect.poll(() => range.textContent()).toBe("21–21 of 21")
        const role = members.getByRole("button", { name: /^Role/u })
        await role.click()
        await expect.poll(() => range.textContent()).toBe("1–20 of 21")
        await role.click()
        await expect
          .poll(() => rows.nth(1).textContent())
          .toContain("pager-owner")
        await last.click()
        await expect.poll(() => range.textContent()).toBe("21–21 of 21")
        await size.click()
        await page
          .getByRole("menuitemradio", { name: "10", exact: true })
          .click()
        await expect.poll(() => range.textContent()).toBe("1–10 of 21")
        expect(await size.textContent()).toBe("Rows per page: 10")
        expect(await rows.count()).toBe(11)
        const memberWindow = await rowValues()
        const readsBeforeSearch = requests.length
        const search = invitations.getByRole("searchbox", {
          name: "Search invitations"
        })
        await search.fill(newGuest)
        await guest.waitFor()
        expect(
          await invitations.getByRole("table").locator("tbody tr").count()
        ).toBe(1)
        expect(
          await search.evaluate((element) => element === document.activeElement)
        ).toBe(true)
        expect(await rowValues()).toStrictEqual(memberWindow)
        expect(requests).toHaveLength(readsBeforeSearch)
        await last.click()
        await expect.poll(() => range.textContent()).toBe("21–21 of 21")
        await first.click()
        await expect.poll(() => range.textContent()).toBe("1–10 of 21")
        expect(requests).toStrictEqual([
          "?limit=20&offset=0",
          "?limit=20&offset=20",
          "?limit=20&offset=0",
          "?limit=20&offset=20",
          "?limit=20&offset=0&role=owner",
          "?limit=20&offset=0",
          "?limit=20&offset=20",
          "?limit=20&offset=0&sortDirection=asc",
          "?limit=20&offset=0&sortDirection=desc",
          "?limit=20&offset=20&sortDirection=desc",
          "?limit=10&offset=0&sortDirection=desc",
          "?limit=10&offset=20&sortDirection=desc",
          "?limit=10&offset=0&sortDirection=desc"
        ])
        const after = await page.request.get(settings)
        expect(after.status()).toBe(200)
        expect(await after.json()).toMatchObject({
          activeOrganizationId: active
        })
        expect(errors).toStrictEqual([])
      } finally {
        holdNext.resolve(true)
      }
    } finally {
      await browser.close()
    }
  }, 20)
}, 75_000)
