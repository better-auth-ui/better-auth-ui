import type { PhoneNumberAuthClient } from "@better-auth-ui/core/plugins/phone-number"
import {
  isTwoFactorRedirect,
  parseTwoFactorMethods
} from "@better-auth-ui/core/plugins/two-factor"
import { Effect, type Layer, Redacted, Schema } from "effect"
import { Command } from "effect/ui"
import { outcomeCase, withOutcomeCases } from "./outcome-schema"
import { TwoFactorMethods } from "./two-factor"

const cases = {
  Accepted: outcomeCase("Accepted", {}),
  ChallengeRequired: outcomeCase("ChallengeRequired", {
    methods: TwoFactorMethods
  }),
  VerificationRequired: outcomeCase("VerificationRequired", {}),
  Rejected: outcomeCase("Rejected", {
    reason: Schema.Literals(["credentials", "rateLimited", "unavailable"])
  })
}

export const SignInPhoneNumberOutcome = withOutcomeCases(
  Schema.Union([
    cases.Accepted.member,
    cases.ChallengeRequired.member,
    cases.VerificationRequired.member,
    cases.Rejected.member
  ]),
  {
    Accepted: cases.Accepted.constructor,
    ChallengeRequired: cases.ChallengeRequired.constructor,
    VerificationRequired: cases.VerificationRequired.constructor,
    Rejected: cases.Rejected.constructor
  }
)

const privateString = Schema.Redacted(Schema.String)

export class SignInPhoneNumber extends Command.Service<SignInPhoneNumber>()(
  "auth/SignInPhoneNumber",
  {
    args: {
      phoneNumber: privateString,
      password: privateString,
      rememberMe: Schema.Boolean
    },
    success: SignInPhoneNumberOutcome
  }
) {}

export const RequestPhoneNumberPasswordResetOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])

export class RequestPhoneNumberPasswordReset extends Command.Service<RequestPhoneNumberPasswordReset>()(
  "auth/RequestPhoneNumberPasswordReset",
  {
    args: { phoneNumber: privateString },
    success: RequestPhoneNumberPasswordResetOutcome
  }
) {}

export const ResetPhoneNumberPasswordOutcome = Schema.Literals([
  "reset",
  "unconfirmed"
])

export class ResetPhoneNumberPassword extends Command.Service<ResetPhoneNumberPassword>()(
  "auth/ResetPhoneNumberPassword",
  {
    args: {
      phoneNumber: privateString,
      otp: privateString,
      newPassword: privateString
    },
    success: ResetPhoneNumberPasswordOutcome
  }
) {}

function requestOptions(signal: AbortSignal) {
  return {
    signal,
    retry: 0,
    throw: false,
    disableSignal: true,
    cache: "no-store",
    redirect: "error",
    mode: "same-origin",
    credentials: "same-origin",
    onSuccess({ data }: { data: unknown }) {
      if (
        data &&
        typeof data === "object" &&
        "redirect" in data &&
        data.redirect
      )
        throw new Error("Unexpected auth redirect")
    }
  } as const
}

const nonBlank = Schema.String.check(Schema.isPattern(/\S/u))
const identity = Schema.Struct({
  id: nonBlank,
  phoneNumber: nonBlank,
  phoneNumberVerified: Schema.Literal(true)
})
const isSignIn = Schema.is(Schema.Struct({ user: identity, token: nonBlank }))
const isSession = Schema.is(
  Schema.Struct({
    user: identity,
    session: Schema.Struct({ id: nonBlank, token: nonBlank, userId: nonBlank })
  })
)
const isConfirmed = Schema.is(Schema.Struct({ status: Schema.Literal(true) }))

function unavailable() {
  return SignInPhoneNumberOutcome.cases.Rejected.make({ reason: "unavailable" })
}

export function signInPhoneNumberLayer(
  client: Pick<PhoneNumberAuthClient, "signIn" | "getSession">
): Layer.Layer<SignInPhoneNumber> {
  return SignInPhoneNumber.toLayer(({ phoneNumber, password, rememberMe }) =>
    Effect.tryPromise(
      async (signal): Promise<typeof SignInPhoneNumberOutcome.Type> => {
        const number = Redacted.value(phoneNumber)
        const fetchOptions = requestOptions(signal)
        const { data, error } = await client.signIn.phoneNumber({
          phoneNumber: number,
          password: Redacted.value(password),
          rememberMe,
          fetchOptions
        })
        signal.throwIfAborted()
        if (error !== null) {
          if (error.status === 429)
            return SignInPhoneNumberOutcome.cases.Rejected.make({
              reason: "rateLimited"
            })
          if (error.code === "PHONE_NUMBER_NOT_VERIFIED")
            return SignInPhoneNumberOutcome.cases.VerificationRequired.make({})
          if (error.code === "INVALID_PHONE_NUMBER_OR_PASSWORD")
            return SignInPhoneNumberOutcome.cases.Rejected.make({
              reason: "credentials"
            })
          return unavailable()
        }

        if (isTwoFactorRedirect(data))
          return SignInPhoneNumberOutcome.cases.ChallengeRequired.make({
            methods: parseTwoFactorMethods(data.twoFactorMethods)
          })
        if (!isSignIn(data) || data.user.phoneNumber !== number)
          return unavailable()

        const current = await client.getSession({
          query: { disableCookieCache: true, disableRefresh: true },
          fetchOptions
        })
        if (current.error !== null || !isSession(current.data))
          return unavailable()

        const { user, session } = current.data
        const matches =
          user.id === data.user.id &&
          session.userId === user.id &&
          user.phoneNumber === number &&
          session.token === data.token
        return matches
          ? SignInPhoneNumberOutcome.cases.Accepted.make({})
          : unavailable()
      }
    ).pipe(Effect.orElseSucceed(unavailable))
  )
}

export function requestPhoneNumberPasswordResetLayer(
  client: Pick<PhoneNumberAuthClient, "phoneNumber">
): Layer.Layer<RequestPhoneNumberPasswordReset> {
  return RequestPhoneNumberPasswordReset.toLayer(({ phoneNumber }) =>
    Effect.tryPromise(async (signal) => {
      const { data, error } = await client.phoneNumber.requestPasswordReset({
        phoneNumber: Redacted.value(phoneNumber),
        fetchOptions: requestOptions(signal)
      })
      return error === null && isConfirmed(data)
        ? ("acknowledged" as const)
        : ("unconfirmed" as const)
    }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}

export function resetPhoneNumberPasswordLayer(
  client: Pick<PhoneNumberAuthClient, "phoneNumber">
): Layer.Layer<ResetPhoneNumberPassword> {
  return ResetPhoneNumberPassword.toLayer(({ phoneNumber, otp, newPassword }) =>
    Effect.tryPromise(async (signal) => {
      const { data, error } = await client.phoneNumber.resetPassword({
        phoneNumber: Redacted.value(phoneNumber),
        otp: Redacted.value(otp),
        newPassword: Redacted.value(newPassword),
        fetchOptions: requestOptions(signal)
      })
      return error === null && isConfirmed(data)
        ? ("reset" as const)
        : ("unconfirmed" as const)
    }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}
