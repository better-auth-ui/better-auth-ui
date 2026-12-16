import { type CaptchaTake, withCaptcha } from "./captcha"
import type { EmailOtpAuthClient } from "@better-auth-ui/core/plugins/email-otp"
import { Effect, type Layer, Redacted, Schema } from "effect"
import { Command } from "effect/ui"
import { SessionStatus, sessionStatusLayer } from "./session"

const privateString = Schema.Redacted(Schema.String)
const credentials = { email: privateString, code: privateString }
export const EntryEmailOtpPurpose = Schema.Literals([
  "sign-in",
  "email-verification"
])
export const RequestEntryEmailOtpOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])
export const SignInEmailOtpOutcome = Schema.Literals([
  "signedIn",
  "unconfirmed"
])
export const VerifySignUpEmailOtpOutcome = Schema.Literals([
  "verified",
  "unconfirmed"
])

export class RequestEntryEmailOtp extends Command.Service<RequestEntryEmailOtp>()(
  "auth/RequestEntryEmailOtp",
  {
    args: { email: privateString, purpose: EntryEmailOtpPurpose },
    success: RequestEntryEmailOtpOutcome
  }
) {}

export class SignInEmailOtp extends Command.Service<SignInEmailOtp>()(
  "auth/SignInEmailOtp",
  {
    args: credentials,
    success: SignInEmailOtpOutcome
  }
) {}

export class VerifySignUpEmailOtp extends Command.Service<VerifySignUpEmailOtp>()(
  "auth/VerifySignUpEmailOtp",
  {
    args: credentials,
    success: VerifySignUpEmailOtpOutcome
  }
) {}

function requestOptions(signal: AbortSignal) {
  return {
    signal,
    throw: false,
    retry: 0,
    disableSignal: true,
    cache: "no-store",
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    onSuccess({ data }: { data: unknown }) {
      if (
        data &&
        typeof data === "object" &&
        (("redirect" in data && data.redirect) ||
          ("twoFactorRedirect" in data && data.twoFactorRedirect))
      )
        throw new Error("Unexpected auth redirect")
    }
  } as const
}

const nonBlank = Schema.String.check(Schema.isPattern(/\S/u))
const identity = Schema.Struct({
  id: nonBlank,
  email: nonBlank,
  emailVerified: Schema.Literal(true)
})
const isAcknowledgement = Schema.is(
  Schema.Struct({ success: Schema.Literal(true) })
)
const isLogin = Schema.is(Schema.Struct({ user: identity, token: nonBlank }))
const isSession = Schema.is(
  Schema.Struct({
    user: identity,
    session: Schema.Struct({ id: nonBlank, userId: nonBlank, token: nonBlank })
  })
)
const isVerification = Schema.is(
  Schema.Struct({ status: Schema.Literal(true), user: identity })
)
const unconfirmed = () => "unconfirmed" as const

function isAnonymous(client: Pick<EmailOtpAuthClient, "getSession">) {
  const layer = sessionStatusLayer({
    getSession: ({ query, fetchOptions }) =>
      client.getSession({
        query,
        fetchOptions: {
          ...fetchOptions,
          ...requestOptions(fetchOptions.signal)
        }
      })
  })
  return SessionStatus.make().effect.pipe(
    Effect.provide(layer),
    Effect.map((status) => status === "anonymous")
  )
}

/** Acknowledgement is intentionally independent of account existence or delivery. */
export function requestEntryEmailOtpLayer(
  client: Pick<EmailOtpAuthClient, "emailOtp" | "getSession">,
  take?: CaptchaTake
): Layer.Layer<RequestEntryEmailOtp> {
  return RequestEntryEmailOtp.toLayer(({ email, purpose }) =>
    Effect.gen(function* () {
      const address = Redacted.value(email).trim().toLowerCase()
      if (!address || !Schema.is(EntryEmailOtpPurpose)(purpose))
        return unconfirmed()
      if (purpose === "email-verification" && !(yield* isAnonymous(client)))
        return unconfirmed()

      const { data, error } = yield* Effect.tryPromise((signal) =>
        withCaptcha(
          take,
          {
            email: address,
            type: purpose,
            fetchOptions: requestOptions(signal)
          },
          (input) => client.emailOtp.sendVerificationOtp(input)
        )
      )
      return error === null && isAcknowledgement(data)
        ? ("acknowledged" as const)
        : unconfirmed()
    }).pipe(Effect.orElseSucceed(unconfirmed))
  )
}

/** Only confirms a passwordless session, not a second authentication factor. */
export function signInEmailOtpLayer(
  client: Pick<EmailOtpAuthClient, "signIn" | "getSession">,
  take?: CaptchaTake
): Layer.Layer<SignInEmailOtp> {
  return SignInEmailOtp.toLayer(({ email, code }) =>
    Effect.tryPromise(async (signal) => {
      const address = Redacted.value(email).trim().toLowerCase()
      const otp = Redacted.value(code)
      if (!address || !otp.trim()) return unconfirmed()

      const fetchOptions = requestOptions(signal)
      const { data, error } = await withCaptcha(
        take,
        {
          email: address,
          otp,
          fetchOptions
        },
        (input) => client.signIn.emailOtp(input)
      )
      signal.throwIfAborted()
      if (
        error !== null ||
        !isLogin(data) ||
        data.user.email.toLowerCase() !== address
      )
        return unconfirmed()

      const current = await client.getSession({
        query: { disableCookieCache: true, disableRefresh: true },
        fetchOptions
      })
      if (current.error !== null || !isSession(current.data))
        return unconfirmed()

      const { session, user } = current.data
      const matches =
        session.token === data.token &&
        session.userId === user.id &&
        user.id === data.user.id &&
        user.email.toLowerCase() === address
      return matches ? ("signedIn" as const) : unconfirmed()
    }).pipe(Effect.orElseSucceed(unconfirmed))
  )
}

/** Opt-in registration verification, separate from signed-in account verification. */
export function verifySignUpEmailOtpLayer(
  client: Pick<EmailOtpAuthClient, "emailOtp" | "getSession">,
  take?: CaptchaTake
): Layer.Layer<VerifySignUpEmailOtp> {
  return VerifySignUpEmailOtp.toLayer(({ email, code }) =>
    Effect.gen(function* () {
      const address = Redacted.value(email).trim().toLowerCase()
      const otp = Redacted.value(code)
      if (!address || !otp.trim() || !(yield* isAnonymous(client)))
        return unconfirmed()

      const { data, error } = yield* Effect.tryPromise((signal) =>
        withCaptcha(
          take,
          {
            email: address,
            otp,
            fetchOptions: requestOptions(signal)
          },
          (input) => client.emailOtp.verifyEmail(input)
        )
      )
      const verified =
        error === null &&
        isVerification(data) &&
        data.user.email.toLowerCase() === address
      return verified ? ("verified" as const) : unconfirmed()
    }).pipe(Effect.orElseSucceed(unconfirmed))
  )
}
