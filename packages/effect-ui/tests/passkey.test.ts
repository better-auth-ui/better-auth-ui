import { defaultAuthLocale } from "@better-auth-ui/core"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { expect, it, vi } from "vitest"
import {
  AuthSettings,
  SignInPasskey,
  passkeyPlugin,
  readPasskeyOptions,
  signInPasskeyLayer
} from "../src"

const read = (...plugins: ReturnType<typeof passkeyPlugin>[]) =>
  Effect.runSync(
    AuthSettings.pipe(
      Effect.map(readPasskeyOptions),
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          plugins,
          locale: {
            ...defaultAuthLocale,
            plugins: { passkey: { passkey: "Locale passkey" } }
          }
        })
      )
    )
  )

it("resolves only registered plugins, preserving preferences and localization precedence", () => {
  expect(read()).toStrictEqual(Option.none())
  const defaults = Option.getOrThrow(read(passkeyPlugin()))
  expect(defaults.autoFill).toBe(true)
  expect(defaults.authenticatorAttachment).toBeUndefined()
  expect(defaults.localization.passkey).toBe("Locale passkey")
  for (const authenticatorAttachment of [
    "cross-platform",
    "platform"
  ] as const) {
    expect(
      Option.getOrThrow(
        read(
          passkeyPlugin({
            autoFill: false,
            authenticatorAttachment,
            localization: { passkey: "Custom" }
          })
        )
      )
    ).toMatchObject({
      autoFill: false,
      authenticatorAttachment,
      localization: { passkey: "Custom" }
    })
  }
})

const session = (id = "new", userId = "user", owner = userId) => ({
  session: { id, userId },
  user: { id: owner }
})
const reply = (data: unknown, error: unknown = null) => ({ data, error })

it.each([
  ["button", false, reply(session()), reply(session()), "SignedIn", true],
  ["conditional", true, reply(session()), reply(session()), "SignedIn", true],
  [
    "missing assertion",
    false,
    reply(null),
    reply(session()),
    "Unavailable",
    false
  ],
  [
    "empty session id",
    true,
    reply(session("")),
    reply(session("")),
    "Unavailable",
    false
  ],
  [
    "empty owner",
    false,
    reply(session("new", "")),
    reply(session("new", "")),
    "Unavailable",
    false
  ],
  [
    "provider owner mismatch",
    false,
    reply(session("new", "other", "user")),
    reply(session()),
    "Unavailable",
    false
  ],
  [
    "denied",
    true,
    reply(null, { code: "AUTHENTICATION_FAILED" }),
    reply(session()),
    "Unavailable",
    false
  ],
  ...[
    "AUTH_CANCELLED",
    "ERROR_CEREMONY_ABORTED",
    "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"
  ].map(
    (code) =>
      [
        code,
        true,
        reply(null, { code }),
        reply(session()),
        "Cancelled",
        false
      ] as const
  ),
  [
    "stale session",
    false,
    reply(session()),
    reply(session("old")),
    "Unavailable",
    true
  ],
  [
    "different user",
    true,
    reply(session()),
    reply(session("new", "other")),
    "Unavailable",
    true
  ],
  [
    "session owner mismatch",
    false,
    reply(session()),
    reply(session("new", "user", "other")),
    "Unavailable",
    true
  ],
  ["no session", true, reply(session()), reply(null), "Unavailable", true],
  [
    "session lookup failed",
    true,
    reply(session()),
    reply(session(), {}),
    "Unavailable",
    true
  ]
] as const)(
  "verifies %s",
  async (_, autoFill, assertion, snapshot, expected, shouldRead) => {
    const passkey = vi
      .fn<() => Promise<typeof assertion>>()
      .mockResolvedValue(assertion)
    const getSession = vi
      .fn<() => Promise<typeof snapshot>>()
      .mockResolvedValue(snapshot)
    const outcome = await Effect.runPromise(
      SignInPasskey.make({ autoFill }).effect.pipe(
        Effect.provide(signInPasskeyLayer({ signIn: { passkey }, getSession }))
      )
    )
    expect(outcome).toBe(expected)
    const fetchOptions = {
      signal: expect.any(AbortSignal),
      throw: false,
      retry: 0,
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
      cache: "no-store"
    }
    expect(passkey).toHaveBeenCalledExactlyOnceWith({ autoFill, fetchOptions })
    const sessionRequest = {
      query: { disableCookieCache: true, disableRefresh: true },
      fetchOptions
    }
    expect(getSession.mock.calls).toStrictEqual(
      shouldRead ? [[sessionRequest]] : []
    )
  }
)
