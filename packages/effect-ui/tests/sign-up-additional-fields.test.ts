import type { AdditionalField } from "@better-auth-ui/core"
import { betterAuth } from "better-auth"
import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { getMigrations } from "better-auth/db/migration"
import { username } from "better-auth/plugins/username"
import { Array, Effect, Layer, Redacted } from "effect"
import { MessageLog } from "effect/ui"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, test } from "vitest"
import * as sdk from "../src"

const baseURL = "https://auth.example.test"
const credentials = {
  name: "Fixture User",
  email: "fixture-fields@example.test",
  password: " synthetic-only "
}
const alternate = "fixture_fields"
const text = {
  name: "nicknameHint",
  label: "Hint",
  signUp: true,
  type: "string"
} as const
const checkbox = {
  name: "showWelcome",
  label: "Show welcome",
  signUp: true,
  type: "boolean",
  inputType: "checkbox"
} as const
const fields: readonly AdditionalField[] = [
  text,
  checkbox,
  { ...text, name: "displayHint", readOnly: true },
  { ...text, name: "profileNote", signUp: false },
  { ...text, name: "RoLe" },
  { ...text, name: "query" },
  { ...text, name: "fetchOptions" },
  { ...text, name: "constructor" },
  { ...text, name: "has space" },
  { ...text, name: "choices", inputType: "select" },
  { ...checkbox, name: "switchField", inputType: "switch" },
  { ...text, name: "implicitBoolean", type: "boolean" },
  {
    ...text,
    name: "custom",
    validate: () => {
      throw new Error("Must not run")
    }
  },
  {
    ...text,
    name: "rendered",
    render: () => {
      throw new Error("Must not run")
    }
  },
  { ...text, name: "Collision" },
  { ...text, name: "collision" }
]

type Variant = "email" | "email detailed" | "username" | "username detailed"

const variants: readonly Variant[] = [
  "email",
  "email detailed",
  "username",
  "username detailed"
]

type Values = sdk.SignUpFieldValues

const defaultAccount = { email: credentials.email, username: alternate }
const user = { id: "fixture-user" }
const session = { user, session: { userId: user.id } }
const writePath = "/api/auth/sign-up/email"
const readPath =
  "/api/auth/get-session?disableCookieCache=true&disableRefresh=true"

function fixture(
  mode: Variant,
  {
    write = () => Response.json({ user, token: "fixture-token" }),
    read = () => Response.json(session)
  }: Readonly<{ write?: () => Response; read?: () => Response }> = {}
) {
  const requests: globalThis.Request[] = []
  const authClient = createAuthClient({
    baseURL,
    plugins: mode.startsWith("username") ? [usernameClient()] : [],
    fetchOptions: {
      retry: 1,
      customFetchImpl(input, init) {
        const request = new globalThis.Request(input, init)
        requests.push(request)
        const url = new URL(request.url)
        if (url.pathname === writePath) {
          return Promise.resolve(write())
        } else if (url.pathname === "/api/auth/get-session") {
          return Promise.resolve(read())
        }
        throw new Error("Unexpected fixture request")
      }
    }
  })
  return { authClient, requests }
}

type Client = ReturnType<typeof fixture>["authClient"]

function setup(
  mode: Variant,
  {
    authClient,
    descriptors = fields,
    account = defaultAccount
  }: Readonly<{
    authClient: Client
    descriptors?: readonly AdditionalField[]
    account?: typeof defaultAccount
  }>
) {
  const settings = sdk.AuthSettings.layer({
    authClient,
    plugins: [
      {
        id: "fixture",
        additionalFields: [
          { ...text, type: "boolean", inputType: "checkbox" },
          { ...text, name: "pluginHint" }
        ]
      }
    ],
    additionalFields: descriptors
  })
  function input(values?: Values) {
    return {
      name: Redacted.make(credentials.name),
      email: Redacted.make(account.email),
      password: Redacted.make(credentials.password),
      ...(values !== undefined && { additionalFields: Redacted.make(values) })
    }
  }
  function withSettings<Service>(
    layer: Layer.Layer<Service, never, sdk.AuthSettings>
  ) {
    return Layer.provide(layer, settings)
  }
  function run(values?: Values) {
    const args = input(values)
    const usernameArgs = { ...args, username: Redacted.make(account.username) }
    const handlers = {
      email: () =>
        sdk.SignUpWithEmail.make(args).effect.pipe(
          Effect.provide(
            withSettings(sdk.SignUpWithEmail.layerWithAdditionalFields)
          )
        ),
      "email detailed": () =>
        sdk.SignUpWithEmailDetailed.make(args).effect.pipe(
          Effect.provide(
            withSettings(sdk.SignUpWithEmailDetailed.layerWithAdditionalFields)
          )
        ),
      username: () =>
        sdk.SignUpEmail.make(usernameArgs).effect.pipe(
          Effect.provide(
            withSettings(sdk.SignUpEmail.layerWithAdditionalFields)
          )
        ),
      "username detailed": () =>
        sdk.SignUpEmailDetailed.make(usernameArgs).effect.pipe(
          Effect.provide(
            withSettings(sdk.SignUpEmailDetailed.layerWithAdditionalFields)
          )
        )
    } satisfies globalThis.Record<
      Variant,
      () => Effect.Effect<typeof sdk.SignUpEmailDetailedOutcome.Type>
    >

    return Effect.runPromise(handlers[mode]())
  }
  return { input, run }
}

describe.each(variants)("settings-backed %s registration", (mode) => {
  test.each([
    [
      {
        nicknameHint: "  Violet  ",
        showWelcome: false,
        pluginHint: "accepted"
      },
      { nicknameHint: "  Violet  ", showWelcome: false, pluginHint: "accepted" }
    ],
    [{ nicknameHint: "  " }, { nicknameHint: "  " }],
    [{ nicknameHint: "" }, { nicknameHint: null }],
    [{ nicknameHint: null }, { nicknameHint: null }],
    [undefined, {}]
  ] as const)(
    "preserves supplied values and omits absent fields (%j)",
    async (values, projected) => {
      const { authClient, requests } = fixture(mode)
      expect(await setup(mode, { authClient }).run(values)).toStrictEqual({
        _tag: "Accepted"
      })
      expect(
        Array.map(requests, ({ url, method, redirect, cache }) => ({
          path: url.slice(baseURL.length),
          method,
          redirect,
          cache
        }))
      ).toStrictEqual([
        {
          path: writePath,
          method: "POST",
          redirect: "error",
          cache: "no-store"
        },
        { path: readPath, method: "GET", redirect: "error", cache: "no-store" }
      ])
      expect(await requests[0]?.json()).toStrictEqual({
        ...credentials,
        ...(mode.startsWith("username") && { username: alternate }),
        ...projected
      })
      expect(requests[1]?.body).toBeNull()
    }
  )

  test.each<[unknown]>([
    [{ unknown: "invalid" }],
    [{ displayHint: "invalid" }],
    [{ profileNote: "invalid" }],
    [{ choices: "invalid" }],
    [{ switchField: false }],
    [{ implicitBoolean: false }],
    [{ custom: "invalid" }],
    [{ rendered: "invalid" }],
    [{ Collision: "invalid" }],
    [{ RoLe: "invalid" }],
    [{ query: "invalid" }],
    [{ fetchOptions: "invalid" }],
    [{ constructor: "invalid" }],
    [{ ["__proto__"]: "invalid" }],
    [{ "has space": "invalid" }],
    [{ nicknameHint: false }],
    [{ showWelcome: "false" }],
    [{ showWelcome: null }],
    [{ showWelcome: 0 }],
    [{ showWelcome: undefined }]
  ])("rejects invalid submitted fields locally (%j)", async (values) => {
    const { authClient, requests } = fixture(mode)
    expect(
      await setup(mode, { authClient }).run(values as Values)
    ).toStrictEqual({
      _tag: "Rejected"
    })
    expect(requests).toStrictEqual([])
  })

  test.each<[Values | undefined]>([
    [undefined],
    [{}],
    [{ nicknameHint: null, showWelcome: true }],
    [{ nicknameHint: "", showWelcome: true }],
    [{ nicknameHint: "Violet", showWelcome: false }]
  ])(
    "does not fill missing required values with UI defaults (%j)",
    async (values) => {
      const { authClient, requests } = fixture(mode)
      const required = [
        { ...text, required: true, defaultValue: "UI seed" },
        { ...checkbox, required: true, defaultValue: true }
      ]
      const registration = setup(mode, { authClient, descriptors: required })
      expect(await registration.run(values)).toStrictEqual({ _tag: "Rejected" })
      expect(requests).toStrictEqual([])
    }
  )

  test("retains exact signup breach classification without reading a session", async () => {
    const { authClient, requests } = fixture(mode, {
      write: () =>
        Response.json({ code: "PASSWORD_COMPROMISED" }, { status: 400 })
    })
    expect(
      await setup(mode, { authClient }).run({ showWelcome: false })
    ).toStrictEqual({
      _tag: mode.endsWith("detailed") ? "PasswordCompromised" : "Unconfirmed"
    })
    expect(
      Array.map(requests, (request) => request.url.slice(baseURL.length))
    ).toStrictEqual([writePath])
  })

  test("never accepts a stale session", async () => {
    const { authClient, requests } = fixture(mode, {
      read: () => Response.json({ ...session, session: { userId: "stale" } })
    })
    expect(
      await setup(mode, { authClient }).run({ showWelcome: false })
    ).toStrictEqual({
      _tag: "Unconfirmed"
    })
    expect(
      Array.map(requests, (request) => request.url.slice(baseURL.length))
    ).toStrictEqual([writePath, readPath])
  })
})

test("Command diagnostic encoding redacts the entire additional field record", () => {
  const { authClient } = fixture("email")
  const args = setup("email", { authClient }).input({
    nicknameHint: "private fixture hint",
    showWelcome: false
  })
  const usernameArgs = { ...args, username: Redacted.make(alternate) }
  for (const command of [
    sdk.SignUpWithEmail.make(args),
    sdk.SignUpWithEmailDetailed.make(args),
    sdk.SignUpEmail.make(usernameArgs),
    sdk.SignUpEmailDetailed.make(usernameArgs)
  ]) {
    const diagnostic = MessageLog.encodeCommand(command).args
    expect(diagnostic).toHaveProperty("additionalFields", { "~redacted": true })
    expect(JSON.stringify(diagnostic)).not.toMatch(
      /nicknameHint|private fixture hint|showWelcome/u
    )
  }
})

test.each(["email", "username"] as const)(
  "%s signup persists explicit null and false separately from defaults in locked Better Auth",
  async (mode) => {
    const database = new DatabaseSync(":memory:")
    const options = {
      database,
      baseURL,
      secret: "synthetic-registration-fixture-only-7ba48f60e92c42a1",
      logger: { disabled: true },
      emailAndPassword: { enabled: true },
      user: {
        additionalFields: {
          nicknameHint: {
            type: "string",
            required: false,
            defaultValue: "server default"
          },
          showWelcome: { type: "boolean", required: false, defaultValue: true }
        }
      },
      plugins: mode === "username" ? [username()] : []
    } as const
    try {
      await (await getMigrations(options)).runMigrations()
      const auth = betterAuth(options)
      for (const [index, values] of [
        undefined,
        { nicknameHint: null, showWelcome: false },
        { nicknameHint: "  Violet  ", showWelcome: true }
      ].entries()) {
        const email = `fixture-${index}@example.test`
        let cookie: string | undefined
        const authClient = createAuthClient({
          baseURL,
          plugins: [usernameClient()],
          fetchOptions: {
            async customFetchImpl(input, init) {
              const request = new globalThis.Request(input, init)
              request.headers.set("origin", baseURL)
              if (
                request.method === "POST" &&
                new URL(request.url).pathname === writePath
              ) {
                const response = await auth.handler(request)
                cookie = Array.map(
                  response.headers.getSetCookie(),
                  (header) => header.split(";", 1)[0]
                ).join("; ")
                return response
              } else if (
                request.method === "GET" &&
                new URL(request.url).pathname === "/api/auth/get-session"
              ) {
                if (cookie) request.headers.set("cookie", cookie)
                return auth.handler(request)
              }
              throw new Error("Unexpected fixture request")
            }
          }
        })
        const registration = setup(mode, {
          authClient,
          account: { email, username: `fixture_${index}` }
        })
        expect(await registration.run(values)).toStrictEqual({
          _tag: "Accepted"
        })
      }
      const rows = database
        .prepare('SELECT nicknameHint, showWelcome FROM "user" ORDER BY email')
        .all()
      expect(Array.map(rows, (row) => ({ ...row }))).toStrictEqual([
        { nicknameHint: "server default", showWelcome: 1 },
        { nicknameHint: null, showWelcome: 0 },
        { nicknameHint: "  Violet  ", showWelcome: 1 }
      ])
    } finally {
      database.close()
    }
  }
)
