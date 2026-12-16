import {
  AuthSettings,
  emailOtpPlugin,
  oneTapPlugin,
  SignInEmail,
  SignInUsername,
  SignUpWithEmail,
  SignUpWithEmailDetailed,
  SignUpEmailDetailed,
  usernamePlugin,
  twoFactorPlugin,
  type OneTapClient
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { toaster } from "./components/ui/toaster"
import { OfferSignUpEvent } from "./components/auth/sign-up/definition"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { expect, it, vi } from "vitest"
import { OneTapChallengeContinuation } from "./components/auth/one-tap"
import { signupEmailOtpOffer } from "./components/auth/email-otp/signup-otp-offer"
import { RoutedSignUp, routedOfferForm } from "./routed-sign-up"
import { signInFromSettings } from "./components/auth/sign-in"
import { signUpWithEmailFromSettings } from "./components/auth/sign-up"

function fixture(
  plugins: NonNullable<Parameters<typeof AuthSettings.layer>[0]["plugins"]>,
  signUp?: { email: (options: never) => unknown }
) {
  const oneTap = vi.fn<OneTapClient["oneTap"]>().mockResolvedValue(undefined)
  const getSession = vi.fn<() => Promise<unknown>>().mockResolvedValue({
    data: { user: { id: "local" }, session: { userId: "local" } },
    error: null
  })
  const client = new Proxy(createAuthClient(), {
    get(target, key): unknown {
      if (key === "signUp" && signUp) return signUp
      if (key === "oneTap") return oneTap
      if (key === "getSession") return getSession
      return Reflect.get(target, key)
    }
  })
  const layer = Layer.mergeAll(
    AuthSettings.layer({
      authClient: client,
      plugins
    }),
    TestHost.layer(),
    SignInEmail.toLayer(() => Effect.die("Unexpected credentials")),
    SignInUsername.toLayer(() => Effect.die("Unexpected credentials")),
    SignUpWithEmail.toLayer(() => Effect.die("Unexpected registration"))
  )
  return { oneTap, getSession, layer }
}

it.each([false, true])(
  "prompts once on mounted sign-in (username: %s)",
  (username) => {
    const { layer, oneTap, getSession } = fixture([
      oneTapPlugin(),
      ...(username ? [usernamePlugin(), twoFactorPlugin()] : [])
    ])
    return Effect.gen(function* () {
      const view = yield* signInFromSettings
      const play = yield* HtmlPlay.make(view, {})
      yield* play.type(
        HtmlLocator.label(username ? "Username" : "Email", { exact: true }),
        "example"
      )
      expect(oneTap).toHaveBeenCalledTimes(1)
      const request = Option.getOrThrow(
        Option.fromUndefinedOr(oneTap.mock.calls[0])
      )[0]
      expect(request.context).toBe("signin")
      yield* Effect.promise(() =>
        request.fetchOptions.onSuccess({
          data: username
            ? { twoFactorRedirect: true, twoFactorMethods: ["totp"] }
            : {}
        })
      )
      yield* Effect.yieldNow
      expect(getSession).toHaveBeenCalledTimes(username ? 0 : 1)
      expect(play.root.emitted).toStrictEqual(
        username
          ? [{ _tag: "ChallengeRequired", methods: ["totp"] }]
          : [{ _tag: "SignedIn" }]
      )
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  }
)

it.each([false, true])(
  "prompts on sign-up only when selected (%s)",
  async (enabled) => {
    const { layer, oneTap, getSession } = fixture([
      oneTapPlugin(enabled ? { views: ["signUp"] } : {})
    ])
    await Effect.gen(function* () {
      const registration = yield* signUpWithEmailFromSettings
      if (registration.mode !== "legacy") throw new Error("unexpected command")
      const play = yield* HtmlPlay.make(registration.component, {})
      yield* play.type(
        HtmlLocator.label("Password", { exact: true }),
        "example"
      )
      expect(oneTap).toHaveBeenCalledTimes(enabled ? 1 : 0)
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
    expect(
      oneTap.mock.calls.map(([request]) => ({
        context: request.context,
        aborted: request.fetchOptions.signal.aborted
      }))
    ).toStrictEqual(enabled ? [{ context: "signup", aborted: true }] : [])
    for (const [request] of oneTap.mock.calls) {
      await request.fetchOptions.onSuccess({ data: {} })
    }
    expect(getSession).not.toHaveBeenCalled()
  }
)

it("keeps normal sign-in mounted without a registered plugin", () => {
  const { layer, oneTap, getSession } = fixture([])
  return Effect.gen(function* () {
    const view = yield* signInFromSettings
    const play = yield* HtmlPlay.make(view, {})
    yield* play.type(HtmlLocator.label("Email", { exact: true }), "example")
    expect(oneTap).not.toHaveBeenCalled()
    expect(getSession).not.toHaveBeenCalled()
    expect(play.root.emitted).toStrictEqual([])
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})

it.each(["signIn", "signUp"] as const)(
  "reports a rejected %s prompt without accepting a session",
  (view) => {
    const { layer, oneTap, getSession } = fixture([
      oneTapPlugin({ views: [view] })
    ])
    const message = "Verify your email before signing in."
    oneTap.mockRejectedValue({ error: { code: "EMAIL_NOT_VERIFIED", message } })
    return Effect.gen(function* () {
      const registration = yield* signUpWithEmailFromSettings
      if (registration.mode !== "legacy") throw new Error("unexpected command")
      const play =
        view === "signIn"
          ? yield* HtmlPlay.make(yield* signInFromSettings, {})
          : yield* HtmlPlay.make(registration.component, {})
      yield* Effect.yieldNow
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(message)
      yield* play
        .expect(
          HtmlLocator.role("button", {
            name: view === "signIn" ? "Sign In" : "Sign Up"
          })
        )
        .toBeDisabled(false)
      expect(play.root.emitted).toStrictEqual([])
      expect(getSession).not.toHaveBeenCalled()
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  }
)

it("reports a callback HTTP error after the prompt promise settled", () => {
  const { layer, oneTap, getSession } = fixture([oneTapPlugin()])
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(yield* signInFromSettings, {})
    const [request] = Option.getOrThrow(
      Option.fromUndefinedOr(oneTap.mock.calls[0])
    )
    const message = "Verify first."
    request.fetchOptions.onError?.({
      error: { code: "EMAIL_NOT_VERIFIED", message }
    })
    yield* Effect.yieldNow
    yield* play.expect(HtmlLocator.role("alert")).toHaveText(message)
    expect(play.root.emitted).toStrictEqual([])
    expect(getSession).not.toHaveBeenCalled()
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})

it("does not treat a dismissed prompt as a rejection", () => {
  const { layer, oneTap, getSession } = fixture([oneTapPlugin()])
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(yield* signInFromSettings, {})
    yield* Effect.yieldNow
    expect(oneTap).toHaveBeenCalledTimes(1)
    yield* play.expect(HtmlLocator.role("alert")).toHaveCount(0)
    expect(getSession).not.toHaveBeenCalled()
    expect(play.root.emitted).toStrictEqual([])
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})

it("does not present a late rejection after the sign-in mount closes", async () => {
  const { layer, oneTap, getSession } = fixture([oneTapPlugin()])
  const pending = Promise.withResolvers<undefined>()
  oneTap.mockReturnValue(pending.promise)
  const inspected = vi
    .fn<() => unknown>()
    .mockReturnValue({ code: "EMAIL_NOT_VERIFIED" })
  await Effect.gen(function* () {
    const play = yield* HtmlPlay.make(yield* signInFromSettings, {})
    yield* play.expect(HtmlLocator.role("alert")).toHaveCount(0)
    expect(oneTap).toHaveBeenCalledTimes(1)
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  pending.reject({
    get error() {
      return inspected()
    }
  })
  await pending.promise.catch(() => undefined)
  expect(inspected).not.toHaveBeenCalled()
  expect(getSession).not.toHaveBeenCalled()
})

it("does not accept an unconfirmed session", () => {
  const { layer, oneTap, getSession } = fixture([oneTapPlugin()])
  getSession.mockResolvedValue({ data: null, error: null })
  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(yield* signInFromSettings, {})
    const [request] = Option.getOrThrow(
      Option.fromUndefinedOr(oneTap.mock.calls[0])
    )
    yield* Effect.promise(() => request.fetchOptions.onSuccess({ data: {} }))
    yield* Effect.yieldNow
    expect(getSession).toHaveBeenCalledTimes(1)
    expect(play.root.emitted).toStrictEqual([])
    yield* play
      .expect(HtmlLocator.role("button", { name: "Sign In" }))
      .toBeDisabled(false)
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
})

it.each([false, true])(
  "continues routed sign-up through existing actions (challenge: %s)",
  (challenge) => {
    const { oneTap, layer, getSession } = fixture([
      oneTapPlugin({ views: ["signUp"] }),
      twoFactorPlugin()
    ])
    const continueTwoFactor = vi.fn<(methods: string[]) => void>()
    const mounted = Layer.mergeAll(
      layer,
      Layer.succeed(OneTapChallengeContinuation, continueTwoFactor),
      SignUpEmailDetailed.toLayer(() => Effect.die("Unexpected registration")),
      SignUpWithEmailDetailed.toLayer(() =>
        Effect.die("Unexpected registration")
      )
    )
    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RoutedSignUp, {
        signInHref: "/auth/sign-in"
      })
      const [request] = Option.getOrThrow(
        Option.fromUndefinedOr(oneTap.mock.calls[0])
      )
      yield* Effect.promise(() =>
        request.fetchOptions.onSuccess({
          data: challenge
            ? { twoFactorRedirect: true, twoFactorMethods: ["otp"] }
            : {}
        })
      )
      yield* Effect.yieldNow
      expect(continueTwoFactor.mock.calls).toStrictEqual(
        challenge ? [[["otp"]]] : []
      )
      expect(getSession).toHaveBeenCalledTimes(challenge ? 0 : 1)
      expect(play.root.emitted).toStrictEqual(
        challenge ? [] : [{ _tag: "SignedIn" }]
      )
    }).pipe(Effect.provide(mounted), Effect.scoped, Effect.runPromise)
  }
)

it.each(["document", "routed"] as const)(
  "confirms One Tap on the %s email verification offer",
  (mount) => {
    const { layer, oneTap, getSession } = fixture([
      oneTapPlugin({ views: ["signUp"] }),
      emailOtpPlugin({ emailVerification: true }),
      ...(mount === "routed" ? [usernamePlugin()] : [])
    ])
    return Effect.gen(function* () {
      const offer = signupEmailOtpOffer(yield* AuthSettings, {
        requireEmailVerification: true
      })
      if (!offer) throw new Error("missing verification offer")
      const Form = routedOfferForm(offer.routed)
      const Routed = Html.component({
        name: "OfferRoute",
        props: Schema.Struct({}),
        model: Schema.Null,
        message: OfferSignUpEvent,
        events: OfferSignUpEvent
      }).make({
        init: () => null,
        update: ($, event) => $.emit(event),
        view: (h) =>
          toaster(h, () =>
            Form(h, {
              props: { signInHref: "/auth/sign-in" },
              onEmit: (event) => event
            })
          )
      })
      const play =
        mount === "document"
          ? yield* HtmlPlay.make(offer.document, {})
          : yield* HtmlPlay.make(Routed, {})
      yield* play.type(
        HtmlLocator.label("Password", { exact: true }),
        "local-only"
      )
      expect(oneTap).toHaveBeenCalledTimes(1)
      expect(play.root.emitted).toStrictEqual([])
      const [request] = Option.getOrThrow(
        Option.fromUndefinedOr(oneTap.mock.calls[0])
      )
      yield* Effect.promise(() => request.fetchOptions.onSuccess({ data: {} }))
      yield* Effect.yieldNow
      expect(getSession).toHaveBeenCalledTimes(1)
      expect(play.root.emitted).toStrictEqual([{ _tag: "SignedIn" }])
      expect(oneTap).toHaveBeenCalledTimes(1)
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  }
)

it.each([false, true])(
  "keeps submitted email for a manual OTP handoff (One Tap: %s)",
  (enabled) => {
    const fields = {
      name: "Example",
      email: "local@example.test",
      password: "example-password"
    }
    const data = {
      token: null,
      user: { id: "local", email: fields.email, emailVerified: false }
    }
    const email = vi.fn<
      (options: {
        fetchOptions: {
          onSuccess: (context: { data: unknown; response: Response }) => void
        }
      }) => Promise<unknown>
    >((options) => {
      options.fetchOptions.onSuccess({ data, response: Response.json(data) })
      return Promise.resolve({ data, error: null })
    })
    const { layer, oneTap, getSession } = fixture(
      [
        emailOtpPlugin({ emailVerification: true }),
        ...(enabled ? [oneTapPlugin({ views: ["signUp"] })] : [])
      ],
      { email }
    )
    return Effect.gen(function* () {
      const offer = signupEmailOtpOffer(yield* AuthSettings, {
        requireEmailVerification: true
      })
      if (!offer) throw new Error("missing verification offer")
      const play = yield* HtmlPlay.make(offer.document, {})
      yield* play.fire(
        HtmlLocator.role("form", { name: "Sign Up" }),
        "submit",
        { fields, entries: Object.entries(fields) }
      )
      expect(email).toHaveBeenCalledTimes(1)
      expect(email.mock.calls[0]?.[0]).toMatchObject(fields)
      expect(
        play.root.emitted.map((event) =>
          OfferSignUpEvent.is("ManualVerificationOffered")(event)
            ? Redacted.value(event.email)
            : undefined
        )
      ).toStrictEqual([fields.email])
      expect(getSession).not.toHaveBeenCalled()
      expect(oneTap).toHaveBeenCalledTimes(enabled ? 1 : 0)
    }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromise)
  }
)
