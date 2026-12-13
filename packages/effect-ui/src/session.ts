import { Command } from "effect/ui"
import { Effect, Layer, Schema } from "effect"
import { AuthSettings } from "./auth-layer"

export const SessionState = Schema.Literals([
  "signedIn",
  "anonymous",
  "unavailable"
])

export const SignOutOutcome = Schema.Literals(["signedOut", "unconfirmed"])

export class SessionStatus extends Command.Service<SessionStatus>()(
  "auth/SessionStatus",
  { success: SessionState }
) {
  static readonly layer: Layer.Layer<SessionStatus, never, AuthSettings> =
    AuthSettings.pipe(
      Effect.map(({ authClient }) => sessionStatusLayer(authClient)),
      Layer.unwrap
    )
}

export class SignOut extends Command.Service<SignOut>()("auth/SignOut", {
  success: SignOutOutcome
}) {
  static readonly layer: Layer.Layer<SignOut, never, AuthSettings> =
    AuthSettings.pipe(
      Effect.map(({ authClient }) => signOutLayer(authClient)),
      Layer.unwrap
    )
}

type RequestOptions = { fetchOptions: { signal: AbortSignal; throw: false } }

type SessionClient = {
  getSession: (
    options: RequestOptions & {
      query: { disableCookieCache: true; disableRefresh: true }
      fetchOptions: {
        onResponse: (context: { response: Response }) => Promise<undefined>
      }
    }
  ) => Promise<{
    data: { session: { userId: unknown }; user: { id: unknown } } | null
    error: unknown
  }>
}

type SignOutClient = SessionClient & {
  signOut: (options: RequestOptions & { disableRedirect: true }) => Promise<{
    data: { success: unknown } | null
    error: unknown
  }>
}

async function readStatus(
  client: SessionClient,
  signal: AbortSignal
): Promise<typeof SessionState.Type> {
  const observed = { explicitNull: false }

  const { data, error } = await client.getSession({
    query: { disableCookieCache: true, disableRefresh: true },
    fetchOptions: {
      signal,
      throw: false,
      async onResponse({ response }) {
        signal.throwIfAborted()
        // Better Auth decodes an empty body as null; leave its original response untouched.
        observed.explicitNull =
          response.ok &&
          /^[ \t\r\n]*null[ \t\r\n]*$/u.test(await response.clone().text())
        return undefined
      }
    }
  })
  signal.throwIfAborted()

  if (error !== null) {
    return "unavailable"
  }

  if (data === null) {
    return observed.explicitNull ? "anonymous" : "unavailable"
  }
  const userId = data.session.userId
  return typeof userId === "string" && userId !== "" && userId === data.user.id
    ? "signedIn"
    : "unavailable"
}

/** Read the current Better Auth session without exposing the provider record. */
export function sessionStatusLayer(
  client: SessionClient
): Layer.Layer<SessionStatus> {
  return SessionStatus.toLayer(() =>
    Effect.tryPromise((signal) => readStatus(client, signal)).pipe(
      Effect.orElseSucceed(() => "unavailable" as const)
    )
  )
}

export function signOutLayer(client: SignOutClient): Layer.Layer<SignOut> {
  return SignOut.toLayer(() =>
    Effect.tryPromise(async (signal): Promise<typeof SignOutOutcome.Type> => {
      const { data, error } = await client.signOut({
        disableRedirect: true,
        fetchOptions: { signal, throw: false }
      })
      // Do not start verification after interruption, even if the provider ignored abort.
      signal.throwIfAborted()
      if (error !== null || data?.success !== true) {
        return "unconfirmed"
      }

      return (await readStatus(client, signal)) === "anonymous"
        ? "signedOut"
        : "unconfirmed"
    }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}
