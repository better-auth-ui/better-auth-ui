import { Command } from "effect/ui"
import { Effect, type Layer, Schema } from "effect"

export const SendVerificationEmailOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])

export class SendVerificationEmail extends Command.Service<SendVerificationEmail>()(
  "auth/SendVerificationEmail",
  { success: SendVerificationEmailOutcome }
) {}

const nonBlank = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0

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
      // Reject a redirect envelope before Better Auth's redirect plugin runs.
      if (isRedirect(data)) throw new Error("Unexpected auth redirect")
    }
  } as const
}

type FetchOptions = ReturnType<typeof requestOptions>

type Reply<Data> = Promise<{ data: Data | null; error: unknown }>

type SendClient = {
  getSession: (options: {
    query: { disableCookieCache: true; disableRefresh: true }
    fetchOptions: FetchOptions
  }) => Reply<{
    session?: { id?: unknown; userId?: unknown } | null
    user?: { id?: unknown; email?: unknown; emailVerified?: unknown } | null
  }>
  sendVerificationEmail: (options: {
    email: string
    fetchOptions: FetchOptions
  }) => Reply<{ status?: unknown }>
}

/** Request an ownership link for the current unverified account. */
export function sendVerificationEmailLayer(
  client: SendClient
): Layer.Layer<SendVerificationEmail> {
  return SendVerificationEmail.toLayer(() =>
    Effect.tryPromise(
      async (signal): Promise<typeof SendVerificationEmailOutcome.Type> => {
        const fetchOptions = requestOptions(signal)

        signal.throwIfAborted()
        const { data: account, error: sessionError } = await client.getSession({
          query: { disableCookieCache: true, disableRefresh: true },
          fetchOptions
        })
        signal.throwIfAborted()

        const userId = account?.user?.id
        const email = account?.user?.email
        if (
          sessionError !== null ||
          isRedirect(account) ||
          !nonBlank(account?.session?.id) ||
          !nonBlank(userId) ||
          account.session.userId !== userId ||
          !nonBlank(email) ||
          account.user?.emailVerified !== false
        ) {
          return "unconfirmed"
        }

        const { data, error } = await client.sendVerificationEmail({
          email,
          fetchOptions
        })
        signal.throwIfAborted()

        return error === null && !isRedirect(data) && data?.status === true
          ? "acknowledged"
          : "unconfirmed"
      }
    ).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}
