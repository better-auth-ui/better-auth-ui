import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

const privateString = Schema.Redacted(Schema.String)
export const RequestAddressOtpOutcome = Schema.Literals([
  "acknowledged",
  "unconfirmed"
])
export const ConfirmNewAddressOtpOutcome = Schema.Literals([
  "changed",
  "unconfirmed"
])

export class RequestCurrentAddressOtp extends Command.Service<RequestCurrentAddressOtp>()(
  "auth/RequestCurrentAddressOtp",
  { success: RequestAddressOtpOutcome }
) {}
export class RequestNewAddressOtp extends Command.Service<RequestNewAddressOtp>()(
  "auth/RequestNewAddressOtp",
  {
    args: { newEmail: privateString, currentCode: privateString },
    success: RequestAddressOtpOutcome
  }
) {}
export class ConfirmNewAddressOtp extends Command.Service<ConfirmNewAddressOtp>()(
  "auth/ConfirmNewAddressOtp",
  {
    args: { newEmail: privateString, newCode: privateString },
    success: ConfirmNewAddressOtpOutcome
  }
) {}

type FetchOptions = ReturnType<typeof options>
type Reply = Promise<{ data: unknown; error: unknown }>

/** Only the four public client methods used by this flow are required. */
export type EmailOtpChangeAddressClient = {
  getSession: (input: {
    query: { disableCookieCache: true; disableRefresh: true }
    fetchOptions: FetchOptions
  }) => Reply
  emailOtp: {
    sendVerificationOtp: (input: {
      email: string
      type: "email-verification"
      fetchOptions: FetchOptions
    }) => Reply
    requestEmailChange: (input: {
      newEmail: string
      otp: string
      fetchOptions: FetchOptions
    }) => Reply
    changeEmail: (input: {
      newEmail: string
      otp: string
      fetchOptions: FetchOptions
    }) => Reply
  }
}

const nonBlank = Schema.String.check(Schema.isPattern(/\S/u))
const isOwner = Schema.is(
  Schema.Struct({
    session: Schema.Struct({ id: nonBlank, userId: nonBlank }),
    user: Schema.Struct({
      id: nonBlank,
      email: nonBlank,
      emailVerified: Schema.Literal(true)
    })
  })
)
const isAck = Schema.is(Schema.Struct({ success: Schema.Literal(true) }))
const unconfirmed = () => "unconfirmed" as const

function options(signal: AbortSignal) {
  return {
    signal,
    throw: false,
    retry: 0,
    disableSignal: true,
    cache: "no-store",
    redirect: "error",
    mode: "same-origin",
    credentials: "same-origin",
    onSuccess({ data }: { data: unknown }) {
      if (
        data &&
        typeof data === "object" &&
        "redirect" in data &&
        data.redirect
      )
        throw new Error("Unexpected auth redirect")
    }
  } as const
}

async function readOwner(
  client: EmailOtpChangeAddressClient,
  signal: AbortSignal
) {
  signal.throwIfAborted()
  const { data, error } = await client.getSession({
    query: { disableCookieCache: true, disableRefresh: true },
    fetchOptions: options(signal)
  })
  signal.throwIfAborted()
  if (error !== null || !isOwner(data) || data.session.userId !== data.user.id)
    return Option.none()
  return Option.some({
    sessionId: data.session.id,
    userId: data.user.id,
    email: data.user.email.toLowerCase()
  })
}

/** Install only for servers configured with changeEmail.enabled and verifyCurrentEmail. */
export function emailOtpChangeAddressLayer(
  client: EmailOtpChangeAddressClient
): Layer.Layer<
  RequestCurrentAddressOtp | RequestNewAddressOtp | ConfirmNewAddressOtp
> {
  return Layer.mergeAll(
    RequestCurrentAddressOtp.toLayer(() =>
      Effect.tryPromise(async (signal) => {
        const owner = await readOwner(client, signal)
        if (Option.isNone(owner)) return unconfirmed()
        const { data, error } = await client.emailOtp.sendVerificationOtp({
          email: owner.value.email,
          type: "email-verification",
          fetchOptions: options(signal)
        })
        return error === null && isAck(data)
          ? ("acknowledged" as const)
          : unconfirmed()
      }).pipe(Effect.orElseSucceed(unconfirmed))
    ),
    RequestNewAddressOtp.toLayer(({ newEmail, currentCode }) =>
      Effect.tryPromise(async (signal) => {
        const address = Redacted.value(newEmail).trim().toLowerCase()
        const otp = Redacted.value(currentCode)
        if (!address || !otp.trim()) return unconfirmed()
        const owner = await readOwner(client, signal)
        if (Option.isNone(owner) || owner.value.email === address)
          return unconfirmed()
        const { data, error } = await client.emailOtp.requestEmailChange({
          newEmail: address,
          otp,
          fetchOptions: options(signal)
        })
        return error === null && isAck(data)
          ? ("acknowledged" as const)
          : unconfirmed()
      }).pipe(Effect.orElseSucceed(unconfirmed))
    ),
    ConfirmNewAddressOtp.toLayer(({ newEmail, newCode }) =>
      Effect.tryPromise(async (signal) => {
        const address = Redacted.value(newEmail).trim().toLowerCase()
        const otp = Redacted.value(newCode)
        if (!address || !otp.trim()) return unconfirmed()
        const owner = await readOwner(client, signal)
        if (Option.isNone(owner) || owner.value.email === address)
          return unconfirmed()
        const { data, error } = await client.emailOtp.changeEmail({
          newEmail: address,
          otp,
          fetchOptions: options(signal)
        })
        if (error !== null || !isAck(data)) return unconfirmed()
        const after = await readOwner(client, signal)
        const changed = Option.exists(
          after,
          (current) =>
            current.email === address &&
            current.sessionId === owner.value.sessionId &&
            current.userId === owner.value.userId
        )
        return changed ? ("changed" as const) : unconfirmed()
      }).pipe(Effect.orElseSucceed(unconfirmed))
    )
  )
}
