import {
  ReadAccountSettings,
  RequestAccountEmailChange,
  ConfirmAccountEmailChange,
  RequestAddressOtpOutcome,
  ConfirmNewAddressOtpOutcome
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

const privateText = Schema.Redacted(Schema.String)
export class ReadChangeAddressOwner extends Command.Service<ReadChangeAddressOwner>()(
  "kit/ReadChangeAddressOwner",
  {
    args: { verifiedOnly: Schema.Boolean },
    success: Schema.Option(privateText)
  }
) {}
export class RequestSingleAddressOtp extends Command.Service<RequestSingleAddressOtp>()(
  "kit/RequestSingleAddressOtp",
  { args: { newEmail: privateText }, success: RequestAddressOtpOutcome }
) {}
export class ConfirmSingleAddressOtp extends Command.Service<ConfirmSingleAddressOtp>()(
  "kit/ConfirmSingleAddressOtp",
  {
    args: { newEmail: privateText, newCode: privateText },
    success: ConfirmNewAddressOtpOutcome
  }
) {}

// Invoke the existing account commands as services; the UI history only sees redacted arguments.
export const changeEmailOtpAccountLayer = Layer.mergeAll(
  ReadChangeAddressOwner.toLayer(
    Effect.gen(function* () {
      const read = yield* ReadAccountSettings
      return ({ verifiedOnly }) =>
        read({}).pipe(
          Effect.map((result) =>
            "profile" in result &&
            (!verifiedOnly || result.profile.emailVerified)
              ? Option.some(Redacted.make(result.profile.email))
              : Option.none()
          )
        )
    })
  ),
  RequestSingleAddressOtp.toLayer(
    Effect.gen(function* () {
      const request = yield* RequestAccountEmailChange
      return ({ newEmail }) =>
        request({ newEmail: Redacted.value(newEmail) }).pipe(
          Effect.map((result) =>
            result === "confirmed"
              ? ("acknowledged" as const)
              : ("unconfirmed" as const)
          )
        )
    })
  ),
  ConfirmSingleAddressOtp.toLayer(
    Effect.gen(function* () {
      const confirm = yield* ConfirmAccountEmailChange
      const read = yield* ReadAccountSettings
      return ({ newEmail, newCode }) =>
        Effect.gen(function* () {
          const before = yield* read({})
          if (!("profile" in before)) return "unconfirmed" as const
          const address = Redacted.value(newEmail)
          const active = Array.findFirst(before.sessions, (row) => row.active)
          if (
            Option.isNone(active) ||
            before.profile.email.toLowerCase() === address
          )
            return "unconfirmed" as const

          const result = yield* confirm({ newEmail: address, code: newCode })
          if (result !== "confirmed") return "unconfirmed" as const
          const after = yield* read({})
          const changed =
            "profile" in after &&
            after.profile.email.toLowerCase() === address &&
            after.profile.emailVerified &&
            Array.some(
              after.sessions,
              (row) => row.active && row.sessionId === active.value.sessionId
            )
          return changed ? ("changed" as const) : ("unconfirmed" as const)
        })
    })
  )
)
