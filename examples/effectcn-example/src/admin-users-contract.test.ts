import { adminPlugin } from "@better-auth-ui/core/plugins/admin"
import { createAuthClient } from "better-auth/client"
import { adminClient } from "better-auth/client/plugins"
import { Effect, Redacted, Schema, Layer } from "effect"
import { HtmlLocator, HtmlScene, HtmlPlay } from "effect/ui/html/testing"
import { submitAction } from "./components/auth/admin/actions"
import { Locator, TestHost } from "effect/ui/testing"
import { Tabs } from "effect/ui/kit"
import { Html } from "effect/ui/html"
import { makeAdmin } from "./components/auth/admin/admin"
import { AdminUsers, makeAdminUsers } from "./components/auth/admin/admin-users"
import {
  ReadAdminPage,
  ReadAdminInspector,
  SubmitAdminAction
} from "./components/auth/admin/commands"
import { expect, it, vi } from "vitest"
import {
  Inspector,
  Page,
  initialTable,
  readPage,
  readInspector
} from "./components/auth/admin/runtime"

const button = (name: string) => HtmlLocator.role("button", { name })

const displayDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" })

it("keeps the requested inspector scoped even when a command layer returns another user", async () => {
  const { client } = fixture(["user:list", "user:get"], "other")
  const page = await readPage(client, {
    config,
    table: initialTable,
    page: 0,
    signal
  })
  const detail = await readInspector(client, { config, id: "other", signal })
  expect(Inspector.is("Ready")(detail)).toBe(true)
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AdminUsers, {})
        scene
          .resolve(ReadAdminPage, page)
          .fire(HtmlLocator.role("button", { name: "Example" }), "click", {})
          .resolve(ReadAdminInspector, detail)
          .expect(HtmlLocator.role("alert"))
          .toHaveText(config.localization.loadUsersError)
      })
    )
  )
})

it("runs controlled open and close callbacks and mounts the contributed component with the inspected ID", async () => {
  const { client } = fixture(["user:list", "user:get"])
  const row = await readPage(client, {
    config,
    table: initialTable,
    page: 0,
    signal
  })
  const detail = await readInspector(client, { config, id: "one", signal })
  const changes: (string | undefined)[] = []
  const onSelectedUserIdChange = (id: string | undefined) => {
    changes.push(id)
  }
  const component = Html.component({
    name: "ScopedTab",
    props: Schema.Struct({ userId: Schema.String }),
    model: Schema.Null,
    message: Schema.Never
  }).make({
    init: () => null,
    update: () => null,
    view: (h) => h.div.children(`Extension for ${h.props.userId}`)
  })
  const Users = makeAdminUsers({
    ...config,
    plugins: [
      {
        id: "scope",
        adminUserTabs: [{ id: "custom", label: "Custom details", component }]
      }
    ]
  })
  const props = { scopeKey: "fixture", onSelectedUserIdChange }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Users, props)
        const customTab = HtmlLocator.role("tab", { name: "Custom details" })
        yield* play.click(button("Example"))
        expect(changes).toStrictEqual(["one"])
        yield* play.expect(customTab).toBeAbsent()
        play.root.setProps({ ...props, selectedUserId: "one" })
        yield* play.click(customTab)
        yield* play
          .expect(Locator.text("Extension for one", { exact: true }))
          .toExist()
        yield* play.click(button("Close"))
        expect(changes).toStrictEqual(["one", undefined])
        play.root.setProps(props)
        yield* play.expect(customTab).toBeAbsent()
      })
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestHost.layer(),
          ReadAdminPage.toLayer(() => Effect.succeed(row)),
          ReadAdminInspector.toLayer(() => Effect.succeed(detail)),
          SubmitAdminAction.toLayer(() => Effect.succeed(false))
        )
      )
    )
  )
})

it("opens and cancels Create for a create-only operator without touching controlled inspection", async () => {
  const { client, calls, writes } = fixture(["user:create"])
  const page = await readPage(client, {
    config,
    table: initialTable,
    page: 0,
    signal
  })
  const onSelectedUserIdChange = vi.fn<(id: string | undefined) => void>()
  const inspect = vi.fn<typeof ReadAdminInspector.Service>(() =>
    Effect.die("Unexpected inspector read")
  )
  const submit = vi.fn<typeof SubmitAdminAction.Service>(() =>
    Effect.die("Unexpected mutation")
  )
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(AdminUsers, {
          selectedUserId: "one",
          onSelectedUserIdChange
        })
        const password = HtmlLocator.label(config.localization.password)
        yield* play.click(button(config.localization.createUser))
        yield* play.expect(password).toHaveAttribute("type", "password")
        yield* play.click(button(config.localization.cancel))
        yield* play.expect(password).toBeAbsent()
        yield* play.click(button(config.localization.createUser))
        yield* play.expect(password).toExist()
        yield* play.click(button(config.localization.cancel))
      })
    ).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestHost.layer(),
          ReadAdminPage.toLayer(() => Effect.succeed(page)),
          ReadAdminInspector.toLayer(inspect),
          SubmitAdminAction.toLayer(submit)
        )
      )
    )
  )
  expect(onSelectedUserIdChange).not.toHaveBeenCalled()
  expect(inspect).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
  expect(calls.every(({ path }) => path === "has-permission")).toBe(true)
  expect(writes).toStrictEqual([])
})

const user = {
  id: "one",
  name: "Example",
  email: "fixture@example.test",
  emailVerified: false,
  createdAt: "2026-01-01",
  role: "user",
  quota: 7
}
function fixture(
  allowed: string[],
  detailId = "one",
  sessionUser = "one",
  total = 21
) {
  const writes: unknown[] = []
  const calls: { path: string; query: URLSearchParams }[] = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const path = url.pathname.split("/").at(-1) ?? ""
    calls.push({ path, query: url.searchParams })
    if (path === "update-user" || path === "create-user") {
      const body: unknown = await request.json()
      writes.push(body)
    }
    if (path === "get-session")
      return Response.json({
        user: { id: "actor" },
        session: { id: "fixture" }
      })
    if (path === "has-permission") {
      const body: { permissions: Record<string, string[]> } =
        await request.json()
      const permission = Object.entries(body.permissions)[0]
      if (!permission) throw new Error("Missing synthetic permission")
      const [resource, actions] = permission
      return Response.json({
        success: allowed.includes(`${resource}:${actions[0]}`)
      })
    }
    if (path === "list-users") return Response.json({ users: [user], total })
    if (path === "get-user") return Response.json({ ...user, id: detailId })
    if (path === "list-user-sessions")
      return Response.json({
        sessions: [
          {
            id: "s",
            token: "sensitive-fixture",
            userId: sessionUser,
            userAgent: "fixture",
            createdAt: "2026-01-01T12:00:00Z",
            expiresAt: "2026-02-01T12:00:00Z",
            ipAddress: "192.0.2.1"
          }
        ]
      })
    if (
      path === "create-user" ||
      path === "set-role" ||
      path === "ban-user" ||
      path === "unban-user" ||
      path === "impersonate-user"
    )
      return Response.json({ user: { ...user, id: detailId } })
    if (path === "update-user") return Response.json({ ...user, id: detailId })
    if (path === "set-user-password") return Response.json({ status: true })
    if (
      ["remove-user", "revoke-user-sessions", "revoke-user-session"].includes(
        path
      )
    )
      return Response.json({ success: true })
    throw new Error("unexpected synthetic call")
  })
  const client = createAuthClient({
    baseURL: "http://localhost",
    plugins: [adminClient()],
    fetchOptions: { customFetchImpl: fetch }
  })
  return { client, calls, writes }
}

it("does not submit a password with list/get but no set-password permission", async () => {
  const { client, calls } = fixture(["user:list", "user:get"])
  expect(
    await submitAction(client, {
      config,
      id: "one",
      action: "password",
      entries: [["password", "synthetic-only"]],
      signal
    })
  ).toBe(false)
  expect(calls.some(({ path }) => path === "set-user-password")).toBe(false)
})
it.each([
  ["create", "user:create", "create-user"],
  ["profile", "user:update", "update-user"],
  ["profile", "user:set-role", "set-role"],
  ["ban", "user:ban", "ban-user"],
  ["remove", "user:delete", "remove-user"],
  ["password", "user:set-password", "set-user-password"],
  ["impersonate", "user:impersonate", "impersonate-user"],
  ["revoke", "session:revoke", "revoke-user-session"],
  ["revokeAll", "session:revoke", "revoke-user-sessions"]
] as const)(
  "submits %s only with %s through the configured client",
  async (action, grant, endpoint) => {
    const entries = [
      ["name", "Fixture"],
      ["email", "fixture@example.test"],
      ["role", "user"],
      ["password", "synthetic"],
      ["sessionId", "s"]
    ] as const
    for (const allowed of [false, true]) {
      const { client, calls } = fixture([
        "user:list",
        "user:get",
        "session:list",
        ...(allowed ? [grant] : [])
      ])
      expect(
        await submitAction(client, {
          config,
          id: "one",
          action,
          entries,
          signal
        })
      ).toBe(allowed)
      expect(calls.filter(({ path }) => path === endpoint)).toHaveLength(
        allowed ? 1 : 0
      )
    }
  }
)

it("reloads the last valid page after a total shrinks and refuses malformed totals", async () => {
  const { client, calls } = fixture(["user:list"])
  expect(
    await readPage(client, { config, table: initialTable, page: 3, signal })
  ).toMatchObject({ _tag: "Ready", page: 1, total: 21 })
  expect(
    calls
      .filter((s) => s.path === "list-users")
      .map((s) => s.query.get("offset"))
  ).toStrictEqual(["60", "20"])
  const bad = fixture(["user:list"], "one", "one", -1)
  expect(
    await readPage(bad.client, { config, table: initialTable, page: 0, signal })
  ).toMatchObject({ _tag: "Failed" })
})
const config = adminPlugin()
const signal = new AbortController().signal

it("renders and submits only configured writable typed fields, keeping field values private", async () => {
  const extended = {
    ...config,
    additionalFields: [
      {
        name: "quota",
        label: "Quota",
        type: "number" as const,
        required: true
      },
      {
        name: "reference",
        label: "Reference",
        type: "string" as const,
        readOnly: true
      }
    ]
  }
  const { client, writes } = fixture(["user:list", "user:get", "user:update"])
  const detail = await readInspector(client, {
    config: extended,
    id: "one",
    signal
  })
  expect(
    Inspector.is("Ready")(detail) && Redacted.value(detail.detail)
  ).toMatchObject({ additional: { quota: "7" } })
  expect(
    await submitAction(client, {
      config: extended,
      id: "one",
      action: "profile",
      entries: [
        ["name", "Fixture"],
        ["additional.quota", "12"],
        ["additional.reference", "ignored"],
        ["additional.role", "ignored"]
      ],
      signal
    })
  ).toBe(true)
  expect(writes).toStrictEqual([
    { userId: "one", data: { name: "Fixture", quota: 12 } }
  ])
  expect(
    await submitAction(client, {
      config: extended,
      id: "one",
      action: "profile",
      entries: [
        ["name", "Fixture"],
        ["additional.quota", ""]
      ],
      signal
    })
  ).toBe(false)
  expect(writes).toHaveLength(1)
  const page = await readPage(client, {
    config: extended,
    table: initialTable,
    page: 0,
    signal
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(makeAdminUsers(extended), {})
        scene
          .resolve(ReadAdminPage, page)
          .fire(HtmlLocator.role("button", { name: "Example" }), "click", {})
          .resolve(ReadAdminInspector, detail)
          .expect(HtmlLocator.label("Quota"))
          .toHaveAttribute("value", "7")
          .expect(HtmlLocator.label("Reference"))
          .toBeDisabled()
        expect(JSON.stringify(detail)).not.toContain("quota")
      })
    )
  )
})

it("seeds creation defaults and validates typed values before a disposable create", async () => {
  const extended = {
    ...config,
    additionalFields: [
      {
        name: "domain",
        label: "Domain",
        type: "string" as const,
        defaultValue: "example.test",
        validate: (v: unknown) => {
          if (v !== "example.test")
            throw new Error("synthetic private validation detail")
        }
      }
    ]
  }
  const { client, writes } = fixture(["user:create"])
  const page = await readPage(client, {
    config: extended,
    table: initialTable,
    page: 0,
    signal
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(makeAdminUsers(extended), {})
        scene
          .resolve(ReadAdminPage, page)
          .fire(
            HtmlLocator.role("button", { name: "Create user" }),
            "click",
            {}
          )
          .expect(HtmlLocator.label("Domain"))
          .toHaveAttribute("value", "example.test")
      })
    )
  )
  for (const domain of ["invalid", "example.test"])
    expect(
      await submitAction(client, {
        config: extended,
        id: "",
        action: "create",
        entries: [
          ["name", "Fixture"],
          ["email", "u@example.test"],
          ["password", "synthetic"],
          ["additional.domain", domain]
        ],
        signal
      })
    ).toBe(domain === "example.test")
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    data: { domain: "example.test", emailVerified: false }
  })
})

it("keeps rows disabled while paging the same scope and removes them on denial", async () => {
  const { client } = fixture(["user:list", "user:get"])
  const page = await readPage(client, {
    config,
    table: initialTable,
    page: 0,
    signal
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AdminUsers, {
          scopeKey: "fixture-session"
        })
        const row = HtmlLocator.role("button", { name: "Example" })
        scene
          .resolve(ReadAdminPage, page)
          .fire(HtmlLocator.role("button", { name: "Next page" }), "click", {})
          .expect(row)
          .toBeDisabled()
          .resolve(
            ReadAdminPage,
            Page.Denied({ canCreate: false, canSetRole: false })
          )
          .expect(row)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  )
})

it.each([
  ["fixture", true],
  ["", false]
] as const)(
  "retains rows during a search only for a bound scope (%s)",
  async (scopeKey, retained) => {
    const { client } = fixture(["user:list", "user:get"])
    const page = await readPage(client, {
      config,
      table: initialTable,
      page: 0,
      signal
    })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(AdminUsers, { scopeKey })
          const row = HtmlLocator.role("button", { name: "Example" })
          scene
            .resolve(ReadAdminPage, page)
            .fire(Locator.tag("form"), "submit", {
              entries: [
                ["search", "synthetic"],
                ["field", "name"]
              ],
              fields: { search: "synthetic", field: "name" }
            })
          if (retained) scene.expect(row).toBeDisabled()
          else scene.expect(row).toBeAbsent()
          scene.resolve(ReadAdminPage, Page.Failed()).expect(row).toBeAbsent()
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
  }
)

it("never renders retained rows after a scope prop changes, including while an old-page result settles", async () => {
  const { client } = fixture(["user:list", "user:get"])
  const page = await readPage(client, {
    config,
    table: initialTable,
    page: 0,
    signal
  })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(AdminUsers, { scopeKey: "first" })
        const row = HtmlLocator.role("button", { name: "Example" })
        scene
          .resolve(ReadAdminPage, page)
          .fire(HtmlLocator.role("button", { name: "Next page" }), "click", {})
          .props({ scopeKey: "second" })
          .expect(row)
          .toBeAbsent()
          .resolve(ReadAdminPage, page)
          .expect(row)
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  )
})

it("honors externally controlled selection and opens contributed tabs for only that user", async () => {
  const { client } = fixture(["user:list", "user:get"])
  const page = await readPage(client, {
    config,
    table: initialTable,
    page: 0,
    signal
  })
  const detail = await readInspector(client, { config, id: "one", signal })
  const component = Html.component({
    name: "UserContribution",
    props: Schema.Struct({ userId: Schema.String }),
    model: Schema.Null,
    message: Schema.Never
  }).make({
    init: () => null,
    update: () => null,
    view: (h) => h.div.children(h.props.userId)
  })
  const extended = {
    ...config,
    plugins: [
      {
        id: "extension",
        adminUserTabs: [
          { id: "details", label: "Extension details", component }
        ]
      }
    ]
  }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(makeAdminUsers(extended), {
          selectedUserId: "one",
          onSelectedUserIdChange: () => {}
        })
        scene
          .resolve(ReadAdminPage, page)
          .resolve(ReadAdminInspector, detail)
          .childEmit(Tabs, {
            _tag: "Selected",
            value: "extension:details",
            activationDirection: "right"
          })
        expect(
          scene.current.query(
            HtmlLocator.role("tabpanel", { name: "Extension details" })
          )
        ).toBeDefined()
      })
    )
  )
})

it("resolves a contributed static admin route without falling back to users", async () => {
  const component = Html.component({
    name: "AdminContribution",
    props: Schema.Struct({}),
    model: Schema.Null,
    message: Schema.Never
  }).make({
    init: () => null,
    update: () => null,
    view: (h) => h.p.children("Extension content")
  })
  const extended = {
    ...config,
    plugins: [
      {
        id: "extension",
        adminTabs: [
          { id: "report", path: "custom-report", label: "Report", component }
        ]
      }
    ]
  }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(makeAdmin(extended), {
          path: "custom-report"
        })
        scene
          .expect(HtmlLocator.role("link", { name: "Report" }))
          .toHaveAttribute("aria-current", "page")
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  )
})

it.each(["unban", "revoke"] as const)(
  "issues %s directly without a confirmation dialog",
  async (action) => {
    const { client } = fixture([
      "user:list",
      "user:get",
      "user:ban",
      "session:list",
      "session:revoke"
    ])
    const page = await readPage(client, {
      config,
      table: initialTable,
      page: 0,
      signal
    })
    const detail = await readInspector(client, { config, id: "one", signal })
    if (!Inspector.is("Ready")(detail))
      throw new Error("Expected synthetic detail")
    const snapshot = Redacted.value(detail.detail)
    const banned = Inspector.Ready({
      detail: Redacted.make({
        ...snapshot,
        user: { ...snapshot.user, banned: true }
      })
    })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(AdminUsers, {})
          scene
            .resolve(ReadAdminPage, page)
            .fire(HtmlLocator.role("button", { name: "Example" }), "click", {})
            .resolve(ReadAdminInspector, banned)
          if (action === "revoke")
            scene.childEmit(Tabs, {
              _tag: "Selected",
              value: "sessions",
              activationDirection: "right"
            })
          scene
            .fire(
              HtmlLocator.role("button", {
                name: action === "revoke" ? "Revoke" : "Unban user"
              }),
              "click",
              {}
            )
            .expectExact(SubmitAdminAction)
          scene
            .expect(
              HtmlLocator.role("button", {
                name: action === "revoke" ? "Revoke" : "Unban user"
              })
            )
            .toBeDisabled()
            .resolve(SubmitAdminAction, false)
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
  }
)
it("preserves create without list, and independently gates the create role picker", async () => {
  const { client, calls } = fixture(["user:create", "user:set-role"])
  expect(
    await readPage(client, { config, table: initialTable, page: 0, signal })
  ).toMatchObject({ _tag: "Denied", canCreate: true, canSetRole: true })
  expect(calls.some(({ path }) => path === "list-users")).toBe(false)
})

it.each([
  ["actor", [], false],
  ["one", ["user:impersonate"], false],
  ["one", ["user:impersonate", "user:impersonate-admins"], true]
] as const)(
  "checks self and admin targets for %s with %j",
  async (id, grants, expected) => {
    const { client } = fixture(
      [
        "user:list",
        "user:get",
        "user:ban",
        "session:list",
        "session:revoke",
        ...grants
      ],
      id,
      id
    )
    const result = await readInspector(client, {
      config: adminPlugin({ adminUserIds: [id] }),
      id,
      signal
    })
    expect(
      Inspector.is("Ready")(result) && Redacted.value(result.detail).access
    ).toMatchObject({
      impersonate: expected,
      ban: id !== "actor",
      revoke: id !== "actor"
    })
  }
)

it("denies list before requesting users", async () => {
  const { client, calls } = fixture([])
  expect(
    await readPage(client, { config, table: initialTable, page: 0, signal })
  ).toMatchObject({ _tag: "Denied" })
  expect(calls.some(({ path }) => path === "list-users")).toBe(false)
})
it("uses server offsets, filter, search and sort and redacts rows", async () => {
  const { client, calls } = fixture(["user:list"])
  const result = await readPage(client, {
    config,
    table: { ...initialTable, search: " ex ", status: "banned" },
    page: 1,
    signal
  })
  expect(Page.is("Ready")(result)).toBe(true)
  expect(JSON.stringify(result)).not.toContain(user.email)
  expect(
    Object.fromEntries(
      calls.find(({ path }) => path === "list-users")?.query ?? []
    )
  ).toMatchObject({
    limit: "20",
    offset: "20",
    searchValue: "ex",
    searchField: "email",
    searchOperator: "contains",
    filterValue: "true",
    sortBy: "createdAt",
    sortDirection: "desc"
  })
})
it("rejects a different detail user and never requests sessions without access", async () => {
  const { client, calls } = fixture(["user:list", "user:get"], "other")
  expect(
    await readInspector(client, { config, id: "one", signal })
  ).toMatchObject({ _tag: "Failed" })
  expect(calls.some(({ path }) => path === "list-user-sessions")).toBe(false)
})
it.each([true, false])(
  "renders populated session metadata without enabling revoke (showIpAddress=%s)",
  async (showIpAddress) => {
    const configured = adminPlugin({ showIpAddress })
    const { client } = fixture(["user:list", "user:get", "session:list"])
    const page = await readPage(client, {
      config: configured,
      table: initialTable,
      page: 0,
      signal
    })
    const detail = await readInspector(client, {
      config: configured,
      id: "one",
      signal
    })
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(makeAdminUsers(configured), {})
          scene
            .resolve(ReadAdminPage, page)
            .fire(HtmlLocator.role("button", { name: "Example" }), "click", {})
            .resolve(ReadAdminInspector, detail)
            .childEmit(Tabs, {
              _tag: "Selected",
              value: "sessions",
              activationDirection: "right"
            })
            .expect(Locator.text("fixture", { exact: true }))
            .toExist()
            .expect(
              HtmlLocator.role("button", {
                name: configured.localization.revoke
              })
            )
            .toBeDisabled()
          const ip = Locator.text("192.0.2.1", { exact: true })
          if (showIpAddress) scene.expect(ip).toExist()
          else scene.expect(ip).toBeAbsent()

          scene
            .expect(
              Locator.text(
                `${displayDate("2026-01-01T12:00:00Z")} · ${displayDate("2026-02-01T12:00:00Z")}`,
                { exact: true }
              )
            )
            .toExist()
            .expect(Locator.text("sensitive-fixture", { exact: true }))
            .toBeAbsent()
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
  }
)

it("rejects foreign sessions and never publishes session tokens", async () => {
  const { client } = fixture(
    ["user:list", "user:get", "session:list"],
    "one",
    "other"
  )
  expect(
    await readInspector(client, { config, id: "one", signal })
  ).toMatchObject({ _tag: "Failed" })
  const valid = fixture(["user:list", "user:get", "session:list"])
  const result = await readInspector(valid.client, {
    config,
    id: "one",
    signal
  })
  expect(Inspector.is("Ready")(result)).toBe(true)
  if (!Inspector.is("Ready")(result))
    throw new Error("Expected inspector details")
  expect(JSON.stringify(Redacted.value(result.detail))).not.toContain(
    "sensitive-fixture"
  )
})
