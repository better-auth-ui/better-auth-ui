import { Effect, Layer, Option, Random } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { afterEach, expect, it, vi } from "vitest"
import { CreateOrganization, SnapshotResult } from "./commands"
import { organizationViewLayer } from "./live"

const name = "Équipe du Nord"
const snapshot = {
  organizations: [{ id: "north", name, slug: "equipe-du-nord-available" }],
  activeOrganizationId: "north"
}
const collision = () =>
  Response.json({ code: "SLUG_UNAVAILABLE" }, { status: 409 })
const accepted = () => Response.json(snapshot)
const layer = Layer.mergeAll(
  organizationViewLayer(),
  Query.layer(),
  Layer.succeed(Renderer.Refs, { lookup: () => Effect.succeed(Option.none()) }),
  Layer.succeed(Html.Host, BrowserHost.htmlHost)
)

const create = (input: { readonly name: string; readonly slug?: string }) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const submit = yield* CreateOrganization
      return yield* submit(input)
    }).pipe(
      Random.withSeed("create-organization"),
      Effect.provide(layer),
      Effect.scoped
    )
  )

function simulateCreate(
  respond: (attempt: number) => Response | Promise<Response>
) {
  let attempts = 0
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    () => Promise.resolve(respond(++attempts))
  )
  vi.stubGlobal("fetch", fetch)
  return () =>
    fetch.mock.calls.map(([url, init]) => {
      expect(url).toBe("/api/auth/organization-settings")
      expect(init.method).toBe("POST")
      if (typeof init.body !== "string")
        throw new TypeError("Expected JSON request body")
      return JSON.parse(init.body) as {
        action: string
        name: string
        slug: string
      }
    })
}

afterEach(() => vi.unstubAllGlobals())

it("tries a distinct generated slug after a confirmed collision and returns the confirmed snapshot", async () => {
  const requests = simulateCreate((attempt) =>
    attempt === 1 ? collision() : accepted()
  )
  expect(await create({ name })).toStrictEqual(
    SnapshotResult.Loaded({ snapshot })
  )
  expect(requests()).toStrictEqual([
    { action: "create", name, slug: "equipe-du-nord" },
    {
      action: "create",
      name,
      slug: expect.stringMatching(/^equipe-du-nord-[a-z0-9]+$/u)
    }
  ])
})

it("stops after four generated-slug retries and keeps each candidate valid", async () => {
  const longName = "A".repeat(100)
  const requests = simulateCreate(collision)
  expect(await create({ name: longName })).toStrictEqual(
    SnapshotResult.SlugTaken()
  )
  const slugs = requests().map(({ action, name: submittedName, slug }) => {
    expect(action).toBe("create")
    expect(submittedName).toBe(longName)
    expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
    expect(slug.length).toBeLessThanOrEqual(64)
    return slug
  })
  expect(slugs).toHaveLength(5)
  expect(new Set(slugs).size).toBe(5)
})

it("sends an explicit slug unchanged and never retries its collision", async () => {
  const requests = simulateCreate(collision)
  expect(await create({ name, slug: "manual-slug" })).toStrictEqual(
    SnapshotResult.SlugTaken()
  )
  expect(requests()).toStrictEqual([
    { action: "create", name, slug: "manual-slug" }
  ])
})

it.each([
  ["ORGANIZATION_CREATION_DISABLED", "CreationDisabled"],
  ["ORGANIZATION_LIMIT_REACHED", "CreationLimitReached"]
] as const)(
  "preserves the explicit create 403 code %s without retrying",
  async (code, _tag) => {
    const requests = simulateCreate(() =>
      Response.json({ code }, { status: 403 })
    )
    expect(await create({ name })).toStrictEqual({ _tag })
    expect(requests()).toStrictEqual([
      { action: "create", name, slug: "equipe-du-nord" }
    ])
  }
)

it("preserves eligibility on a successful create snapshot", async () => {
  const next = {
    ...snapshot,
    creationEligibility: { allowed: false, code: "ORGANIZATION_LIMIT_REACHED" }
  }
  const requests = simulateCreate(() => Response.json(next))
  expect(await create({ name })).toStrictEqual({
    _tag: "Loaded",
    snapshot: next
  })
  expect(requests()).toHaveLength(1)
})

it.each([
  [
    "creation denial code without a 403",
    () =>
      Response.json(
        { code: "ORGANIZATION_CREATION_DISABLED" },
        { status: 409 }
      ),
    SnapshotResult.Unavailable()
  ],
  [
    "malformed forbidden response",
    () => new Response("{", { status: 403 }),
    SnapshotResult.Unavailable()
  ],
  [
    "malformed conflict",
    () => new Response("{", { status: 409 }),
    SnapshotResult.Unavailable()
  ],
  [
    "unrelated conflict",
    () => Response.json({ code: "OTHER" }, { status: 409 }),
    SnapshotResult.Unavailable()
  ],
  [
    "collision code with a different status",
    () => Response.json({ code: "SLUG_UNAVAILABLE" }, { status: 503 }),
    SnapshotResult.Unavailable()
  ],
  [
    "network failure",
    () => Promise.reject(new Error("offline")),
    SnapshotResult.Unavailable()
  ],
  [
    "policy denial",
    () => Response.json({ code: "FORBIDDEN" }, { status: 403 }),
    SnapshotResult.Unavailable()
  ],
  [
    "signed-out response",
    () => new Response(null, { status: 401 }),
    SnapshotResult.SignedOut()
  ]
] as const)("does not retry a %s", async (_, respond, result) => {
  const requests = simulateCreate(respond)
  expect(await create({ name })).toStrictEqual(result)
  expect(requests()).toStrictEqual([
    { action: "create", name, slug: "equipe-du-nord" }
  ])
})
