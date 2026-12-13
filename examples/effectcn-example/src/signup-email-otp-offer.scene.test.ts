import {
  AuthSettings,
  SignUpEmail,
  SignUpWithEmail,
  SignInAnonymous,
  usernamePlugin
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Effect, Layer, Redacted } from "effect"
import { MessageLog } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { emailOtpPlugin } from "./components/auth/email-otp-plugin"
import { guestRegistration } from "./components/auth/sign-up"
import { signupEmailOtpOffer } from "./components/auth/email-otp/signup-otp-offer"

const fields = {
  name: "Fixture",
  username: "fixture",
  email: "fixture@example.test",
  password: "fixture-only"
}
const form = HtmlLocator.role("form", { name: "Sign Up" })
const user = { id: "fixture", email: fields.email, emailVerified: false }
function fixture({
  username = true,
  extra = false,
  registered = true,
  verification = true,
  issued = false
} = {}) {
  const requests: { path: string; body: unknown }[] = []
  const authClient = createAuthClient({
    baseURL: "https://fixture.example.test",
    plugins: [usernameClient()],
    fetchOptions: {
      customFetchImpl(input, init) {
        const url = new URL(input instanceof Request ? input.url : input)
        requests.push({
          path: url.pathname,
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null
        })
        return Promise.resolve(
          Response.json(
            url.pathname.endsWith("get-session")
              ? { user, session: { userId: user.id } }
              : { user, token: issued ? "fixture-token" : null }
          )
        )
      }
    }
  })
  const settings = AuthSettings.layer({
    authClient,
    emailAndPassword: { strengthMeter: false },
    plugins: [
      ...(username ? [usernamePlugin()] : []),
      ...(registered
        ? [emailOtpPlugin({ emailVerification: verification })]
        : [])
    ],
    ...(extra && {
      additionalFields: [
        {
          name: "department",
          label: "Department",
          type: "string",
          required: true,
          signUp: true
        }
      ]
    })
  })
  return { requests, settings }
}

it.each([
  [false, false],
  [true, true],
  [false, true]
])("offers verification with username=%s and fields=%s", (username, extra) => {
  const { requests, settings } = fixture({ username, extra })
  return Effect.gen(function* () {
    const binding = signupEmailOtpOffer(yield* AuthSettings, {
      requireEmailVerification: true
    })
    if (!binding) throw new Error("missing offer form")
    const play = yield* HtmlPlay.make(binding.document, {})
    const values = { ...fields, ...(extra && { department: "Library" }) }
    yield* play.fire(form, "submit", {
      fields: values,
      entries: Object.entries(values)
    })
    expect(play.root.emitted.map(({ _tag: tag }) => tag)).toStrictEqual([
      "ManualVerificationOffered"
    ])
    const { username: name, ...emailFields } = fields
    expect(requests).toStrictEqual([
      {
        path: "/api/auth/sign-up/email",
        body: {
          ...emailFields,
          ...(username && { username: name }),
          ...(extra && { department: "Library" })
        }
      }
    ])
  }).pipe(
    Effect.provide(Layer.merge(settings, TestHost.layer())),
    Effect.scoped,
    Effect.runPromise
  )
})

it.each(["document", "routed"] as const)(
  "%s signup offers only a redacted manual handoff",
  (mode) => {
    const { requests, settings } = fixture()
    const log = MessageLog.makeMemory()
    return Effect.gen(function* () {
      const binding = signupEmailOtpOffer(yield* AuthSettings, {
        requireEmailVerification: true
      })
      if (!binding) throw new Error("missing offer form")
      const play =
        mode === "document"
          ? yield* HtmlPlay.make(binding.document, {})
          : yield* HtmlPlay.make(binding.routed, {})
      yield* play.fire(form, "submit", {
        fields,
        entries: Object.entries(fields)
      })
      const offered = play.root.emitted.find(
        ({ _tag: tag }) => tag === "ManualVerificationOffered"
      )
      expect(
        offered && "email" in offered && Redacted.value(offered.email)
      ).toBe(fields.email)
      expect(play.root.emitted.map(({ _tag: tag }) => tag)).toStrictEqual(
        mode === "document"
          ? ["ManualVerificationOffered"]
          : ["AttemptStarted", "ManualVerificationOffered"]
      )
      expect(requests.map((r) => r.path)).toStrictEqual([
        "/api/auth/sign-up/email"
      ])
      const encoder = MessageLog.makeEncoder()
      expect(
        JSON.stringify(log.entries().map((e) => encoder.encode(e)))
      ).not.toContain(fields.email)
    }).pipe(
      Effect.provideService(MessageLog.MessageLog, log),
      Effect.provide(Layer.merge(settings, TestHost.layer())),
      Effect.scoped,
      Effect.runPromise
    )
  }
)

it.each([
  "no policy",
  "disabled policy",
  "disabled verification",
  "email only",
  "email only with extra fields",
  "extra fields"
] as const)("retains original registration for %s", (reason) => {
  const username = !reason.startsWith("email only")
  const extra = reason.endsWith("extra fields")
  const { requests, settings } = fixture({
    username,
    extra,
    registered: username && !extra,
    verification: reason !== "disabled verification"
  })
  return Effect.gen(function* () {
    expect(
      signupEmailOtpOffer(
        yield* AuthSettings,
        reason === "no policy"
          ? undefined
          : { requireEmailVerification: reason !== "disabled policy" }
      )
    ).toBeUndefined()
    const play = username
      ? yield* Effect.gen(function* () {
          const registration = yield* guestRegistration.signUpFromSettings
          if (registration.mode !== "legacy")
            throw new Error("unexpected detailed service")
          return yield* HtmlPlay.make(registration.component, {})
        })
      : yield* Effect.gen(function* () {
          const registration =
            yield* guestRegistration.signUpWithEmailFromSettings
          if (registration.mode !== "legacy")
            throw new Error("unexpected detailed service")
          return yield* HtmlPlay.make(registration.component, {})
        })
    const values = { ...fields, ...(extra && { department: "Library" }) }
    yield* play.fire(form, "submit", {
      fields: values,
      entries: Object.entries(values)
    })
    expect(play.root.emitted).toStrictEqual([])
    const { username: name, ...emailFields } = fields
    expect(requests).toStrictEqual([
      {
        path: "/api/auth/sign-up/email",
        body: {
          ...emailFields,
          ...(username && { username: name }),
          ...(extra && { department: "Library" })
        }
      }
    ])
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        TestHost.layer(),
        SignUpEmail.layerWithAdditionalFields,
        SignUpWithEmail.layerWithAdditionalFields
      ).pipe(Layer.provideMerge(settings))
    ),
    Effect.scoped,
    Effect.runPromise
  )
})

it.each(["accepted", "guest"] as const)("preserves %s navigation", (kind) => {
  const { requests, settings } = fixture({ issued: true })
  return Effect.gen(function* () {
    const binding = signupEmailOtpOffer(yield* AuthSettings, {
      requireEmailVerification: true
    })
    if (!binding) throw new Error("missing offer form")
    const play = yield* HtmlPlay.make(binding.document, { guestLabel: "Guest" })
    if (kind === "guest")
      yield* play.click(HtmlLocator.role("button", { name: "Guest" }))
    else
      yield* play.fire(form, "submit", {
        fields,
        entries: Object.entries(fields)
      })
    expect(play.root.emitted).toStrictEqual([
      { _tag: kind === "guest" ? "GuestSignedIn" : "Accepted" }
    ])
    expect(requests.map((r) => r.path)).toStrictEqual(
      kind === "guest"
        ? []
        : ["/api/auth/sign-up/email", "/api/auth/get-session"]
    )
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        settings,
        TestHost.layer(),
        SignInAnonymous.toLayer(() => Effect.succeed("Confirmed"))
      )
    ),
    Effect.scoped,
    Effect.runPromise
  )
})
