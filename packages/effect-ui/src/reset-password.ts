import { isPasswordCompromisedError } from "@better-auth-ui/core"
import { Command } from "effect/ui"
import { Effect, type Layer, Redacted, Schema } from "effect"

export const ResetPasswordOutcome = Schema.Literals(["reset", "unconfirmed"])

export const ResetPasswordDetailedOutcome = Schema.Literals([
  ...ResetPasswordOutcome.literals,
  "passwordCompromised"
])

const args = {
  token: Schema.Redacted(Schema.String),
  newPassword: Schema.Redacted(Schema.String)
}

export class ResetPassword extends Command.Service<ResetPassword>()(
  "auth/ResetPassword",
  { args, success: ResetPasswordOutcome }
) {}

export class ResetPasswordDetailed extends Command.Service<ResetPasswordDetailed>()(
  "auth/ResetPasswordDetailed",
  { args, success: ResetPasswordDetailedOutcome }
) {}

function isNonRedirectBadRequest(error: object) {
  return (
    (!("status" in error) || error.status === 400) &&
    !("redirect" in error && error.redirect)
  )
}

/** @internal Classify only a returned reset write error, never a success envelope. */
export function isCompromisedResetWrite(
  data: unknown,
  error: unknown
): boolean {
  if (data !== null || error === null || typeof error !== "object") {
    return false
  }

  const nested = "error" in error ? error.error : undefined

  return (
    isNonRedirectBadRequest(error) &&
    (!(nested && typeof nested === "object") ||
      isNonRedirectBadRequest(nested)) &&
    isPasswordCompromisedError(error)
  )
}

function isConfirmed(data: unknown) {
  return (
    data !== null &&
    typeof data === "object" &&
    "status" in data &&
    data.status === true &&
    !("error" in data) &&
    !("action" in data) &&
    !("redirect" in data) &&
    !("url" in data)
  )
}

function requestOptions(signal: AbortSignal) {
  return {
    signal,
    throw: false,
    retry: 0,
    disableSignal: true,
    redirect: "error",
    cache: "no-store",
    onResponse({ response }: { response: Response }) {
      if (response.redirected || response.type === "opaqueredirect") {
        throw new Error("Unexpected auth redirect")
      }
    },
    onSuccess({ data }: { data: unknown }) {
      // Veto unexpected responses before Better Auth's redirect hook runs.
      if (!isConfirmed(data)) throw new Error("Unexpected auth response")
    }
  } as const
}

type ResetClient = {
  resetPassword: (options: {
    token: string
    newPassword: string
    fetchOptions: ReturnType<typeof requestOptions>
  }) => Promise<{ data: unknown; error: unknown }>
}

/** Complete link-based password recovery without navigating or signing in. */
export function resetPasswordLayer(
  client: ResetClient
): Layer.Layer<ResetPassword> {
  return ResetPassword.toLayer((input) =>
    resetPassword(client, input).pipe(
      Effect.map((outcome) => (outcome === "reset" ? "reset" : "unconfirmed"))
    )
  )
}

export function resetPasswordDetailedLayer(
  client: ResetClient
): Layer.Layer<ResetPasswordDetailed> {
  return ResetPasswordDetailed.toLayer((input) => resetPassword(client, input))
}

function resetPassword(
  client: ResetClient,
  { token, newPassword }: Command.ArgsOf<typeof args>
) {
  return Effect.tryPromise(
    async (signal): Promise<typeof ResetPasswordDetailedOutcome.Type> => {
      const opaqueToken = Redacted.value(token)
      const password = Redacted.value(newPassword)
      if (!opaqueToken.trim() || !password) {
        return "unconfirmed"
      }

      signal.throwIfAborted()
      const { data, error } = await client.resetPassword({
        token: opaqueToken,
        newPassword: password,
        fetchOptions: requestOptions(signal)
      })
      signal.throwIfAborted()

      let outcome: typeof ResetPasswordDetailedOutcome.Type
      if (error === null && isConfirmed(data)) {
        outcome = "reset"
      } else if (isCompromisedResetWrite(data, error)) {
        outcome = "passwordCompromised"
      } else {
        outcome = "unconfirmed"
      }

      return outcome
    }
  ).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
}
