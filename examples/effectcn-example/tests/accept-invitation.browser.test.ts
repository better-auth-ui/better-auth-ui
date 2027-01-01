import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { base32 } from "@better-auth/utils/base32"
import { createOTP } from "@better-auth/utils/otp"
import {
  chromium,
  type APIRequestContext,
  type Browser,
  type Page
} from "playwright"
import { createServer, type ViteDevServer } from "vite"
import { expect, it } from "vitest"
import {
  fixture,
  fixtureTwoFactorPage,
  hostname,
  startExample
} from "../server/example"
import { fixtureTwoFactorPath } from "../server/security-two-factor"
import { availablePort } from "./fixtures/account-settings-port"

const settings = "/api/auth/organization-settings"
const inbox = `${settings}/user-invitations`
const inboxPage = "/settings/organizations"
const emptyMemberships = { organizations: [], activeOrganizationId: null }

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
  email: string,
  takeOtp: () => string
) {
  expect(
    (
      await caller.post("/api/auth/email-otp/send-verification-otp", {
        data: { email, type: "email-verification" }
      })
    ).status()
  ).toBe(200)
  const confirmed = await caller
    .post("/api/auth/email-otp/verify-email", {
      data: { email, otp: takeOtp() }
    })
    .catch(() => {
      throw new Error("Private fixture confirmation failed")
    })
  expect(confirmed.status()).toBe(200)
}

async function read(caller: APIRequestContext, path: string): Promise<unknown> {
  const response = await caller.get(path)
  expect(response.status()).toBe(200)
  return response.json()
}

async function createInvitation(
  owner: APIRequestContext,
  {
    name,
    slug,
    email
  }: {
    readonly name: string
    readonly slug: string
    readonly email: string
  }
) {
  const created = await owner.post(settings, {
    data: { action: "create", name, slug }
  })
  expect(created.status()).toBe(200)
  const { activeOrganizationId } = (await created.json()) as {
    readonly activeOrganizationId: string
  }
  const response = await owner.post(
    `${settings}/people/${activeOrganizationId}`,
    { data: { email } }
  )
  expect(response.status()).toBe(200)
  const { invitation } = (await response.json()) as {
    readonly invitation: { readonly id: string }
  }
  return { id: invitation.id, name, organizationId: activeOrganizationId, slug }
}

async function resolve(
  page: Page,
  {
    action,
    invitationId
  }: { readonly action: "accept" | "reject"; readonly invitationId: string }
) {
  const posted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `${inbox}/${action}` &&
      response.request().method() === "POST"
  )
  const returned = page.waitForURL(
    (url) => url.pathname === inboxPage && !url.search
  )
  await page
    .getByRole("button", {
      name: action === "accept" ? "Accept" : "Reject invitation",
      exact: true
    })
    .click()
  const response = await posted
  expect(response.status()).toBe(200)
  expect(response.request().postDataJSON()).toStrictEqual({ invitationId })
  await returned
  await page.getByRole("region", { name: "Invitations", exact: true }).waitFor()
}

const routes = [
  { segment: "accept-invitation", organizationOptions: undefined },
  {
    segment: "respond-to-invitation",
    organizationOptions: {
      viewPaths: { auth: { acceptInvitation: "respond-to-invitation" } }
    }
  }
] as const

type Route = (typeof routes)[number]

async function withInvitationFixture(
  { organizationOptions }: Route,
  run: (fixture: {
    readonly browser: Browser
    readonly origin: string
    readonly takeOtp: () => string
  }) => Promise<void>,
  { twoFactor = false, localizedOrganizationRecipient = false } = {}
) {
  const cacheDir = await mkdtemp(join(tmpdir(), "effectcn-invitation-browser-"))
  let frontend: ViteDevServer | undefined
  let otp: string | undefined
  const renderDocument = async (path: string) => {
    if (!frontend) throw new Error("Fixture document renderer is not ready")
    const html = await readFile(
      new URL("../index.html", import.meta.url),
      "utf8"
    )
    return frontend.transformIndexHtml(path, html)
  }
  try {
    const port = await availablePort()
    const origin = `http://${hostname}:${port}`
    const backend = await startExample({
      port: 0,
      publicOrigin: origin,
      database: "fixture",
      enableOrganizationSettings: true,
      ...(organizationOptions && { organizationOptions }),
      ...(localizedOrganizationRecipient && {
        localizedOrganizationRecipient: true as const
      }),
      ...(twoFactor && {
        enableSecuritySettings: true as const,
        renderTwoFactorDocument: () => renderDocument(fixtureTwoFactorPage)
      }),
      captureVerificationOtp: (value) => {
        otp = value
      },
      renderOrganizationDocument: renderDocument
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
            "^/auth(?:/|$)": backend.origin,
            "^/settings/organizations(?:[/?]|$)": backend.origin
          }
        }
      })
      await frontend.listen()
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        await run({
          browser,
          origin,
          takeOtp: () => {
            const value = otp
            otp = undefined
            if (!value)
              throw new Error("No private fixture verification capture")
            return value
          }
        })
      } finally {
        await browser.close()
      }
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

function invitationMutations(page: Page) {
  const mutations: string[] = []
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith(`${inbox}/`) && request.method() === "POST") {
      mutations.push(path)
    }
  })
  return mutations
}

it.each(["standalone", "inbox"] as const)(
  "uses the configured Spanish recipient presentation on the real %s route",
  (surface) =>
    withInvitationFixture(
      routes[0],
      async ({ browser, origin, takeOtp }) => {
        const options = {
          baseURL: origin,
          extraHTTPHeaders: { Origin: origin }
        }
        const owner = await browser.newContext(options)
        const recipient = await browser.newContext(options)
        await signUp(owner.request, "locale.owner")
        const email = await signUp(recipient.request, "locale.recipient")
        await verify(recipient.request, email, takeOtp)
        const invitation = await createInvitation(owner.request, {
          name: "Estudio Norte",
          slug: "estudio-norte",
          email
        })
        const before = await read(recipient.request, inbox)
        expect(before).toMatchObject({
          invitations: [{ id: invitation.id, role: "member" }]
        })
        const page = await recipient.newPage()
        const mutations = invitationMutations(page)
        const standalone = surface === "standalone"
        const document = await page.goto(
          standalone
            ? `/auth/accept-invitation?invitationId=${invitation.id}`
            : inboxPage
        )
        expect(document?.status()).toBe(200)
        const scope = standalone
          ? page.locator('[data-slot="card"]')
          : page.getByRole("listitem").filter({ hasText: invitation.name })
        await scope.getByText(invitation.name, { exact: true }).waitFor()
        expect(mutations).toStrictEqual([])
        expect(await read(recipient.request, inbox)).toStrictEqual(before)
        expect(await read(recipient.request, settings)).toStrictEqual(
          emptyMemberships
        )
        expect(
          await scope.getByText("Colaborador", { exact: true }).count()
        ).toBe(1)
        expect(
          await scope
            .getByRole("button", { name: "Aceptar", exact: true })
            .count()
        ).toBe(1)
        expect(
          await scope
            .getByRole("button", { name: "Rechazar invitación", exact: true })
            .count()
        ).toBe(1)
        const labels = standalone
          ? [
              scope.getByText("Invitación a la organización", { exact: true }),
              scope.getByText(
                `Como Colaborador, puedes unirte a ${invitation.name}.`,
                { exact: true }
              )
            ]
          : [page.getByRole("region", { name: "Invitaciones", exact: true })]
        for (const label of labels) expect(await label.count()).toBe(1)
        const action = standalone ? "reject" : "accept"
        const posted = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === `${inbox}/${action}` &&
            response.request().method() === "POST"
        )
        await scope
          .getByRole("button", {
            name: standalone ? "Rechazar invitación" : "Aceptar",
            exact: true
          })
          .click()
        const response = await posted
        expect(response.status()).toBe(200)
        expect(response.request().postDataJSON()).toStrictEqual({
          invitationId: invitation.id
        })
        await page.waitForURL(origin + inboxPage)
        await page
          .getByRole("heading", { name: "No hay invitaciones", exact: true })
          .waitFor()
        expect(mutations).toStrictEqual([`${inbox}/${action}`])
        expect(await read(recipient.request, inbox)).toStrictEqual({
          invitations: []
        })
        const memberships = await read(recipient.request, settings)
        const accepted = expect.objectContaining({
          organizations: [
            expect.objectContaining({
              id: invitation.organizationId,
              name: invitation.name
            })
          ],
          activeOrganizationId: invitation.organizationId
        })
        expect(memberships).toStrictEqual(
          standalone ? emptyMemberships : accepted
        )
      },
      { localizedOrganizationRecipient: true }
    ),
  30_000
)

async function submitSignIn(
  page: Page,
  {
    origin,
    target,
    email
  }: {
    readonly origin: string
    readonly target: string
    readonly email: string
  }
) {
  const signIn = `/auth/sign-in?${new URLSearchParams({ returnTo: target })}`
  const signInPage = await page.goto(target)
  expect(signInPage?.status()).toBe(200)
  expect(signInPage?.headers()["cache-control"]).toBe("no-store")
  expect(page.url()).toBe(origin + signIn)
  await page.getByLabel(/^(Username|Email)$/u).fill(email)
  await page
    .getByLabel("Password", { exact: true })
    .fill(fixture.password)
    .catch(() => {
      throw new Error("Could not fill the fixture password field")
    })
  await page.getByRole("button", { name: "Sign In", exact: true }).click()
}

async function enrollSecondFactor(caller: APIRequestContext) {
  const setup = await caller
    .post(`${fixtureTwoFactorPath}/enable`, {
      data: { password: fixture.password }
    })
    .catch(() => {
      throw new Error("Could not start private fixture enrollment")
    })
  expect(setup.status()).toBe(200)
  const { setupId, totpURI, backupCodes } = (await setup.json().catch(() => {
    throw new Error("Could not read private fixture enrollment")
  })) as {
    readonly setupId: string
    readonly totpURI: string
    readonly backupCodes: readonly string[]
  }
  const backupCode = backupCodes[0]
  if (!backupCode) throw new Error("No private fixture backup code")
  const provisioningSecret = URL.parse(totpURI)?.searchParams.get("secret")
  if (!provisioningSecret) throw new Error("No private fixture setup secret")
  const code = await (async () => {
    const secret = base32.decode(provisioningSecret)
    try {
      return await createOTP(new TextDecoder().decode(secret)).totp()
    } finally {
      secret.fill(0)
    }
  })().catch(() => {
    throw new Error("Could not generate the private fixture setup code")
  })
  const confirmed = await caller
    .post(`${fixtureTwoFactorPath}/verify-totp`, {
      data: { setupId, code }
    })
    .catch(() => {
      throw new Error("Could not confirm private fixture enrollment")
    })
  expect(confirmed.status()).toBe(200)
  expect(await read(caller, `${fixtureTwoFactorPath}/status`)).toStrictEqual({
    enabled: true
  })
  return backupCode
}

it.each(routes)(
  "returns through sign-in and only writes on explicit recipient decisions ($segment)",
  (route) =>
    withInvitationFixture(route, async ({ browser, origin, takeOtp }) => {
      const { segment } = route
      const options = { baseURL: origin, extraHTTPHeaders: { Origin: origin } }
      const owner = await browser.newContext(options)
      const recipient = await browser.newContext(options)
      const outsider = await browser.newContext(options)
      const guest = await browser.newContext(options)
      await signUp(owner.request, "direct.owner")
      const email = await signUp(recipient.request, "direct.recipient")
      const outsiderEmail = await signUp(outsider.request, "direct.outsider")
      await verify(outsider.request, outsiderEmail, takeOtp)
      const accepted = await createInvitation(owner.request, {
        name: "North Studio",
        slug: "north-studio",
        email
      })
      const rejected = await createInvitation(owner.request, {
        name: "South Studio",
        slug: "south-studio",
        email
      })
      const link = (id: string) => `/auth/${segment}?invitationId=${id}`
      const unverified = await recipient.request.get(link(accepted.id), {
        maxRedirects: 0
      })
      expect(unverified.status()).toBe(404)
      expect(unverified.headers()["cache-control"]).toBe("no-store")
      expect(await unverified.text()).toBe("")
      await verify(recipient.request, email, takeOtp)
      const before = await read(recipient.request, inbox)
      expect(before).toStrictEqual({
        invitations: expect.arrayContaining([
          expect.objectContaining({ id: accepted.id }),
          expect.objectContaining({ id: rejected.id })
        ])
      })
      expect(await read(recipient.request, settings)).toStrictEqual(
        emptyMemberships
      )

      const foreign = await outsider.request.get(link(accepted.id), {
        maxRedirects: 0
      })
      const missing = await outsider.request.get(link("not-found"), {
        maxRedirects: 0
      })
      expect(foreign.status()).toBe(404)
      expect(missing.status()).toBe(404)
      expect(await foreign.text()).toBe("")
      expect(await missing.text()).toBe("")
      expect(await read(outsider.request, settings)).toStrictEqual(
        emptyMemberships
      )

      const page = await guest.newPage()
      const mutations = invitationMutations(page)
      const target = link(accepted.id)
      await submitSignIn(page, { origin, target, email })
      await page.waitForURL(origin + target)
      await page
        .getByRole("heading", { name: accepted.name, exact: true })
        .waitFor()
      await page
        .locator('[data-slot="card"]')
        .getByText(email, { exact: true })
        .waitFor()
      expect(await page.getByText(rejected.name, { exact: true }).count()).toBe(
        0
      )
      expect(mutations).toStrictEqual([])
      expect(await read(guest.request, inbox)).toStrictEqual(before)
      expect(await read(guest.request, settings)).toStrictEqual(
        emptyMemberships
      )

      await resolve(page, { action: "accept", invitationId: accepted.id })
      const memberships = {
        organizations: [expect.objectContaining({ slug: accepted.slug })],
        activeOrganizationId: accepted.organizationId
      }
      expect(await read(guest.request, settings)).toStrictEqual(memberships)
      const remaining = await read(guest.request, inbox)
      expect(remaining).toStrictEqual({
        invitations: [expect.objectContaining({ id: rejected.id })]
      })

      const rejectPage = await page.goto(link(rejected.id))
      expect(rejectPage?.headers()["cache-control"]).toBe("no-store")
      expect(rejectPage?.headers()["referrer-policy"]).toBe("no-referrer")
      await page
        .getByRole("heading", { name: rejected.name, exact: true })
        .waitFor()
      expect(await read(guest.request, inbox)).toStrictEqual(remaining)
      await resolve(page, { action: "reject", invitationId: rejected.id })
      expect(await read(guest.request, inbox)).toStrictEqual({
        invitations: []
      })
      expect(await read(guest.request, settings)).toStrictEqual(memberships)
      expect(mutations).toStrictEqual([`${inbox}/accept`, `${inbox}/reject`])
    }),
  30_000
)

it.each(routes)(
  "returns to the exact invitation after required two-factor verification ($segment)",
  (route) =>
    withInvitationFixture(
      route,
      async ({ browser, origin, takeOtp }) => {
        const options = {
          baseURL: origin,
          extraHTTPHeaders: { Origin: origin }
        }
        const owner = await browser.newContext(options)
        const enrollment = await browser.newContext(options)
        const guest = await browser.newContext(options)
        await signUp(owner.request, "challenge.owner")
        const email = await signUp(enrollment.request, "challenge.recipient")
        await verify(enrollment.request, email, takeOtp)
        const invitation = await createInvitation(owner.request, {
          name: "Challenge Studio",
          slug: "challenge-studio",
          email
        })
        const backupCode = await enrollSecondFactor(enrollment.request)
        const pending = await read(enrollment.request, inbox)
        expect(pending).toStrictEqual({
          invitations: [expect.objectContaining({ id: invitation.id })]
        })
        const target = `/auth/${route.segment}?invitationId=${invitation.id}`
        const page = await guest.newPage()
        page.setDefaultTimeout(8000)
        const mutations = invitationMutations(page)
        const signInRequired = await guest.request.get(target, {
          maxRedirects: 0
        })
        expect(signInRequired.status()).toBe(303)
        await submitSignIn(page, { origin, target, email })
        await page.waitForURL(origin + fixtureTwoFactorPage)
        await page
          .getByRole("heading", { name: "Two-Factor Authentication" })
          .waitFor()
        expect(
          await page
            .getByRole("button", { name: "Accept", exact: true })
            .count()
        ).toBe(0)
        const stillDenied = await guest.request.get(target, { maxRedirects: 0 })
        expect(stillDenied.status()).toBe(303)
        expect(mutations).toStrictEqual([])
        expect(await read(enrollment.request, inbox)).toStrictEqual(pending)

        await page.getByRole("button", { name: "Use a backup code" }).click()
        await page
          .getByLabel("Backup code", { exact: true })
          .fill(backupCode)
          .catch(() => {
            throw new Error(
              "Could not fill the private fixture challenge field"
            )
          })
        const verified = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              "/api/auth/two-factor/verify-backup-code" &&
            response.request().method() === "POST"
        )
        await page.getByRole("button", { name: "Verify", exact: true }).click()
        expect((await verified).status()).toBe(200)
        await page.waitForURL(origin + target)
        await page
          .getByRole("heading", { name: invitation.name, exact: true })
          .waitFor()
        expect(mutations).toStrictEqual([])
        expect(await read(guest.request, inbox)).toStrictEqual(pending)
        expect(await read(guest.request, settings)).toStrictEqual(
          emptyMemberships
        )

        await resolve(page, { action: "accept", invitationId: invitation.id })
        expect(mutations).toStrictEqual([`${inbox}/accept`])
        expect(await read(guest.request, inbox)).toStrictEqual({
          invitations: []
        })
        expect(await read(guest.request, settings)).toStrictEqual({
          organizations: [expect.objectContaining({ slug: invitation.slug })],
          activeOrganizationId: invitation.organizationId
        })
      },
      { twoFactor: true }
    ),
  30_000
)

const displayOnly = (url: URL) =>
  url.pathname === "/api/auth/get-session" &&
  url.searchParams.get("disableRefresh") === "true" &&
  url.searchParams.get("disableCookieCache") === "true"

it.each(routes)(
  "keeps the recipient decision usable when the viewer lookup fails ($segment)",
  (route) =>
    withInvitationFixture(route, async ({ browser, origin, takeOtp }) => {
      const options = { baseURL: origin, extraHTTPHeaders: { Origin: origin } }
      const owner = await browser.newContext(options)
      const recipient = await browser.newContext(options)
      const ownerEmail = await signUp(owner.request, "viewer.owner")
      const email = await signUp(recipient.request, "viewer.recipient")
      await verify(recipient.request, email, takeOtp)
      const invitation = await createInvitation(owner.request, {
        name: "Viewer Studio",
        slug: "viewer-studio",
        email
      })
      const before = await read(recipient.request, inbox)
      const page = await recipient.newPage()
      const mutations = invitationMutations(page)
      await page.route(displayOnly, (request) => request.abort())
      const failed = page.waitForEvent("requestfailed", (request) =>
        displayOnly(new URL(request.url()))
      )
      await page.goto(`/auth/${route.segment}?invitationId=${invitation.id}`)
      await failed
      const card = page.locator('[data-slot="card"]')
      await card
        .getByRole("heading", { name: invitation.name, exact: true })
        .waitFor()
      for (const identity of [ownerEmail, email])
        expect(await card.getByText(identity, { exact: true }).count()).toBe(0)
      expect(mutations).toStrictEqual([])
      expect(await read(recipient.request, inbox)).toStrictEqual(before)
      await resolve(page, { action: "reject", invitationId: invitation.id })
      expect(mutations).toStrictEqual([`${inbox}/reject`])
      expect(await read(recipient.request, inbox)).toStrictEqual({
        invitations: []
      })
      expect(await read(recipient.request, settings)).toStrictEqual(
        emptyMemberships
      )
    }),
  30_000
)

it.each(routes)(
  "returns from a mounted unavailable invitation without writing ($segment)",
  (route) =>
    withInvitationFixture(route, async ({ browser, origin, takeOtp }) => {
      const options = { baseURL: origin, extraHTTPHeaders: { Origin: origin } }
      const owner = await browser.newContext(options),
        recipient = await browser.newContext(options)
      await signUp(owner.request, "return.owner")
      const email = await signUp(recipient.request, "return.recipient")
      await verify(recipient.request, email, takeOtp)
      const invitation = await createInvitation(owner.request, {
        name: "Return Studio",
        slug: "return-studio",
        email
      })
      const before = await read(recipient.request, inbox)
      const page = await recipient.newPage()
      const mutations = invitationMutations(page)
      await page.route(
        (url) => url.pathname === inbox,
        (request) => request.fulfill({ json: { invitations: [] } })
      )
      await page.goto(`/auth/${route.segment}?invitationId=${invitation.id}`)
      await page.getByRole("button", { name: "Return", exact: true }).click()
      await page.waitForURL(origin + inboxPage)
      expect(mutations).toStrictEqual([])
      expect(await read(recipient.request, inbox)).toStrictEqual(before)
      expect(await read(recipient.request, settings)).toStrictEqual(
        emptyMemberships
      )
    }),
  30_000
)
