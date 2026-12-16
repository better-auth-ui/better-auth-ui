import type { PhoneNumberAuthClient } from "@better-auth-ui/core/plugins/phone-number"
import { Effect, type Layer, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

export const SendPhoneNumberOtpOutcome = Schema.Literals([
  "acknowledged",
  "rejected",
  "unavailable"
])
export type SendPhoneNumberOtpResult = typeof SendPhoneNumberOtpOutcome.Type

export const VerifyPhoneNumberOtpOutcome = Schema.Literals([
  "verified",
  "signed-in",
  "rejected",
  "unavailable"
])
export type VerifyPhoneNumberOtpResult = typeof VerifyPhoneNumberOtpOutcome.Type

export class SendPhoneNumberOtp extends Command.Service<SendPhoneNumberOtp>()(
  "auth/SendPhoneNumberOtp",
  {
    args: { phoneNumber: Schema.Redacted(Schema.String) },
    success: SendPhoneNumberOtpOutcome
  }
) {}

export class VerifyPhoneNumberOtp extends Command.Service<VerifyPhoneNumberOtp>()(
  "auth/VerifyPhoneNumberOtp",
  {
    args: {
      phoneNumber: Schema.Redacted(Schema.String),
      code: Schema.Redacted(Schema.String),
      intent: Schema.Literals(["verify", "sign-in"])
    },
    success: VerifyPhoneNumberOtpOutcome
  }
) {}

function requestOptions(signal: AbortSignal) {
  return {
    signal,
    retry: 0,
    throw: false,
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
      ) {
        throw new Error("Unexpected auth redirect")
      }
    }
  } as const
}

const rejections = new Set([
  "INVALID_PHONE_NUMBER",
  "INVALID_OTP",
  "OTP_NOT_FOUND",
  "OTP_EXPIRED",
  "PHONE_NUMBER_NOT_EXIST",
  "TOO_MANY_ATTEMPTS"
])

function providerFailure(error: unknown) {
  const rejected =
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    rejections.has(error.code)
  return rejected ? "rejected" : "unavailable"
}

const isSendAcknowledgement = Schema.is(
  Schema.Struct({ message: Schema.Literal("code sent") })
)

const nonBlankString = Schema.String.check(Schema.isPattern(/\S/u))

const verifiedIdentity = Schema.Struct({
  id: nonBlankString,
  phoneNumber: Schema.String,
  phoneNumberVerified: Schema.Literal(true)
})

const isVerification = Schema.is(
  Schema.Struct({
    status: Schema.Literal(true),
    user: verifiedIdentity,
    token: Schema.NullOr(nonBlankString)
  })
)

const isPhoneSession = Schema.is(
  Schema.Struct({
    user: verifiedIdentity,
    session: Schema.Struct({
      id: nonBlankString,
      token: nonBlankString,
      userId: nonBlankString
    })
  })
)

export function sendPhoneNumberOtpLayer(
  client: Pick<PhoneNumberAuthClient, "phoneNumber">
): Layer.Layer<SendPhoneNumberOtp> {
  return SendPhoneNumberOtp.toLayer(({ phoneNumber }) =>
    Effect.tryPromise(async (signal): Promise<SendPhoneNumberOtpResult> => {
      const { data, error } = await client.phoneNumber.sendOtp({
        phoneNumber: Redacted.value(phoneNumber),
        fetchOptions: requestOptions(signal)
      })
      if (error !== null) {
        return providerFailure(error)
      }

      return isSendAcknowledgement(data) ? "acknowledged" : "unavailable"
    }).pipe(Effect.orElseSucceed(() => "unavailable" as const))
  )
}

// Better Auth can provision an account on verification if configured server-side.
// Its response does not distinguish an existing account from a newly created one.
export function verifyPhoneNumberOtpLayer(
  client: Pick<PhoneNumberAuthClient, "phoneNumber" | "getSession">
): Layer.Layer<VerifyPhoneNumberOtp> {
  return VerifyPhoneNumberOtp.toLayer(({ phoneNumber, code, intent }) =>
    Effect.tryPromise(async (signal): Promise<VerifyPhoneNumberOtpResult> => {
      const number = Redacted.value(phoneNumber)
      const fetchOptions = requestOptions(signal)
      const { data, error } = await client.phoneNumber.verify({
        phoneNumber: number,
        code: Redacted.value(code),
        disableSession: intent === "verify",
        fetchOptions
      })
      signal.throwIfAborted()
      if (error !== null) {
        return providerFailure(error)
      }
      if (!isVerification(data) || data.user.phoneNumber !== number) {
        return "unavailable"
      }
      if (intent === "verify") {
        return data.token === null ? "verified" : "unavailable"
      }
      if (data.token === null) {
        return "unavailable"
      }

      const current = await client.getSession({
        query: { disableCookieCache: true, disableRefresh: true },
        fetchOptions
      })
      if (current.error !== null || !isPhoneSession(current.data)) {
        return "unavailable"
      }

      const { session, user } = current.data
      const confirmed =
        session.token === data.token &&
        session.userId === data.user.id &&
        user.id === data.user.id &&
        user.phoneNumber === number
      return confirmed ? "signed-in" : "unavailable"
    }).pipe(Effect.orElseSucceed(() => "unavailable" as const))
  )
}
