import { makeDashBackend } from "../server/dash-fixture"
import {
  dashPlugin,
  readDashOptions,
  dashRoute
} from "./components/auth/dash-plugin"
import { makeActivity } from "./components/auth/dash/activity"
import { dashClient } from "@better-auth/infra/client"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"

const url = (path: string) => new URL(path, "http://localhost")
const member = {
  id: "sam",
  organizations: { north: "member" },
  canAudit: false
} as const
const owner = {
  id: "lee",
  organizations: { north: "owner" },
  canAudit: true,
  auditUsers: ["sam"]
} as const

function fixture(id: string) {
  const grants = { canAudit: id === "lee", auditUsers: new Set(["sam"]) }
  const backend = makeDashBackend(id, grants)
  const client = createAuthClient({
    baseURL: "http://localhost/api/auth",
    plugins: [dashClient()],
    fetchOptions: { customFetchImpl: backend.fetch }
  })
  return { client, backend, grants }
}

it("requires registration and rejects direct or disabled activity paths", () => {
  expect(Option.isNone(readDashOptions({ plugins: [] }))).toBe(true)
  const options = Option.getOrThrow(
    readDashOptions({ plugins: [dashPlugin({ path: "events", admin: false })] })
  )
  for (const path of [
    "/settings/activity",
    "/settings/events?userId=lee",
    "/organization/south/events",
    "/admin/events",
    "/admin/users/sam/events"
  ]) {
    expect(
      Option.isNone(dashRoute(options, { url: url(path), viewer: owner }))
    ).toBe(true)
  }
  expect(
    Option.isSome(
      dashRoute(options, { url: url("/settings/events"), viewer: member })
    )
  ).toBe(true)
})

it("enforces own, managed organization and selected-user boundaries on the server", async () => {
  const { client, backend } = fixture("sam")
  try {
    expect(
      (await client.dash.getAuditLogs({ userId: "lee" })).error?.status
    ).toBe(403)
    expect(
      (await client.dash.getAuditLogs({ organizationId: "south" })).error
        ?.status
    ).toBe(403)
    for (const filter of [{}, { userId: "lee" }, { organizationId: "north" }])
      expect((await client.dash.getAllAuditLogs(filter)).error?.status).toBe(
        403
      )
    expect(
      (await client.dash.getAuditLogs({ userId: "sam" })).data?.total
    ).toBe(2)
  } finally {
    backend.close()
  }
  const admin = fixture("lee")
  try {
    expect(
      (await admin.client.dash.getAllAuditLogs({ organizationId: "south" }))
        .error?.status
    ).toBe(403)
    expect(
      (await admin.client.dash.getAllAuditLogs({ userId: "outsider" })).error
        ?.status
    ).toBe(403)
    expect(
      (await admin.client.dash.getAllAuditLogs({ userId: "sam" })).data?.total
    ).toBe(1)
  } finally {
    admin.backend.close()
  }
})

it("keeps North metadata out of a South member's own activity", async () => {
  const { client, backend } = fixture("outsider")
  try {
    const result = await client.dash.getAuditLogs({ userId: "outsider" })
    expect(result.data?.events).toMatchObject([
      { eventType: "user_signed_out" }
    ])
    expect(JSON.stringify(result.data)).not.toMatch(/Sam|North/iu)
  } finally {
    backend.close()
  }
})

it.each([{}, { userId: "sam" }])(
  "denies revoked audit access on every request: %o",
  async (filter) => {
    const { client, backend, grants } = fixture("lee")
    try {
      expect((await client.dash.getAllAuditLogs(filter)).error).toBeNull()
      grants.canAudit = false
      expect(await client.dash.getAllAuditLogs(filter)).toMatchObject({
        data: null,
        error: { status: 403 }
      })
    } finally {
      backend.close()
    }
  }
)

it("rechecks inspector grants even for a member of a managed organization", async () => {
  const { client, backend, grants } = fixture("lee")
  try {
    const selected = { userId: "sam" }
    expect((await client.dash.getAllAuditLogs(selected)).data?.total).toBe(1)
    grants.auditUsers.delete("sam")
    expect(await client.dash.getAllAuditLogs(selected)).toMatchObject({
      data: null,
      error: { status: 403 }
    })
    expect((await client.dash.getAllAuditLogs()).data?.total).toBe(2)
  } finally {
    backend.close()
  }
})

it("clears the mounted audit feed when the next page is forbidden", async () => {
  const { client, backend, grants } = fixture("lee")
  try {
    const view = Option.getOrThrow(
      makeActivity(dashPlugin({ pageSize: 1 }), {
        viewer: owner,
        url: url("/admin/activity"),
        client
      })
    )
    await Effect.gen(function* () {
      const play = yield* HtmlPlay.make(view, {})
      const row = Locator.attr("data-slot", "activity-row")
      yield* TestHost.settle
      yield* play.expect(row).toHaveText(/Member addedSam/u)
      grants.canAudit = false
      yield* play.click(HtmlLocator.role("button", { name: "Next page" }))
      yield* TestHost.settle
      yield* play.expect(row).toBeAbsent()
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText(/Activity could not be loaded/u)
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
    expect(backend.requests).toBe(2)
  } finally {
    backend.close()
  }
})

it.each([
  [member, "/settings/activity", "Signed in", 2],
  [member, "/organization/north/activity", "Member added", 1],
  [owner, "/organization/north/activity", "Member added", 2],
  [owner, "/admin/activity", "Member added", 2],
  [owner, "/admin/users/sam/activity", "Member added", 1]
] as const)(
  "renders scoped native activity for %s %s",
  async (viewer, path, label, total) => {
    const { client, backend } = fixture(viewer.id)
    try {
      const options = Option.getOrThrow(
        readDashOptions({ plugins: [dashPlugin({ pageSize: 1 })] })
      )
      const view = Option.getOrThrow(
        makeActivity(options, { client, viewer, url: url(path) })
      )
      await Effect.gen(function* () {
        const play = yield* HtmlPlay.make(view, {})
        yield* TestHost.settle
        const card = Locator.attr("data-slot", "card")
        yield* play.expect(card).toHaveText(new RegExp(`1–1 of ${total}`, "u"))
        yield* play
          .expect(Locator.attr("data-slot", "activity-row"))
          .toHaveText(new RegExp(`^${label}[^0-9]*[0-9]{4}.*Paris$`, "u"))
        if (total === 2) {
          yield* play.click(HtmlLocator.role("button", { name: "Next page" }))
          yield* TestHost.settle
          yield* play.expect(card).toHaveText(/2–2 of 2/u)
        }
      }).pipe(
        Effect.scoped,
        Effect.provide(TestHost.layer()),
        Effect.runPromise
      )
      expect(backend.requests).toBe(total)
    } finally {
      backend.close()
    }
  }
)

it("does not issue unauthorized navigation reads", () => {
  const { client, backend } = fixture("sam")
  try {
    for (const path of [
      "/admin/activity",
      "/admin/users/lee/activity",
      "/organization/south/activity"
    ])
      expect(
        Option.isNone(
          makeActivity(dashPlugin(), { client, viewer: member, url: url(path) })
        )
      ).toBe(true)
    expect(
      Option.isNone(
        makeActivity(dashPlugin(), {
          client,
          viewer: owner,
          url: url("/admin/users/outsider/activity")
        })
      )
    ).toBe(true)
    expect(backend.requests).toBe(0)
  } finally {
    backend.close()
  }
})
