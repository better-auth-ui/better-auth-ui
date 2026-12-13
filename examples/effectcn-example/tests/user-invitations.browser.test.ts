import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type APIRequestContext, type Page } from "playwright"
import { createServer, type ViteDevServer } from "vite"
import { expect, it } from "vitest"
import { fixture, hostname, startExample } from "../server/example"
import { availablePort } from "./fixtures/account-settings-port"

const settingsPath = "/settings/organizations"
const endpoint = "/api/auth/organization-settings"
const invitationsPath = `${endpoint}/user-invitations`

async function forFixture(
  run: (fixture: {
    readonly origin: string
    readonly takeOtp: () => string
  }) => Promise<void>
) {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-recipient-browser-"))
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
      captureVerificationOtp: (captured) => {
        otp = captured
      },
      renderOrganizationDocument: async (path) => {
        if (!frontend) throw new Error("Fixture document renderer is not ready")
        const document = await readFile(
          new URL("../index.html", import.meta.url),
          "utf8"
        )
        return frontend.transformIndexHtml(path, document)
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
            "^/settings/organizations(?:[/?]|$)": backend.origin,
            "^/organization(?:[/?]|$)": backend.origin
          }
        }
      })
      await frontend.listen()
      await run({
        origin,
        takeOtp: () => {
          const captured = otp
          otp = undefined
          if (!captured)
            throw new Error("No private fixture verification capture")
          return captured
        }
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
    data: { username, name: username, email, password: fixture.password }
  })
  expect(response.status()).toBe(200)
  return email
}

async function verify(
  caller: APIRequestContext,
  {
    email,
    takeOtp
  }: {
    readonly email: string
    readonly takeOtp: () => string
  }
) {
  const sent = await caller.post("/api/auth/email-otp/send-verification-otp", {
    data: { email, type: "email-verification" }
  })
  expect(sent.status()).toBe(200)
  const confirmed = await caller
    .post("/api/auth/email-otp/verify-email", {
      data: { email, otp: takeOtp() }
    })
    .catch(() => {
      throw new Error("Private fixture confirmation failed")
    })
  expect(confirmed.status()).toBe(200)
}

type Membership = {
  readonly id: string
  readonly name: string
  readonly slug: string
}
type Snapshot = {
  readonly organizations: readonly Membership[]
  readonly activeOrganizationId: string | null
}

async function create(
  caller: APIRequestContext,
  input: { readonly name: string; readonly slug: string }
) {
  const response = await caller.post(endpoint, {
    data: { action: "create", ...input }
  })
  expect(response.status()).toBe(200)
  const snapshot = (await response.json()) as Snapshot
  const organization = snapshot.organizations.find(
    ({ slug }) => slug === input.slug
  )
  if (!organization)
    throw new Error("Fixture organization creation was not confirmed")
  return organization
}

async function invite(
  caller: APIRequestContext,
  {
    organization,
    email
  }: {
    readonly organization: Membership
    readonly email: string
  }
) {
  const response = await caller.post(`${endpoint}/people/${organization.id}`, {
    data: { email }
  })
  expect(response.status()).toBe(200)
  const { invitation } = (await response.json()) as {
    readonly invitation: { readonly id: string; readonly createdAt: string }
  }
  return invitation
}

async function expectMemberships(
  caller: APIRequestContext,
  {
    organizations,
    active
  }: {
    readonly organizations: readonly Membership[]
    readonly active: Membership
  }
) {
  const response = await caller.get(endpoint)
  expect(response.status()).toBe(200)
  const snapshot = (await response.json()) as Snapshot
  expect(snapshot.activeOrganizationId).toBe(active.id)
  expect(snapshot.organizations.map(({ slug }) => slug).sort()).toStrictEqual(
    organizations.map(({ slug }) => slug).sort()
  )
}

async function resolve(
  page: Page,
  {
    organization,
    action,
    invitationId
  }: {
    readonly organization: Membership
    readonly action: "accept" | "reject"
    readonly invitationId: string
  }
) {
  const region = page.getByRole("region", { name: "Invitations", exact: true })
  const row = region
    .getByRole("listitem")
    .filter({ hasText: organization.name })
  const trigger = row.getByRole("button", {
    name: action === "accept" ? "Accept" : "Reject invitation",
    exact: true
  })
  const posted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `${invitationsPath}/${action}` &&
      response.request().method() === "POST"
  )
  await trigger.click()
  const response = await posted
  expect(response.status()).toBe(200)
  const body = response.request().postDataJSON() as Record<string, unknown>
  expect(Object.keys(body)).toStrictEqual(["invitationId"])
  expect(Object.is(body["invitationId"], invitationId)).toBe(true)
  await row.waitFor({ state: "detached" })
  expect(await page.getByRole("dialog").count()).toBe(0)
}

it(
  "gates the separate recipient section, rejects without switching, and reconciles membership after accepting",
  () =>
    forFixture(async ({ origin, takeOtp }) => {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const callerOptions = {
          baseURL: origin,
          extraHTTPHeaders: { Origin: origin },
          viewport: { width: 390, height: 844 }
        }
        const owner = await browser.newContext(callerOptions)
        const recipient = await browser.newContext(callerOptions)
        await signUp(owner.request, "invitations.owner")
        const email = await signUp(recipient.request, "invitations.recipient")
        const baseline = await create(recipient.request, {
          name: "Retained Studio",
          slug: "retained-studio"
        })
        const accepted = await create(owner.request, {
          name: "North Studio",
          slug: "north-studio"
        })
        const rejected = await create(owner.request, {
          name: "South Studio",
          slug: "south-studio"
        })
        const toAccept = await invite(owner.request, {
          organization: accepted,
          email
        })
        const toReject = await invite(owner.request, {
          organization: rejected,
          email
        })

        const page = await recipient.newPage()
        await page.goto(settingsPath)
        const region = page.getByRole("region", {
          name: "Invitations",
          exact: true
        })
        await region
          .getByRole("heading", {
            name: "Verify your email to view invitations"
          })
          .waitFor()
        expect(await region.getByRole("button").count()).toBe(0)
        await verify(recipient.request, { email, takeOtp })
        await page.reload()
        const memberships = page.getByRole("region", {
          name: "Organizations",
          exact: true
        })
        await memberships
          .getByRole("link", { name: `Manage ${baseline.name}` })
          .waitFor()
        await region.getByText(accepted.name, { exact: true }).waitFor()
        expect(
          await page
            .getByRole("region")
            .evaluateAll((elements) =>
              elements
                .filter((element) =>
                  element.matches("section[aria-labelledby]")
                )
                .map((element) => element.querySelector("h2")?.textContent)
            )
        ).toStrictEqual(["Organizations", "Invitations"])
        expect(
          await memberships
            .getByRole("link", { name: `Manage ${accepted.name}` })
            .count()
        ).toBe(0)
        const firstRow = region
          .getByRole("listitem")
          .filter({ hasText: accepted.name })
        expect(
          await firstRow.getByText("Member", { exact: true }).count()
        ).toBe(1)
        expect(await firstRow.locator("time").getAttribute("datetime")).toBe(
          toAccept.createdAt
        )
        expect(
          await firstRow
            .getByRole("button")
            .evaluateAll((buttons) =>
              buttons.map((button) => getComputedStyle(button).height)
            )
        ).toStrictEqual(["28px", "32px"])
        expect(
          await region
            .locator('[data-slot="card"], [data-slot="card-content"]')
            .evaluateAll((elements) =>
              elements.map((element) => getComputedStyle(element).padding)
            )
        ).toStrictEqual(["0px", "0px"])
        expect(
          await firstRow
            .locator("time")
            .evaluate((time) => getComputedStyle(time).lineHeight)
        ).toBe("21px")

        await resolve(page, {
          organization: rejected,
          action: "reject",
          invitationId: toReject.id
        })
        await expectMemberships(recipient.request, {
          organizations: [baseline],
          active: baseline
        })
        await page
          .getByRole("button", {
            name: `Switch organization: ${baseline.name}`
          })
          .waitFor()
        await resolve(page, {
          organization: accepted,
          action: "accept",
          invitationId: toAccept.id
        })
        await expectMemberships(recipient.request, {
          organizations: [baseline, accepted],
          active: accepted
        })
        await region.getByRole("heading", { name: "No invitations" }).waitFor()
        await memberships
          .getByRole("link", { name: `Manage ${accepted.name}` })
          .waitFor()
        expect(
          await memberships
            .getByRole("link", { name: `Manage ${rejected.name}` })
            .count()
        ).toBe(0)
        await page
          .getByRole("button", {
            name: `Switch organization: ${accepted.name}`
          })
          .waitFor()
        expect(new URL(page.url()).pathname).toBe(settingsPath)

        await page.goto(`/organization/@${accepted.slug}/people`)
        await page.getByRole("heading", { name: "Members" }).waitFor()
        expect(
          await page
            .getByRole("button", { name: "Reject invitation", exact: true })
            .count()
        ).toBe(0)
        expect(
          await page
            .getByRole("heading", { name: "No invitations", exact: true })
            .count()
        ).toBe(0)
      } finally {
        await browser.close()
      }
    }),
  30_000
)
