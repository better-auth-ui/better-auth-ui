import {
  ReadSecuritySettings,
  securitySettingsApiPath,
  securitySettingsLayer
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

const privateText = Schema.Redacted(Schema.String)
export const EstablishPasswordOutcome = Schema.Literals([
  "established",
  "signInRequired",
  "unconfirmed"
])
export class EstablishOtpPassword extends Command.Service<EstablishOtpPassword>()(
  "kit/EstablishOtpPassword",
  {
    args: { otp: privateText, newPassword: privateText },
    success: EstablishPasswordOutcome
  }
) {}
const confirmed = Schema.decodeUnknownOption(
  Schema.Struct({ confirmed: Schema.Literal(true) })
)
export function setPasswordOtpLayer(
  send: (path: string, init: RequestInit) => Promise<Response> = (path, init) =>
    fetch(path, init)
) {
  return EstablishOtpPassword.toLayer(
    Effect.gen(function* () {
      const read = yield* ReadSecuritySettings
      return ({ otp, newPassword }) =>
        Effect.gen(function* () {
          const before = yield* read({})
          if (
            !before ||
            before.canChangePassword ||
            Array.some(
              before.linkedAccounts,
              (row) => row.providerId === "credential"
            )
          )
            return "unconfirmed" as const
          const owner = Array.findFirst(before.sessions, (row) => row.current)
          if (Option.isNone(owner)) return "unconfirmed" as const
          const accepted = yield* Effect.tryPromise(async (signal) => {
            const response = await send(
              `${securitySettingsApiPath}/password/setup`,
              {
                method: "POST",
                credentials: "same-origin",
                mode: "same-origin",
                redirect: "error",
                cache: "no-store",
                signal,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  otp: Redacted.value(otp),
                  newPassword: Redacted.value(newPassword)
                })
              }
            )
            return (
              response.status === 200 &&
              !response.redirected &&
              !response.headers.has("Location") &&
              Option.isSome(
                confirmed(await response.json(), { onExcessProperty: "error" })
              )
            )
          })
          if (!accepted) return "unconfirmed" as const
          const after = yield* read({})
          if (!after) return "signInRequired" as const
          const established =
            after.canChangePassword &&
            Array.some(
              after.linkedAccounts,
              (row) => row.providerId === "credential"
            ) &&
            Array.some(
              after.sessions,
              (row) => row.current && row.sessionId === owner.value.sessionId
            )
          return established
            ? ("established" as const)
            : ("unconfirmed" as const)
        }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
    })
  ).pipe(Layer.provide(securitySettingsLayer(send)))
}
