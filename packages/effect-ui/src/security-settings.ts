import { Array, Effect, Layer, Match, Option, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

const recordId = Schema.String.check(Schema.isPattern(/^[\w-]{1,128}$/u))
const providerId = Schema.String.check(Schema.isPattern(/^[\w-]{1,128}$/u))

export const SecuritySession = Schema.Struct({
  sessionId: recordId,
  current: Schema.Boolean,
  createdAt: Schema.String,
  expiresAt: Schema.String,
  userAgent: Schema.NullOr(Schema.String)
})

export const SecurityLinkedAccount = Schema.Struct({
  accountId: recordId,
  providerId,
  canUnlink: Schema.Boolean
})

const SecuritySnapshot = Schema.Struct({
  canChangePassword: Schema.Boolean,
  sessions: Schema.Array(SecuritySession),
  linkedAccounts: Schema.Array(SecurityLinkedAccount),
  linkableProviders: Schema.Array(providerId)
})
export const SecuritySettingsState = Schema.NullOr(SecuritySnapshot)

export class ReadSecuritySettings extends Command.Service<ReadSecuritySettings>()(
  "auth/ReadSecuritySettings",
  { success: SecuritySettingsState }
) {}

export class ChangeSecurityPassword extends Command.Service<ChangeSecurityPassword>()(
  "auth/ChangeSecurityPassword",
  {
    args: {
      currentPassword: Schema.Redacted(Schema.String),
      newPassword: Schema.Redacted(Schema.String)
    },
    success: Schema.Boolean
  }
) {}

export class RevokeSecuritySession extends Command.Service<RevokeSecuritySession>()(
  "auth/RevokeSecuritySession",
  { args: { sessionId: recordId }, success: Schema.Boolean }
) {}

export class RevokeOtherSecuritySessions extends Command.Service<RevokeOtherSecuritySessions>()(
  "auth/RevokeOtherSecuritySessions",
  { success: Schema.Boolean }
) {}

export class LinkSecurityAccount extends Command.Service<LinkSecurityAccount>()(
  "auth/LinkSecurityAccount",
  { args: { providerId }, success: Schema.Boolean }
) {}

export class UnlinkSecurityAccount extends Command.Service<UnlinkSecurityAccount>()(
  "auth/UnlinkSecurityAccount",
  { args: { accountId: recordId }, success: Schema.Boolean }
) {}

const AccountDetails = Schema.Struct({
  canChangePassword: Schema.Boolean,
  linkedAccounts: Schema.Array(SecurityLinkedAccount),
  linkableProviders: Schema.Array(providerId),
  email: Schema.optionalKey(Schema.String)
})
const SessionDetails = Schema.Struct({
  sessions: Schema.Array(SecuritySession)
})
const unavailable = Schema.TaggedStruct("Unavailable", {})
const reauthenticationRequired = Schema.TaggedStruct(
  "ReauthenticationRequired",
  {}
)

export const SecurityAccountsReadOutcome = Schema.Union([
  Schema.TaggedStruct("Loaded", {
    ...AccountDetails.fields,
    email: Schema.NullOr(Schema.Redacted(Schema.String))
  }),
  unavailable,
  reauthenticationRequired
])
export const SecuritySessionsReadOutcome = Schema.Union([
  Schema.TaggedStruct("Loaded", SessionDetails.fields),
  unavailable,
  reauthenticationRequired
])

export const SecuritySettingsMutationOutcome = Schema.Literals([
  "confirmed",
  "unconfirmed",
  "reauthentication-required",
  "compromised",
  "unavailable"
])

const SecuritySettingsOperation = Schema.Union([
  Schema.TaggedStruct("Password", {
    currentPassword: Schema.Redacted(Schema.String),
    newPassword: Schema.Redacted(Schema.String)
  }),
  Schema.TaggedStruct("Revoke", { sessionId: recordId }),
  Schema.TaggedStruct("RevokeOthers", {}),
  Schema.TaggedStruct("RevokeAll", {}),
  Schema.TaggedStruct("Recovery", { method: Schema.Literals(["link", "otp"]) }),
  Schema.TaggedStruct("Link", { providerId }),
  Schema.TaggedStruct("Unlink", { accountId: recordId })
])

export class ReadSecurityAccountsDetailed extends Command.Service<ReadSecurityAccountsDetailed>()(
  "auth/ReadSecurityAccountsDetailed",
  { success: SecurityAccountsReadOutcome }
) {}

export class ReadSecuritySessionsDetailed extends Command.Service<ReadSecuritySessionsDetailed>()(
  "auth/ReadSecuritySessionsDetailed",
  { success: SecuritySessionsReadOutcome }
) {}

export class MutateSecuritySettings extends Command.Service<MutateSecuritySettings>()(
  "auth/MutateSecuritySettings",
  {
    args: { operation: SecuritySettingsOperation },
    success: SecuritySettingsMutationOutcome
  }
) {}

export const securitySettingsApiPath = "/api/auth/security-settings"

const decodeSnapshot = Schema.decodeUnknownOption(
  Schema.Struct({ ...AccountDetails.fields, ...SessionDetails.fields })
)
const decodeAccounts = Schema.decodeUnknownOption(AccountDetails)
const decodeSessions = Schema.decodeUnknownOption(SessionDetails)
const decodeFailure = Schema.decodeUnknownOption(
  Schema.Struct({
    confirmed: Schema.Literal(false),
    reason: Schema.Literals([
      "reauthentication-required",
      "compromised",
      "unavailable"
    ])
  })
)
const decodeConfirmation = Schema.decodeUnknownOption(
  Schema.Struct({ confirmed: Schema.Literal(true) })
)
const parseOptions = { onExcessProperty: "error" } as const

type SecurityFetch = (path: string, init: RequestInit) => Promise<Response>
type SecurityMutationPath =
  | "/password"
  | "/sessions/revoke"
  | "/sessions/revoke-others"
  | "/sessions/revoke-all"
  | "/password/recovery"
  | "/accounts/link"
  | "/accounts/unlink"
type SecurityReadPath = "" | "/accounts" | "/sessions"
type SecurityMutationRequest = {
  readonly path: SecurityMutationPath
  readonly body: object
}
type SecurityRequest =
  | { readonly path: SecurityReadPath }
  | SecurityMutationRequest

async function requestSecurity(
  send: SecurityFetch,
  {
    request,
    signal
  }: { readonly request: SecurityRequest; readonly signal: AbortSignal }
) {
  const response = await send(`${securitySettingsApiPath}${request.path}`, {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    signal,
    ...(!("body" in request)
      ? { method: "GET" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request.body)
        })
  })
  signal.throwIfAborted()
  if (
    response.redirected ||
    response.type === "opaqueredirect" ||
    response.headers.has("Location")
  ) {
    return { status: 0, raw: null }
  }

  const raw: unknown = await response.json()
  signal.throwIfAborted()
  return { status: response.status, raw }
}

function rejection({
  status,
  raw
}: {
  readonly status: number
  readonly raw: unknown
}): typeof SecuritySettingsMutationOutcome.Type {
  const failure = decodeFailure(raw, parseOptions)
  if (Option.isSome(failure)) {
    const { reason } = failure.value
    if (
      (status === 403 && reason === "reauthentication-required") ||
      (status === 400 && reason === "compromised") ||
      ((status === 409 || status === 503) && reason === "unavailable")
    ) {
      return reason
    }
  }
  return "unconfirmed"
}

function readFailure(reply: {
  readonly status: number
  readonly raw: unknown
}) {
  return rejection(reply) === "reauthentication-required"
    ? ({ _tag: "ReauthenticationRequired" } as const)
    : ({ _tag: "Unavailable" } as const)
}

function hasCurrentSession(sessions: readonly (typeof SecuritySession.Type)[]) {
  return (
    Array.filter(sessions, (row) => row.current).length === 1 &&
    new Set(Array.map(sessions, (row) => row.sessionId)).size ===
      sessions.length
  )
}

function mutationRequest(operation: typeof SecuritySettingsOperation.Type) {
  return Match.value(operation).pipe(
    Match.withReturnType<SecurityMutationRequest>(),
    Match.tagsExhaustive({
      Password: ({ currentPassword, newPassword }) => ({
        path: "/password",
        body: {
          currentPassword: Redacted.value(currentPassword),
          newPassword: Redacted.value(newPassword)
        }
      }),
      Revoke: ({ sessionId }) => ({
        path: "/sessions/revoke",
        body: { sessionId }
      }),
      RevokeOthers: () => ({ path: "/sessions/revoke-others", body: {} }),
      RevokeAll: () => ({ path: "/sessions/revoke-all", body: {} }),
      Recovery: ({ method }) => ({
        path: "/password/recovery",
        body: { method }
      }),
      Link: ({ providerId: provider }) => ({
        path: "/accounts/link",
        body: { providerId: provider }
      }),
      Unlink: ({ accountId }) => ({
        path: "/accounts/unlink",
        body: { accountId }
      })
    })
  )
}

/** Same-origin transport; authorization and provider availability belong to the app server. */
export function securitySettingsLayer(
  send: SecurityFetch = (path, init) => fetch(path, init)
): Layer.Layer<
  | ReadSecuritySettings
  | ChangeSecurityPassword
  | RevokeSecuritySession
  | RevokeOtherSecuritySessions
  | LinkSecurityAccount
  | UnlinkSecurityAccount
  | ReadSecurityAccountsDetailed
  | ReadSecuritySessionsDetailed
  | MutateSecuritySettings
> {
  const readReply = (path: SecurityReadPath) =>
    Effect.tryPromise((signal) =>
      requestSecurity(send, { request: { path }, signal })
    )

  const read = () =>
    readReply("").pipe(
      Effect.map(({ raw, status }): typeof SecuritySettingsState.Type => {
        const decoded = decodeSnapshot(raw, parseOptions)
        if (
          status !== 200 ||
          Option.isNone(decoded) ||
          !hasCurrentSession(decoded.value.sessions)
        ) {
          return null
        }
        const {
          sessions,
          linkedAccounts,
          canChangePassword,
          linkableProviders
        } = decoded.value
        return {
          sessions,
          linkedAccounts,
          canChangePassword,
          linkableProviders
        }
      }),
      Effect.orElseSucceed(() => null)
    )

  const readAccounts = () =>
    readReply("/accounts").pipe(
      Effect.map((reply): typeof SecurityAccountsReadOutcome.Type => {
        const decoded = decodeAccounts(reply.raw, parseOptions)
        if (reply.status !== 200 || Option.isNone(decoded)) {
          return readFailure(reply)
        }
        const { email, ...accounts } = decoded.value
        return {
          _tag: "Loaded",
          ...accounts,
          email: email ? Redacted.make(email) : null
        }
      }),
      Effect.orElseSucceed(() => ({ _tag: "Unavailable" }) as const)
    )

  const readSessions = () =>
    readReply("/sessions").pipe(
      Effect.map((reply): typeof SecuritySessionsReadOutcome.Type => {
        const decoded = decodeSessions(reply.raw, parseOptions)
        if (
          reply.status !== 200 ||
          Option.isNone(decoded) ||
          !hasCurrentSession(decoded.value.sessions)
        ) {
          return readFailure(reply)
        }
        return { _tag: "Loaded", sessions: decoded.value.sessions }
      }),
      Effect.orElseSucceed(() => ({ _tag: "Unavailable" }) as const)
    )

  const mutate = (operation: typeof SecuritySettingsOperation.Type) =>
    Effect.tryPromise(
      async (signal): Promise<typeof SecuritySettingsMutationOutcome.Type> => {
        const reply = await requestSecurity(send, {
          request: mutationRequest(operation),
          signal
        })
        return reply.status === 200 &&
          Option.isSome(decodeConfirmation(reply.raw, parseOptions))
          ? "confirmed"
          : rejection(reply)
      }
    ).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))

  const confirm = (operation: typeof SecuritySettingsOperation.Type) =>
    mutate(operation).pipe(Effect.map((outcome) => outcome === "confirmed"))

  return Layer.mergeAll(
    ReadSecurityAccountsDetailed.toLayer(readAccounts),
    ReadSecuritySessionsDetailed.toLayer(readSessions),
    MutateSecuritySettings.toLayer(({ operation }) => mutate(operation)),
    ReadSecuritySettings.toLayer(read),
    ChangeSecurityPassword.toLayer((args) =>
      confirm({ _tag: "Password", ...args })
    ),
    RevokeSecuritySession.toLayer((args) =>
      confirm({ _tag: "Revoke", ...args })
    ),
    RevokeOtherSecuritySessions.toLayer(() =>
      confirm({ _tag: "RevokeOthers" })
    ),
    LinkSecurityAccount.toLayer((args) => confirm({ _tag: "Link", ...args })),
    UnlinkSecurityAccount.toLayer((args) =>
      confirm({ _tag: "Unlink", ...args })
    )
  )
}
