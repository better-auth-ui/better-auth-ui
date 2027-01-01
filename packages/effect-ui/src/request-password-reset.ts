import { type CaptchaTake, withCaptcha } from "./captcha"
import { validateEmailAddress } from "@better-auth-ui/core"
import { Command } from "effect/ui"
import { Array, Effect, type Layer, Redacted, Schema } from "effect"

export const RequestPasswordResetOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])

export class RequestPasswordReset extends Command.Service<RequestPasswordReset>()(
  "auth/RequestPasswordReset",
  {
    args: { email: Schema.Redacted(Schema.String) },
    success: RequestPasswordResetOutcome
  }
) {}

function isResetPath(path: string) {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    Array.every(
      path.slice(1).split("/"),
      (segment) => segment.length > 0 && !/[^A-Za-z0-9_-]/u.test(segment)
    )
  )
}

function hasAction(data: object) {
  return (
    "redirect" in data || "url" in data || "action" in data || "error" in data
  )
}

function isAcknowledged(data: unknown) {
  return (
    data !== null &&
    typeof data === "object" &&
    "status" in data &&
    data.status === true &&
    !hasAction(data)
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
      // Reject the envelope before Better Auth's redirect plugin can act on it.
      if (!isAcknowledged(data)) throw new Error("Unexpected auth response")
    }
  } as const
}

type RequestClient = {
  requestPasswordReset: (options: {
    email: string
    redirectTo: string
    fetchOptions: ReturnType<typeof requestOptions>
  }) => Promise<{ data: unknown; error: unknown }>
}

/** Request a recovery link using a fixed application-configured reset pathname. */
export function requestPasswordResetLayer(
  client: RequestClient,
  { redirectTo }: { redirectTo: string },
  take?: CaptchaTake
): Layer.Layer<RequestPasswordReset> {
  const validPath = isResetPath(redirectTo)
  return RequestPasswordReset.toLayer(({ email }) =>
    Effect.tryPromise(
      async (signal): Promise<typeof RequestPasswordResetOutcome.Type> => {
        const address = Redacted.value(email).trim().toLowerCase()

        if (
          !validPath ||
          validateEmailAddress(address, {
            invalidMessage: "Invalid email",
            requiredMessage: "Email required"
          })
        ) {
          return "unconfirmed"
        }

        signal.throwIfAborted()
        const { data, error } = await withCaptcha(
          take,
          {
            email: address,
            redirectTo,
            fetchOptions: requestOptions(signal)
          },
          (input) => client.requestPasswordReset(input)
        )
        signal.throwIfAborted()

        return error === null && isAcknowledged(data)
          ? "acknowledged"
          : "unconfirmed"
      }
    ).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}
