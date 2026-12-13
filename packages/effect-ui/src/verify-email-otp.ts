import { Command } from "effect/ui"
import { Effect, type Layer, Option, Redacted, Schema } from "effect"

export const SendVerificationOtpOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])

export const VerifyEmailOtpOutcome = Schema.Literals([
  "verified",
  "unconfirmed"
])

type SendOutcome = typeof SendVerificationOtpOutcome.Type
type VerifyOutcome = typeof VerifyEmailOtpOutcome.Type

export class SendVerificationOtp extends Command.Service<SendVerificationOtp>()(
  "auth/SendVerificationOtp",
  { success: SendVerificationOtpOutcome }
) {}

export class VerifyEmailOtp extends Command.Service<VerifyEmailOtp>()(
  "auth/VerifyEmailOtp",
  {
    args: { code: Schema.Redacted(Schema.String) },
    success: VerifyEmailOtpOutcome
  }
) {}

function requestOptions(signal: AbortSignal) {
  return {
    signal,
    throw: false,
    retry: 0,
    disableSignal: true,
    redirect: "error",
    cache: "no-store",
    onSuccess({ data }: { data: unknown }) {
      // Stop application-level redirects before Better Auth's redirect plugin.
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

type FetchOptions = ReturnType<typeof requestOptions>

type Reply<Data> = Promise<{ data: Data | null; error: unknown }>

type SessionClient = {
  getSession: (options: {
    query: { disableCookieCache: true; disableRefresh: true }
    fetchOptions: FetchOptions
  }) => Reply<{
    session?: { id?: unknown; userId?: unknown } | null
    user?: { id?: unknown; email?: unknown; emailVerified?: unknown } | null
  }>
}

type SendClient = SessionClient & {
  emailOtp: {
    sendVerificationOtp: (options: {
      email: string
      type: "email-verification"
      fetchOptions: FetchOptions
    }) => Reply<{ success?: unknown }>
  }
}

type VerifyClient = SessionClient & {
  emailOtp: {
    verifyEmail: (options: {
      email: string
      otp: string
      fetchOptions: FetchOptions
    }) => Reply<{ status?: unknown }>
  }
}

const nonBlank = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0

async function readCurrent(client: SessionClient, fetchOptions: FetchOptions) {
  fetchOptions.signal.throwIfAborted()
  const { data, error } = await client.getSession({
    query: { disableCookieCache: true, disableRefresh: true },
    fetchOptions
  })
  fetchOptions.signal.throwIfAborted()

  const sessionId = data?.session?.id
  const userId = data?.user?.id
  const email = data?.user?.email
  if (
    error !== null ||
    !nonBlank(sessionId) ||
    !nonBlank(userId) ||
    data?.session?.userId !== userId ||
    !nonBlank(email)
  ) {
    return Option.none()
  }

  const verified = data.user?.emailVerified === true
  return Option.some({ sessionId, userId, email, verified })
}

/** Ask Better Auth to send an ownership code for the current account. */
export function sendVerificationOtpLayer(
  client: SendClient
): Layer.Layer<SendVerificationOtp> {
  return SendVerificationOtp.toLayer(() =>
    Effect.tryPromise(async (signal): Promise<SendOutcome> => {
      const fetchOptions = requestOptions(signal)
      const maybeAccount = await readCurrent(client, fetchOptions)
      if (Option.isNone(maybeAccount)) {
        return "unconfirmed"
      }

      const account = maybeAccount.value
      signal.throwIfAborted()
      const { data, error } = await client.emailOtp.sendVerificationOtp({
        email: account.email,
        type: "email-verification",
        fetchOptions
      })
      signal.throwIfAborted()

      const acknowledged = error === null && data?.success === true
      return acknowledged ? "acknowledged" : "unconfirmed"
    }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}

/** Confirm ownership without replacing or refreshing the current session. */
export function verifyEmailOtpLayer(
  client: VerifyClient
): Layer.Layer<VerifyEmailOtp> {
  return VerifyEmailOtp.toLayer(({ code }) =>
    Effect.tryPromise(async (signal): Promise<VerifyOutcome> => {
      const fetchOptions = requestOptions(signal)
      const maybeAccount = await readCurrent(client, fetchOptions)
      if (Option.isNone(maybeAccount)) {
        return "unconfirmed"
      }

      const account = maybeAccount.value
      signal.throwIfAborted()
      const { data, error } = await client.emailOtp.verifyEmail({
        email: account.email,
        otp: Redacted.value(code),
        fetchOptions
      })
      signal.throwIfAborted()

      if (error !== null || data?.status !== true) {
        return "unconfirmed"
      }

      const maybeConfirmedAccount = await readCurrent(client, fetchOptions)
      const verified = Option.exists(
        maybeConfirmedAccount,
        (confirmedAccount) =>
          confirmedAccount.verified &&
          confirmedAccount.sessionId === account.sessionId &&
          confirmedAccount.userId === account.userId &&
          confirmedAccount.email === account.email
      )
      return verified ? "verified" : "unconfirmed"
    }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}
