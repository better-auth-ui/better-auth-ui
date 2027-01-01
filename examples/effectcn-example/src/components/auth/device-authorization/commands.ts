import type { DeviceAuthorizationAuthClient } from "@better-auth-ui/core/plugins/device-authorization"
import { Effect, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"

export const Code = Schema.Redacted(Schema.String)
export const Viewer = Schema.Struct({
  id: Schema.String,
  sessionId: Schema.String,
  name: Schema.String,
  email: Schema.String
})
export const Decision = Schema.Literals(["approve", "deny"])
export const Verification = UiSchema.TaggedEnum({
  SignIn: {},
  Invalid: {},
  Reviewed: { viewer: Viewer },
  Finished: { approved: Schema.Boolean }
})

export function deviceCommands(client: DeviceAuthorizationAuthClient) {
  const session = async (signal: AbortSignal) => {
    const result = await client.getSession({
      query: { disableCookieCache: true },
      fetchOptions: {
        signal,
        redirect: "error",
        cache: "no-store",
        throw: true
      }
    })
    if (!result) return undefined
    if (
      !result.user.id ||
      !result.session.id ||
      result.user.id !== result.session.userId
    )
      throw new Error("Unconfirmed session")
    return {
      id: result.user.id,
      sessionId: result.session.id,
      name: result.user.name,
      email: result.user.email
    }
  }
  const verifyDeviceCode = Command.make(
    "VerifyDeviceCode",
    { args: { code: Code } },
    ({ code }) =>
      Effect.tryPromise(async (signal) => {
        const viewer = await session(signal)
        if (!viewer) return Verification.SignIn()
        const user_code = Redacted.value(code)
        const data = await client.device({
          query: { user_code },
          fetchOptions: {
            signal,
            cache: "no-store",
            redirect: "error",
            throw: true
          }
        })
        // Better Auth withholds the client ID when another account claimed the code.
        if (!data.client_id || data.user_code !== user_code)
          return Verification.Invalid()
        if (data.status === "approved" || data.status === "denied")
          return Verification.Finished({ approved: data.status === "approved" })
        if (data.status !== "pending") return Verification.Invalid()
        return Verification.Reviewed({ viewer })
      }).pipe(Effect.orElseSucceed(() => Verification.Invalid()))
  )
  const decide = (decision: typeof Decision.Type) =>
    Command.make(
      decision === "approve" ? "ApproveDevice" : "DenyDevice",
      { args: { code: Code, viewer: Viewer } },
      ({ code, viewer }) =>
        Effect.tryPromise(async (signal) => {
          const current = await session(signal)
          if (
            current?.id !== viewer.id ||
            current.sessionId !== viewer.sessionId
          )
            return false
          const data = await client.device[decision]({
            userCode: Redacted.value(code),
            fetchOptions: { signal, redirect: "error", throw: true }
          })
          return Schema.is(Schema.Literal(true))(data.success)
        }).pipe(Effect.orElseSucceed(() => false))
    )
  return { verifyDeviceCode, approve: decide("approve"), deny: decide("deny") }
}
