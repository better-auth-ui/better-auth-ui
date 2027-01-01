import { Array, Effect, Layer, Option, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

export const AccountImage = Schema.NullOr(
  Schema.String.check(
    Schema.isMaxLength(4096),
    Schema.isPattern(
      /^data:image\/(?:png|webp|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}$/u
    )
  )
)

const sessionId = Schema.String.check(Schema.isPattern(/^[\w-]{1,128}$/u))

const baseProfileFields = {
  name: Schema.String,
  username: Schema.NullOr(Schema.String),
  email: Schema.String,
  image: AccountImage,
  emailVerified: Schema.Boolean
}
export const AccountProfile = Schema.Struct({
  ...baseProfileFields,
  displayUsername: Schema.optionalKey(Schema.NullOr(Schema.String))
})

export const AccountSession = Schema.Struct({
  sessionId,
  name: Schema.String,
  email: Schema.String,
  image: AccountImage,
  active: Schema.Boolean
})

const AccountProjection = Schema.Struct({
  profile: AccountProfile,
  sessions: Schema.Array(AccountSession)
})
const decodeAccount = Schema.decodeUnknownOption(AccountProjection)
const decodeBaseAccount = Schema.decodeUnknownOption(
  Schema.Struct({
    ...AccountProjection.fields,
    profile: Schema.Struct(baseProfileFields)
  })
)

export const AccountSettingsState = Schema.Union([
  Schema.TaggedStruct("Loaded", AccountProjection.fields),
  Schema.TaggedStruct("SignedOut", {}),
  Schema.TaggedStruct("Unavailable", {})
])
type AccountReadResult = typeof AccountSettingsState.Type

export const AccountMutationOutcome = Schema.Literals([
  "confirmed",
  "unconfirmed"
])
type AccountMutationResult = typeof AccountMutationOutcome.Type

export class ReadAccountSettings extends Command.Service<ReadAccountSettings>()(
  "auth/ReadAccountSettings",
  { success: AccountSettingsState }
) {}

export class UpdateAccountProfile extends Command.Service<UpdateAccountProfile>()(
  "auth/UpdateAccountProfile",
  {
    args: {
      name: Schema.optionalKey(Schema.String),
      username: Schema.optionalKey(Schema.String),
      displayUsername: Schema.optionalKey(Schema.String),
      image: Schema.optionalKey(AccountImage)
    },
    success: AccountMutationOutcome
  }
) {}

export class RequestAccountEmailChange extends Command.Service<RequestAccountEmailChange>()(
  "auth/RequestAccountEmailChange",
  { args: { newEmail: Schema.String }, success: AccountMutationOutcome }
) {}

export class ConfirmAccountEmailChange extends Command.Service<ConfirmAccountEmailChange>()(
  "auth/ConfirmAccountEmailChange",
  {
    args: { newEmail: Schema.String, code: Schema.Redacted(Schema.String) },
    success: AccountMutationOutcome
  }
) {}

export class SwitchAccountSession extends Command.Service<SwitchAccountSession>()(
  "auth/SwitchAccountSession",
  { args: { sessionId }, success: AccountMutationOutcome }
) {}

export class RemoveAccountSession extends Command.Service<RemoveAccountSession>()(
  "auth/RemoveAccountSession",
  { args: { sessionId }, success: AccountMutationOutcome }
) {}

export const accountSettingsApiPath = "/api/auth/account-settings"
const signedOut = { _tag: "SignedOut" } as const
const unavailable = { _tag: "Unavailable" } as const
const isConfirmed = Schema.is(
  Schema.Struct({ confirmed: Schema.Literal(true) })
)

type AccountFetch = (path: string, init: RequestInit) => Promise<Response>
type AccountRequest =
  | { readonly path: ""; readonly displayUsername: boolean }
  | {
      readonly path:
        | "/profile"
        | "/email/request"
        | "/email/confirm"
        | "/sessions/switch"
        | "/sessions/remove"
      readonly body: object
    }

function sendAccountRequest(
  send: AccountFetch,
  request: AccountRequest,
  signal: AbortSignal
) {
  return send(`${accountSettingsApiPath}${request.path}`, {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    signal,
    ...(request.path === ""
      ? {
          method: "GET",
          ...(request.displayUsername && {
            headers: { "X-Display-Username": "1" }
          })
        }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request.body)
        })
  })
}

async function readAccount(
  send: AccountFetch,
  signal: AbortSignal,
  displayUsername: boolean
): Promise<AccountReadResult> {
  const reply = await sendAccountRequest(
    send,
    { path: "", displayUsername },
    signal
  )
  signal.throwIfAborted()
  if (reply.status === 401) {
    return signedOut
  }
  if (reply.status !== 200 || reply.redirected) {
    return unavailable
  }

  const raw: unknown = await reply.json()
  signal.throwIfAborted()
  const account = displayUsername ? decodeAccount(raw) : decodeBaseAccount(raw)
  if (Option.isNone(account)) {
    return unavailable
  }

  const { profile, sessions } = account.value
  const [active, ...otherActive] = Array.filter(
    sessions,
    (session) => session.active
  )
  if (
    !active ||
    Array.isReadonlyArrayNonEmpty(otherActive) ||
    active.email !== profile.email ||
    active.name !== profile.name ||
    active.image !== profile.image ||
    new Set(Array.map(sessions, (session) => session.sessionId)).size !==
      sessions.length
  ) {
    return unavailable
  }

  return { _tag: "Loaded", profile, sessions }
}

function mutateAccount(
  send: AccountFetch,
  request: Exclude<AccountRequest, { path: "" }>
) {
  return Effect.tryPromise(async (signal): Promise<AccountMutationResult> => {
    const reply = await sendAccountRequest(send, request, signal)
    signal.throwIfAborted()
    if (reply.status !== 200 || reply.redirected) {
      return "unconfirmed"
    }

    const raw: unknown = await reply.json()
    signal.throwIfAborted()
    return isConfirmed(raw) ? "confirmed" : "unconfirmed"
  }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
}

export function accountSettingsLayer(
  send: AccountFetch = (path, init) => fetch(path, init),
  { displayUsername = false }: { readonly displayUsername?: boolean } = {}
): Layer.Layer<
  | ReadAccountSettings
  | UpdateAccountProfile
  | RequestAccountEmailChange
  | ConfirmAccountEmailChange
  | SwitchAccountSession
  | RemoveAccountSession
> {
  return Layer.mergeAll(
    ReadAccountSettings.toLayer(() =>
      Effect.tryPromise((signal) =>
        readAccount(send, signal, displayUsername)
      ).pipe(Effect.orElseSucceed(() => unavailable))
    ),
    UpdateAccountProfile.toLayer((body) =>
      mutateAccount(send, { path: "/profile", body })
    ),
    RequestAccountEmailChange.toLayer((body) =>
      mutateAccount(send, { path: "/email/request", body })
    ),
    ConfirmAccountEmailChange.toLayer(({ newEmail, code }) =>
      mutateAccount(send, {
        path: "/email/confirm",
        body: { newEmail, otp: Redacted.value(code) }
      })
    ),
    SwitchAccountSession.toLayer((body) =>
      mutateAccount(send, { path: "/sessions/switch", body })
    ),
    RemoveAccountSession.toLayer((body) =>
      mutateAccount(send, { path: "/sessions/remove", body })
    )
  )
}
