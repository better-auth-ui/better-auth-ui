import { defaultAuthLocale } from "@better-auth-ui/core"
import { createAuthClient } from "better-auth/client"
import { anonymousClient } from "better-auth/client/plugins"
import { Effect, Option } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  SignInAnonymous,
  signInAnonymousLayer,
  anonymousPlugin,
  readAnonymousOptions
} from "../src"

const read = (...plugins: ReturnType<typeof anonymousPlugin>[]) =>
  Effect.runSync(
    AuthSettings.pipe(
      Effect.map(readAnonymousOptions),
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          plugins,
          locale: {
            ...defaultAuthLocale,
            plugins: { anonymous: { continueAsGuest: "Local guest" } }
          }
        })
      )
    )
  )

it("resolves anonymous copy only for registered roots, with overrides before locale", () => {
  expect(read()).toStrictEqual(Option.none())
  expect(
    Option.getOrThrow(read(anonymousPlugin())).localization.continueAsGuest
  ).toBe("Local guest")
  expect(
    Option.getOrThrow(
      read(
        anonymousPlugin({ localization: { continueAsGuest: "Custom guest" } })
      )
    ).localization.continueAsGuest
  ).toBe("Custom guest")
})

const guest = { id: "guest", isAnonymous: true }
const snapshot = (user = guest, userId = user.id) => ({
  user,
  session: { userId }
})
it.each([
  ["matched guest", guest, snapshot(), 200, "Confirmed"],
  [
    "non-guest sign-in",
    { ...guest, isAnonymous: false },
    snapshot(),
    200,
    "Unavailable"
  ],
  ["no new session", guest, null, 200, "Unavailable"],
  [
    "different guest",
    guest,
    snapshot({ ...guest, id: "old" }),
    200,
    "Unavailable"
  ],
  ["wrong owner", guest, snapshot(guest, "old"), 200, "Unavailable"],
  [
    "not guest",
    guest,
    snapshot({ ...guest, isAnonymous: false }),
    200,
    "Unavailable"
  ],
  [
    "empty id",
    { ...guest, id: "" },
    snapshot({ ...guest, id: "" }),
    200,
    "Unavailable"
  ],
  ["provider failure", guest, snapshot(), 403, "Unavailable"]
] as const)(
  "confirms only a freshly verified guest: %s",
  async (_, user, session, status, expected) => {
    const calls: string[] = []
    const confined: boolean[] = []
    const client = createAuthClient({
      baseURL: "http://localhost:3210",
      plugins: [anonymousClient()],
      fetchOptions: {
        customFetchImpl(input, init) {
          const url = new URL(input instanceof Request ? input.url : input)
          confined.push(
            init?.mode === "same-origin" &&
              init.credentials === "same-origin" &&
              init.redirect === "error"
          )
          calls.push(`${init?.method} ${url.pathname}${url.search}`)
          return Promise.resolve(
            url.pathname.endsWith("/sign-in/anonymous")
              ? Response.json({ user }, { status })
              : Response.json(session)
          )
        }
      }
    })
    expect(
      await Effect.runPromise(
        SignInAnonymous.make({}).effect.pipe(
          Effect.provide(signInAnonymousLayer(client))
        )
      )
    ).toBe(expected)
    expect(confined).toStrictEqual(status === 200 ? [true, true] : [true])
    expect(calls).toStrictEqual([
      "POST /api/auth/sign-in/anonymous",
      ...(status === 200
        ? ["GET /api/auth/get-session?disableCookieCache=true"]
        : [])
    ])
  }
)
