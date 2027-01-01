import {
  AuthSettings,
  baseAuthViewPaths as sdkBaseAuthViewPaths,
  organizationPlugin as sdkOrganizationPlugin,
  readOrganizationOptions as sdkReadOrganizationOptions,
  readOrganizationPresentation
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Option, Redacted } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { afterEach, expect, it, vi } from "vitest"
import { esES } from "../../../packages/locales/src/es-ES"
import * as organization from "./components/auth/organization"
import {
  CreateOrganization,
  ReadOrganizations,
  SetActiveOrganization
} from "./components/auth/organization/commands"
import {
  ReadOrganizationProfile,
  SetOrganizationLogo,
  UpdateOrganizationProfile
} from "./components/auth/organization/profile-commands"
import { organizationProfileLayer } from "./components/auth/organization/profile-live"
import { baseAuthViewPaths } from "./components/auth/organization/organization-plugin"

const target = { organizationId: "north-id" }
const endpoint = "/api/auth/organization-settings"

const commandFramework = Layer.mergeAll(
  Query.layer(),
  Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
  Layer.succeed(Html.Host, BrowserHost.htmlHost)
)

const invokeCommands = Effect.gen(function* () {
  const readMemberships = yield* ReadOrganizations
  const create = yield* CreateOrganization
  const switchActive = yield* SetActiveOrganization
  const readProfile = yield* ReadOrganizationProfile
  const updateProfile = yield* UpdateOrganizationProfile
  const setLogo = yield* SetOrganizationLogo
  const readPeople = yield* organization.ReadOrganizationPeople
  const invite = yield* organization.CreateOrganizationInvitation
  const readInvitations = yield* organization.ReadRecipientInvitations
  const resolveInvitation = yield* organization.ResolveRecipientInvitation

  const memberships = yield* readMemberships({})
  const created = yield* create({ name: "North Studio", slug: "north-studio" })
  const switched = yield* switchActive(target)
  const profile = yield* readProfile(target)
  const updated = yield* updateProfile({ ...target, name: "North Studio" })
  const logo = yield* setLogo({ ...target, logo: null })
  const people = yield* readPeople(target)
  const invitation = yield* invite({
    ...target,
    email: Redacted.make("invitee@example.test")
  })
  const invitations = yield* readInvitations({})
  const resolved = yield* resolveInvitation({
    invitationId: "invitation-id",
    action: "accept"
  })

  return [
    memberships,
    created,
    switched,
    profile,
    updated,
    logo,
    people,
    invitation,
    invitations,
    resolved
  ]
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const read = (plugin: ReturnType<typeof organization.organizationPlugin>) =>
  Effect.runPromise(
    AuthSettings.pipe(
      Effect.map((settings) => ({
        route: organization.readOrganizationOptions(settings),
        ...readOrganizationPresentation(settings)
      })),
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          locale: esES,
          plugins: [plugin]
        })
      )
    )
  )

it("shares Organization configuration between the installed and SDK APIs", async () => {
  const authClient = createAuthClient()
  const options = {
    slug: "north-studio",
    slugPrefix: "~",
    viewPaths: {
      auth: { acceptInvitation: "join-team" },
      settings: { organizations: "workspaces" },
      organization: { people: "members" }
    }
  }
  const installed = organization.organizationPlugin(options)
  const sdk = sdkOrganizationPlugin(options)
  expect(baseAuthViewPaths).toStrictEqual(sdkBaseAuthViewPaths)
  expect(installed.authViewPaths).toStrictEqual({
    acceptInvitation: "join-team"
  })
  expect(sdk.authViewPaths).toStrictEqual(installed.authViewPaths)
  expect(organization.organizationPlugin().authViewPaths).toStrictEqual({
    acceptInvitation: "accept-invitation"
  })
  expect(sdkOrganizationPlugin().authViewPaths).toStrictEqual({
    acceptInvitation: "accept-invitation"
  })
  const installedSettings = AuthSettings.layer({
    authClient,
    plugins: [installed]
  })
  const sdkSettings = AuthSettings.layer({ authClient, plugins: [sdk] })

  const configured = await Effect.runPromise(
    AuthSettings.pipe(
      Effect.map(sdkReadOrganizationOptions),
      Effect.provide(installedSettings)
    )
  )
  const observed = await Effect.runPromise(
    AuthSettings.pipe(
      Effect.map(organization.readOrganizationOptions),
      Effect.provide(sdkSettings)
    )
  )

  expect(configured).toStrictEqual(options)
  expect(observed).toStrictEqual(options)
})

it("resolves installed presentation through the same AuthSettings reader as the SDK factory", async () => {
  const options = {
    slug: "north-studio",
    hideSlug: true,
    slugPrefix: "",
    localization: { accept: "Confirmar", owner: "Titular" },
    roles: { editor: "Editor" },
    additionalRoles: { editor: "Chief editor", guest: "Guest" }
  }

  const installed = await read(organization.organizationPlugin(options))
  expect(installed).toStrictEqual(await read(sdkOrganizationPlugin(options)))
  expect(installed.route).toStrictEqual({
    slug: "north-studio",
    hideSlug: true,
    slugPrefix: ""
  })
  expect(installed.localization).toMatchObject({
    acceptInvitationTitle: "Invitación a la organización",
    invitations: "Invitaciones",
    accept: "Confirmar",
    owner: "Titular"
  })
  expect(installed.roles).toStrictEqual({
    editor: "Chief editor",
    guest: "Guest"
  })
})

it.each([
  ["grouped live layer", () => organization.organizationCommandsLive],
  [
    "standalone live layers",
    () =>
      Layer.mergeAll(
        organization.organizationViewLayer(),
        organizationProfileLayer(),
        organization.organizationPeopleLayer(),
        organization.recipientLiveLayer()
      )
  ]
] as const)(
  "runs every Organization command through the %s",
  async (_, layer) => {
    const fetchMock = vi.fn<
      (url: string, init: RequestInit) => Promise<Response>
    >(() => Promise.resolve(new Response(null, { status: 401 })))
    vi.stubGlobal("fetch", fetchMock)

    const commandsLayer = layer()
    expect(commandsLayer).toBeDefined()
    const results = await Effect.runPromise(
      invokeCommands.pipe(
        Effect.scoped,
        Effect.provide([commandsLayer, commandFramework])
      )
    )

    expect(results.map(({ _tag }) => _tag)).toStrictEqual([
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut",
      "SignedOut"
    ])
    expect(
      fetchMock.mock.calls.map(([url, init]) => [init.method ?? "GET", url])
    ).toStrictEqual([
      ["GET", endpoint],
      ["POST", endpoint],
      ["POST", endpoint],
      ["GET", `${endpoint}/profile/north-id`],
      ["POST", `${endpoint}/profile/north-id`],
      ["POST", `${endpoint}/profile/north-id`],
      ["GET", `${endpoint}/people/north-id`],
      ["POST", `${endpoint}/people/north-id`],
      ["GET", `${endpoint}/user-invitations`],
      ["POST", `${endpoint}/user-invitations/accept`]
    ])
  }
)
