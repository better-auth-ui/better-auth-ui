import { Array, Effect, Layer, Option, Redacted } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { afterEach, expect, it, vi } from "vitest"
import { PeopleResult, ReadOrganizationPeople } from "./people-commands"
import { organizationPeopleLayer } from "./people-live"

const target = { organizationId: "north-id" }
const endpoint = "/api/auth/organization-settings/people/north-id"
const member = {
  id: "member-id",
  name: "Fixture Member",
  email: "member@example.test",
  role: "admin"
}
const snapshot = {
  ...target,
  members: [member],
  invitations: [
    {
      id: "invitation-id",
      email: "invitee@example.test",
      role: "member",
      status: "pending",
      createdAt: "2025-01-01T00:00:00.000Z"
    }
  ],
  canInvite: true,
  assignableRoles: ["member", "admin"],
  capacity: { membershipFull: true, invitationLimitReached: false }
}
const page = { limit: 20, offset: 20, total: 21 }
const pagedSnapshot = { ...snapshot, memberPage: page }
const pagedArgs = { ...target, memberPage: { limit: 20, offset: 20 } }

const layer = Layer.mergeAll(
  organizationPeopleLayer(),
  Query.layer(),
  Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
  Layer.succeed(Html.Host, BrowserHost.htmlHost)
)

const readPeople = (
  args: Parameters<typeof ReadOrganizationPeople.Service>[0]
) =>
  Effect.runPromise(
    ReadOrganizationPeople.pipe(
      Effect.flatMap((read) => read(args)),
      Effect.provide(layer),
      Effect.scoped
    )
  )

const simulatePeople = (input: unknown, status = 200) => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    () => Promise.resolve(Response.json(input, { status }))
  )
  vi.stubGlobal("fetch", fetch)
  return fetch
}

const expectRead = (fetch: ReturnType<typeof simulatePeople>, query = "") => {
  expect(fetch).toHaveBeenCalledExactlyOnceWith(endpoint + query, {
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    signal: expect.any(AbortSignal)
  })
}

const loadedSnapshot = (result: Awaited<ReturnType<typeof readPeople>>) => {
  if (!("snapshot" in result)) throw new Error("Expected a loaded roster")
  expect(Redacted.isRedacted(result.snapshot)).toBe(true)
  return Redacted.value(result.snapshot)
}

afterEach(() => vi.unstubAllGlobals())

it("keeps the legacy read queryless and returns the original snapshot shape", async () => {
  const fetch = simulatePeople({
    ...snapshot,
    memberPage: "ignored legacy field"
  })
  expect(loadedSnapshot(await readPeople(target))).toStrictEqual(snapshot)
  expectRead(fetch)
})

it("sends only the requested pagination fields and preserves all snapshot data", async () => {
  const fetch = simulatePeople(pagedSnapshot)
  expect(loadedSnapshot(await readPeople(pagedArgs))).toStrictEqual(
    pagedSnapshot
  )
  expectRead(fetch, "?limit=20&offset=20")
})

it("accepts supported page keys regardless of their input order", async () => {
  const fetch = simulatePeople(pagedSnapshot)
  const args = {
    ...target,
    memberPage: { sortDirection: "desc", offset: 20, role: "admin", limit: 20 }
  } as const
  expect(loadedSnapshot(await readPeople(args))).toStrictEqual(pagedSnapshot)
  expectRead(fetch, "?limit=20&offset=20&role=admin&sortDirection=desc")
})

it("rejects a typed request with an extra sortBy key before fetching", async () => {
  const fetch = simulatePeople(pagedSnapshot)
  const args = {
    ...target,
    memberPage: {
      limit: 20,
      offset: 20,
      sortDirection: "desc" as const,
      sortBy: "id"
    }
  }
  expect(await readPeople(args)).toStrictEqual(PeopleResult.Unavailable())
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  ["a string", { ...pagedArgs.memberPage, debug: false }],
  ["a symbol", { ...pagedArgs.memberPage, [Symbol("extra")]: true }],
  [
    "a non-enumerable property",
    Object.defineProperty({ ...pagedArgs.memberPage }, "extra", { value: true })
  ]
] as const)(
  "rejects an unsupported own key that is %s before fetching",
  async (_, memberPage) => {
    const fetch = simulatePeople(pagedSnapshot)
    expect(await readPeople({ ...target, memberPage })).toStrictEqual(
      PeopleResult.Unavailable()
    )
    expect(fetch).not.toHaveBeenCalled()
  }
)

it.each([
  ["owner", "asc"],
  ["admin", "desc"],
  ["member", "asc"]
] as const)("sends %s and %s on a paged GET", async (role, sortDirection) => {
  const input = {
    ...snapshot,
    members: [{ ...member, role }],
    memberPage: { limit: 20, offset: 0, total: 1 }
  }
  const fetch = simulatePeople(input)
  const args = {
    ...target,
    memberPage: { limit: 20, offset: 0, role, sortDirection }
  }
  expect(loadedSnapshot(await readPeople(args))).toStrictEqual(input)
  expectRead(
    fetch,
    `?limit=20&offset=0&role=${role}&sortDirection=${sortDirection}`
  )
})

it.each([
  [1, 0, 1, [member]],
  [100, Number.MAX_SAFE_INTEGER, 0, []],
  [20, 20, 20, []],
  [20, 20, 19, []]
] as const)(
  "loads limit %i offset %i with total %i, including a shrunken roster",
  async (limit, offset, total, members) => {
    const input = { ...snapshot, members, memberPage: { limit, offset, total } }
    const fetch = simulatePeople(input)
    const args = { ...target, memberPage: { limit, offset } }
    expect(loadedSnapshot(await readPeople(args))).toStrictEqual(input)
    expectRead(fetch, `?limit=${limit}&offset=${offset}`)
  }
)

it.each([
  ["missing metadata", snapshot],
  ["missing limit", { ...snapshot, memberPage: { offset: 20, total: 21 } }],
  ["missing offset", { ...snapshot, memberPage: { limit: 20, total: 21 } }],
  ["missing total", { ...snapshot, memberPage: { limit: 20, offset: 20 } }],
  ["mismatched limit", { ...snapshot, memberPage: { ...page, limit: 19 } }],
  ["mismatched offset", { ...snapshot, memberPage: { ...page, offset: 19 } }],
  ["a negative total", { ...snapshot, memberPage: { ...page, total: -1 } }],
  ["a fractional total", { ...snapshot, memberPage: { ...page, total: 21.5 } }],
  ["a string total", { ...snapshot, memberPage: { ...page, total: "21" } }],
  [
    "an unsafe total",
    { ...snapshot, memberPage: { ...page, total: Number.MAX_SAFE_INTEGER + 1 } }
  ],
  ["another organization", { ...pagedSnapshot, organizationId: "south-id" }],
  [
    "a cross-organization row",
    { ...pagedSnapshot, members: [{ ...member, organizationId: "south-id" }] }
  ],
  [
    "a malformed member",
    { ...pagedSnapshot, members: [{ ...member, name: false }] }
  ],
  [
    "more rows than the remainder",
    { ...pagedSnapshot, members: [member, { ...member, id: "second-id" }] }
  ],
  [
    "more rows than requested",
    {
      ...pagedSnapshot,
      memberPage: { ...page, total: 50 },
      members: Array.makeBy(21, (index) => ({
        ...member,
        id: `member-${index}`
      }))
    }
  ],
  [
    "fewer rows than the page requires",
    { ...pagedSnapshot, memberPage: { ...page, total: 22 } }
  ],
  [
    "duplicate member IDs",
    {
      ...pagedSnapshot,
      memberPage: { ...page, total: 22 },
      members: [member, member]
    }
  ],
  [
    "rows beyond the total",
    { ...pagedSnapshot, memberPage: { ...page, total: 19 } }
  ]
])("rejects %s without exposing a snapshot or retrying", async (_, input) => {
  const fetch = simulatePeople(input)
  expect(await readPeople(pagedArgs)).toStrictEqual(PeopleResult.Unavailable())
  expectRead(fetch, "?limit=20&offset=20")
})

it("rejects a member outside the requested role without retrying", async () => {
  const fetch = simulatePeople(pagedSnapshot)
  const args = {
    ...target,
    memberPage: { limit: 20, offset: 20, role: "owner" }
  } as const
  expect(await readPeople(args)).toStrictEqual(PeopleResult.Unavailable())
  expectRead(fetch, "?limit=20&offset=20&role=owner")
})

it.each([
  [0, 0],
  [101, 0],
  [1.5, 0],
  [20, -1],
  [20, 0.5],
  [20, Number.MAX_SAFE_INTEGER + 1]
])(
  "rejects invalid limit %s and offset %s before any request",
  async (limit, offset) => {
    const fetch = simulatePeople(pagedSnapshot)
    expect(
      await readPeople({ ...target, memberPage: { limit, offset } })
    ).toStrictEqual(PeopleResult.Unavailable())
    expect(fetch).not.toHaveBeenCalled()
  }
)

it.each([
  [401, PeopleResult.SignedOut()],
  [403, PeopleResult.Forbidden()],
  [404, PeopleResult.NotFound()],
  [503, PeopleResult.Unavailable()]
] as const)(
  "preserves GET status %i for a paged read",
  async (status, expected) => {
    const fetch = simulatePeople({}, status)
    expect(await readPeople(pagedArgs)).toStrictEqual(expected)
    expectRead(fetch, "?limit=20&offset=20")
  }
)
