import { type CaptchaTake, withCaptcha } from "./captcha"
import { Command } from "effect/ui"
import { Effect, type Layer, Redacted, Schema } from "effect"

export const RequestPasswordResetOtpOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])

export class RequestPasswordResetOtp extends Command.Service<RequestPasswordResetOtp>()(
  "auth/RequestPasswordResetOtp",
  {
    args: { email: Schema.Redacted(Schema.String) },
    success: RequestPasswordResetOtpOutcome
  }
) {}

function isRedirect(data: unknown) {
  return (
    data !== null &&
    typeof data === "object" &&
    "redirect" in data &&
    globalThis.Boolean(data.redirect)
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
    onSuccess({ data }: { data: unknown }) {
      // Reject the envelope before Better Auth's redirect plugin can act on it.
      if (isRedirect(data)) throw new Error("Unexpected auth redirect")
    }
  } as const
}

type RequestClient = {
  emailOtp: {
    requestPasswordReset: (options: {
      email: string
      fetchOptions: ReturnType<typeof requestOptions>
    }) => Promise<{ data: { success?: unknown } | null; error: unknown }>
  }
}

/** Request a recovery OTP without interpreting acknowledgement as delivery. */
export function requestPasswordResetOtpLayer(
  client: RequestClient,
  take?: CaptchaTake
): Layer.Layer<RequestPasswordResetOtp> {
  return RequestPasswordResetOtp.toLayer(({ email }) =>
    Effect.tryPromise(
      async (signal): Promise<typeof RequestPasswordResetOtpOutcome.Type> => {
        const address = Redacted.value(email).trim().toLowerCase()
        if (!address) {
          return "unconfirmed"
        }

        signal.throwIfAborted()
        const { data, error } = await withCaptcha(
          take,
          {
            email: address,
            fetchOptions: requestOptions(signal)
          },
          (input) => client.emailOtp.requestPasswordReset(input)
        )
        signal.throwIfAborted()

        return error === null && !isRedirect(data) && data?.success === true
          ? "acknowledged"
          : "unconfirmed"
      }
    ).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}
