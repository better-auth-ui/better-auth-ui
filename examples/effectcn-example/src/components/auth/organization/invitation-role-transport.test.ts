import { Effect, Layer, Option, Redacted, type Scope } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { afterEach, expect, it, vi } from "vitest"
import {
  CreateOrganizationInvitation,
  InvitationResult,
  PeopleResult,
  ReadOrganizationPeople,
  type OrganizationInvitationRole
} from "./people-commands"
import { organizationPeopleLayer } from "./people-live"

const target = { organizationId: "north-id" }
const endpoint = "/api/auth/organization-settings/people/north-id"
const email = "invitee@example.test"
const snapshot = {
  ...target,
  members: [
    { id: "member-id", name: "Fixture Member", email, role: "fixture-editor" }
  ],
  invitations: [],
  canInvite: true,
  capacity: { membershipFull: false, invitationLimitReached: false }
}
const receipt = {
  ...target,
  invitation: {
    id: "invite-id",
    email,
    role: "member",
    status: "pending",
    createdAt: "2025-01-01T00:00:00.000Z"
  }
}

const layer = Layer.mergeAll(
  organizationPeopleLayer(),
  Query.layer(),
  Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
  Layer.succeed(Html.Host, BrowserHost.htmlHost)
)

const readPeople = ReadOrganizationPeople.pipe(
  Effect.flatMap((read) => read(target))
)

const invite = (selection: {
  readonly selectedRole?: OrganizationInvitationRole
  readonly selectedRoles?: readonly OrganizationInvitationRole[]
}) =>
  CreateOrganizationInvitation.pipe(
    Effect.flatMap((submit) =>
      submit({ ...target, email: Redacted.make(email), ...selection })
    )
  )

const run = <A>(
  effect: Effect.Effect<A, never, Layer.Success<typeof layer> | Scope.Scope>
) => Effect.runPromise(effect.pipe(Effect.provide(layer), Effect.scoped))

const simulatePeople = (...responses: readonly Response[]) => {
  let attempts = 0
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    () => {
      const response = responses[attempts++]
      return response === undefined
        ? Promise.reject(new Error("Unexpected People request"))
        : Promise.resolve(response)
    }
  )
  vi.stubGlobal("fetch", fetch)
  return () =>
    fetch.mock.calls.map(([url, init]) => {
      expect(url).toBe(endpoint)
      expect(init).toMatchObject({
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store"
      })
      if (init.method === "POST") {
        expect(init.headers).toStrictEqual({
          "Content-Type": "application/json"
        })
      }
      return [init.method ?? "GET", init.body]
    })
}

const get = ["GET", undefined]
const post = (body: {
  readonly email: string
  readonly selectedRole?: OrganizationInvitationRole
  readonly selectedRoles?: readonly OrganizationInvitationRole[]
}) => ["POST", JSON.stringify(body)]

afterEach(() => vi.unstubAllGlobals())

it.each([
  ["absent", {}],
  ["empty", { assignableRoles: [] }],
  ["canonical", { assignableRoles: ["member", "admin", "owner"] }],
  [
    "multiple-role capability",
    { allowMultipleRoles: true, assignableRoles: ["owner", "admin", "member"] }
  ]
] as const)(
  "preserves %s assignable roles in the redacted People snapshot",
  async (_, roles) => {
    const input = { ...snapshot, ...roles }
    const requests = simulatePeople(Response.json(input))
    const result = await run(readPeople)
    if (!("snapshot" in result)) throw new Error("Expected a loaded roster")
    expect(Redacted.isRedacted(result.snapshot)).toBe(true)
    expect(Redacted.value(result.snapshot)).toStrictEqual(input)
    expect(requests()).toStrictEqual([get])
  }
)

it.each([
  ["null", null],
  ["scalar", "admin"],
  ["unknown role", ["member", "editor"]],
  ["combined roles", ["member,admin"]],
  ["non-string role", [1]]
])(
  "rejects an untrusted %s assignable-role value",
  async (_, assignableRoles) => {
    const requests = simulatePeople(
      Response.json({ ...snapshot, assignableRoles })
    )
    expect(await run(readPeople)).toStrictEqual(PeopleResult.Unavailable())
    expect(requests()).toStrictEqual([get])
  }
)

it("rejects multiple-role capability without assignable roles", async () => {
  const requests = simulatePeople(
    Response.json({ ...snapshot, allowMultipleRoles: true })
  )
  expect(await run(readPeople)).toStrictEqual(PeopleResult.Unavailable())
  expect(requests()).toStrictEqual([get])
})

it.each([undefined, "member", "admin", "owner"] as const)(
  "submits the invitation once with selectedRole %s and retains a redacted receipt",
  async (selectedRole) => {
    const selection = selectedRole === undefined ? {} : { selectedRole }
    const input = {
      ...receipt,
      invitation: { ...receipt.invitation, role: selectedRole ?? "member" }
    }
    const requests = simulatePeople(Response.json(input))
    const result = await run(invite(selection))
    if (!("receipt" in result)) throw new Error("Expected a receipt")
    expect(Redacted.isRedacted(result.receipt)).toBe(true)
    expect(Redacted.value(result.receipt)).toStrictEqual(input)
    expect(requests()).toStrictEqual([post({ email, ...selection })])
  }
)

it.each([
  [["admin"], "admin"],
  [["owner", "member", "admin"], "owner,member,admin"]
] as const)(
  "posts an explicit selection %j once and confirms the exact ordered receipt",
  async (selectedRoles, role) => {
    const input = { ...receipt, invitation: { ...receipt.invitation, role } }
    const requests = simulatePeople(Response.json(input))
    const result = await run(invite({ selectedRoles }))
    if (!("receipt" in result)) throw new Error("Expected a receipt")
    expect(Redacted.isRedacted(result.receipt)).toBe(true)
    expect(Redacted.value(result.receipt)).toStrictEqual(input)
    expect(requests()).toStrictEqual([post({ email, selectedRoles })])
  }
)

it.each([
  ["empty", { selectedRoles: [] }],
  ["duplicate", { selectedRoles: ["admin", "member", "admin"] }],
  ["unknown", { selectedRoles: ["editor"] }],
  ["combined token", { selectedRoles: ["admin,member"] }],
  ["numeric token", { selectedRoles: [42] }],
  ["scalar instead of array", { selectedRoles: "admin" }],
  ["null", { selectedRoles: null }],
  ["undefined", { selectedRoles: undefined }],
  ["mixed", { selectedRole: "admin", selectedRoles: ["member"] }]
])("rejects a %s selection before fetching", async (_, selection) => {
  const requests = simulatePeople(Response.json(receipt))
  // Untrusted JS can invoke the public service without its TypeScript shape.
  const result = await run(
    CreateOrganizationInvitation.pipe(
      Effect.flatMap((submit) => {
        const input = { ...target, email: Redacted.make(email), ...selection }
        // @ts-expect-error malformed selection sent by a non-TypeScript caller
        return submit(input)
      })
    )
  )
  expect(result).toStrictEqual(InvitationResult.InvalidInput())
  expect(requests()).toStrictEqual([])
})

it.each([
  ["reordered", "member,owner", target.organizationId],
  ["spaced", "owner, member", target.organizationId],
  ["downgraded", "owner", target.organizationId],
  ["cross-organization", "owner,member", "other-id"]
])(
  "does not expose or retry a %s compound-role receipt",
  async (_, role, organizationId) => {
    const selectedRoles = ["owner", "member"] as const
    const requests = simulatePeople(
      Response.json({
        ...receipt,
        organizationId,
        invitation: { ...receipt.invitation, role }
      })
    )
    expect(await run(invite({ selectedRoles }))).toStrictEqual(
      InvitationResult.Unavailable()
    )
    expect(requests()).toStrictEqual([post({ email, selectedRoles })])
  }
)

it.each([
  ["a downgraded receipt", { selectedRole: "admin" }, receipt],
  [
    "a non-member legacy receipt",
    {},
    { ...receipt, invitation: { ...receipt.invitation, role: "owner" } }
  ],
  [
    "a multi-role receipt",
    { selectedRole: "member" },
    { ...receipt, invitation: { ...receipt.invitation, role: "member,admin" } }
  ],
  [
    "a receipt for another organization",
    { selectedRole: "member" },
    { ...receipt, organizationId: "other-id" }
  ]
] as const)("does not expose or retry %s", async (_, selection, input) => {
  const requests = simulatePeople(
    Response.json(snapshot),
    Response.json(input),
    Response.json(snapshot)
  )
  const [before, result, after] = await run(
    Effect.gen(function* () {
      return [
        yield* readPeople,
        yield* invite(selection),
        yield* readPeople
      ] as const
    })
  )
  expect(result).toStrictEqual(InvitationResult.Unavailable())
  if (!("snapshot" in before) || !("snapshot" in after)) {
    throw new Error("Expected a loaded roster before and after rejection")
  }
  expect(Redacted.value(before.snapshot)).toStrictEqual(snapshot)
  expect(Redacted.value(after.snapshot)).toStrictEqual(snapshot)
  expect(requests()).toStrictEqual([get, post({ email, ...selection }), get])
})

it.each([
  [400, { code: "INVALID_INPUT" }, InvitationResult.InvalidInput()],
  [401, {}, InvitationResult.SignedOut()],
  [403, {}, InvitationResult.Forbidden()],
  [404, {}, InvitationResult.NotFound()],
  [409, { code: "DUPLICATE_INVITATION" }, InvitationResult.Conflict()],
  [
    409,
    { code: "INVITATION_LIMIT_REACHED" },
    InvitationResult.InvitationLimitReached()
  ]
] as const)(
  "preserves rejection status %s (%j) without downgrading",
  async (status, body, result) => {
    const requests = simulatePeople(Response.json(body, { status }))
    const selection = { selectedRole: "admin" } as const
    const multiple = { selectedRoles: ["owner", "admin"] } as const
    expect(await run(invite(selection))).toStrictEqual(result)
    expect(requests()).toStrictEqual([post({ email, ...selection })])

    const multipleRequests = simulatePeople(Response.json(body, { status }))
    expect(await run(invite(multiple))).toStrictEqual(result)
    expect(multipleRequests()).toStrictEqual([post({ email, ...multiple })])
  }
)
