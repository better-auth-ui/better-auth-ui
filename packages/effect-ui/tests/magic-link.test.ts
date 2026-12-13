import { createAuthClient } from "better-auth/client"
import { magicLinkClient } from "better-auth/client/plugins"
import { Effect, Option, Redacted } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  magicLinkPlugin,
  magicLinkLocalization,
  readMagicLinkOptions,
  RequestMagicLink,
  requestMagicLinkLayer
} from "../src"

const read = (...plugins: ReturnType<typeof magicLinkPlugin>[]) =>
  Effect.runSync(
    AuthSettings.pipe(
      Effect.map(readMagicLinkOptions),
      Effect.provide(
        AuthSettings.layer({ authClient: createAuthClient(), plugins })
      )
    )
  )

it("reads only registered paths and resolves custom copy", () => {
  expect(read()).toStrictEqual(Option.none())
  expect(Option.getOrThrow(read(magicLinkPlugin()))).toStrictEqual({
    viewPaths: {
      auth: { magicLink: "magic-link", magicLinkSent: "magic-link-sent" }
    },
    localization: magicLinkLocalization
  })
  expect(
    Option.getOrThrow(
      read(
        magicLinkPlugin({
          path: "link",
          sentPath: "requested",
          localization: { sendMagicLink: "Request" }
        })
      )
    )
  ).toStrictEqual({
    viewPaths: { auth: { magicLink: "link", magicLinkSent: "requested" } },
    localization: { ...magicLinkLocalization, sendMagicLink: "Request" }
  })
})

it.each([
  [{ status: true }, 200, "Acknowledged"],
  [{ status: false }, 200, "Unavailable"],
  [{}, 200, "Unavailable"],
  [{ status: true }, 403, "Unavailable"]
] as const)(
  "reports only the provider acknowledgement: %j %i",
  async (body, status, expected) => {
    const origin = "https://app.example"
    const calls: unknown[] = []
    const client = createAuthClient({
      baseURL: origin,
      plugins: [magicLinkClient()],
      fetchOptions: {
        customFetchImpl(input, init) {
          calls.push([
            input instanceof Request ? input.url : new URL(input).href,
            init?.method,
            typeof init?.body === "string" ? JSON.parse(init.body) : null
          ])
          return Promise.resolve(Response.json(body, { status }))
        }
      }
    })
    const command = RequestMagicLink.make({
      email: Redacted.make("member@example.test"),
      callbackURL: Redacted.make(`${origin}/account?tab=settings`),
      newUserCallbackURL: Redacted.make("https://other.example/"),
      errorCallbackURL: Redacted.make("/%2fother.example")
    })
    expect(JSON.stringify(command)).not.toMatch(
      /member@example|tab=settings|other\.example/u
    )
    expect(
      await Effect.runPromise(
        command.effect.pipe(
          Effect.provide(requestMagicLinkLayer(client, origin))
        )
      )
    ).toBe(expected)
    expect(calls).toStrictEqual([
      [
        `${origin}/api/auth/sign-in/magic-link`,
        "POST",
        {
          email: "member@example.test",
          callbackURL: "/account?tab=settings",
          newUserCallbackURL: "/",
          errorCallbackURL: "/"
        }
      ]
    ])
  }
)
