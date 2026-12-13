import type { PhoneNumberAuthClient } from "@better-auth-ui/core/plugins/phone-number"
import { Effect, Layer, Redacted, Schema } from "effect"
import { Command } from "effect/ui"

const privateString = Schema.Redacted(Schema.String)
const owner = { ownerId: privateString }
const replacement = { ...owner, phoneNumber: privateString }
export const AccountPhoneState = Schema.Union([
  Schema.TaggedStruct("Ready", {
    ...owner,
    phoneNumber: Schema.NullOr(privateString)
  }),
  Schema.TaggedStruct("SignedOut", {}),
  Schema.TaggedStruct("Unavailable", {})
])
export class ReadAccountPhone extends Command.Service<ReadAccountPhone>()(
  "auth/ReadAccountPhone",
  { args: {}, success: AccountPhoneState }
) {}
const failures = ["signed-out", "rejected", "unavailable"] as const
export class SendAccountPhoneOtp extends Command.Service<SendAccountPhoneOtp>()(
  "auth/SendAccountPhoneOtp",
  { args: replacement, success: Schema.Literals(["acknowledged", ...failures]) }
) {}
export class VerifyAccountPhone extends Command.Service<VerifyAccountPhone>()(
  "auth/VerifyAccountPhone",
  {
    args: { ...replacement, code: privateString },
    success: Schema.Literals(["updated", ...failures])
  }
) {}
export class RemoveAccountPhone extends Command.Service<RemoveAccountPhone>()(
  "auth/RemoveAccountPhone",
  { args: owner, success: Schema.Literals(["removed", ...failures]) }
) {}

const nonBlank = Schema.String.check(Schema.isPattern(/\S/u))
const accountUser = Schema.Struct({
  id: nonBlank,
  phoneNumber: Schema.NullOr(nonBlank),
  phoneNumberVerified: Schema.NullOr(Schema.Boolean)
})
const current = Schema.Struct({
  user: accountUser,
  session: Schema.Struct({ id: nonBlank, userId: nonBlank, token: nonBlank })
})
const isCurrent = Schema.is(current)
const isRemoval = Schema.is(Schema.Struct({ status: Schema.Literal(true) }))
const isVerification = Schema.is(
  Schema.Struct({
    status: Schema.Literal(true),
    user: accountUser,
    token: nonBlank
  })
)
type Client = Pick<
  PhoneNumberAuthClient,
  "phoneNumber" | "getSession" | "updateUser"
>
function options(signal: AbortSignal) {
  return {
    signal,
    throw: false,
    retry: 0,
    disableSignal: true,
    cache: "no-store",
    mode: "same-origin",
    credentials: "same-origin",
    redirect: "error",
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
function exactKeys(value: unknown, keys: readonly string[]) {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  )
}
async function fresh(client: Client, signal: AbortSignal) {
  const { data, error } = await client.getSession({
    query: { disableCookieCache: true, disableRefresh: true },
    fetchOptions: options(signal)
  })
  signal.throwIfAborted()
  if (error !== null) return "unavailable" as const
  if (data === null) return "signed-out" as const
  if (
    !isCurrent(data) ||
    !exactKeys(data, ["user", "session"]) ||
    data.user.id !== data.session.userId ||
    (data.user.phoneNumber === null && data.user.phoneNumberVerified === true)
  )
    return "unavailable" as const
  return data
}
const rejectedCodes = new Set([
  "INVALID_PHONE_NUMBER",
  "INVALID_OTP",
  "OTP_NOT_FOUND",
  "OTP_EXPIRED",
  "TOO_MANY_ATTEMPTS",
  "PHONE_NUMBER_EXIST"
])
function failure(error: { code?: string | undefined }) {
  return error.code && rejectedCodes.has(error.code)
    ? "rejected"
    : "unavailable"
}
function owned<A extends string>(
  client: Client,
  ownerId: Redacted.Redacted,
  action: (before: typeof current.Type, signal: AbortSignal) => Promise<A>
) {
  return Effect.tryPromise(async (signal) => {
    const before = await fresh(client, signal)
    if (typeof before === "string") return before
    if (before.user.id !== Redacted.value(ownerId))
      return "unavailable" as const
    return action(before, signal)
  }).pipe(Effect.orElseSucceed(() => "unavailable" as const))
}
async function confirmed(
  client: Client,
  expected: {
    before: typeof current.Type
    phoneNumber: string | null
    signal: AbortSignal
  }
) {
  const after = await fresh(client, expected.signal)
  const { before, phoneNumber } = expected
  return (
    typeof after !== "string" &&
    after.session.id === before.session.id &&
    after.session.token === before.session.token &&
    after.user.id === before.user.id &&
    after.user.phoneNumber === phoneNumber &&
    after.user.phoneNumberVerified === (phoneNumber !== null)
  )
}
export function phoneNumberAccountLayer(
  client: Client
): Layer.Layer<
  | ReadAccountPhone
  | SendAccountPhoneOtp
  | VerifyAccountPhone
  | RemoveAccountPhone
> {
  return Layer.mergeAll(
    ReadAccountPhone.toLayer(() =>
      Effect.tryPromise(
        async (signal): Promise<typeof AccountPhoneState.Type> => {
          const state = await fresh(client, signal)
          if (state === "signed-out") return { _tag: "SignedOut" }
          if (state === "unavailable") return { _tag: "Unavailable" }
          const { user } = state
          return {
            _tag: "Ready",
            ownerId: Redacted.make(user.id),
            phoneNumber:
              user.phoneNumber && user.phoneNumberVerified === true
                ? Redacted.make(user.phoneNumber)
                : null
          }
        }
      ).pipe(Effect.orElseSucceed(() => ({ _tag: "Unavailable" as const })))
    ),
    SendAccountPhoneOtp.toLayer(({ ownerId, phoneNumber }) =>
      owned(client, ownerId, async (_, signal) => {
        const { data, error } = await client.phoneNumber.sendOtp({
          phoneNumber: Redacted.value(phoneNumber),
          fetchOptions: options(signal)
        })
        if (error !== null) return failure(error)
        return exactKeys(data, ["message"]) && data.message === "code sent"
          ? "acknowledged"
          : "unavailable"
      })
    ),
    VerifyAccountPhone.toLayer(({ ownerId, phoneNumber, code }) =>
      owned(client, ownerId, async (before, signal) => {
        const number = Redacted.value(phoneNumber)
        const { data, error } = await client.phoneNumber.verify({
          phoneNumber: number,
          code: Redacted.value(code),
          updatePhoneNumber: true,
          disableSession: true,
          fetchOptions: options(signal)
        })
        if (error !== null) return failure(error)
        if (
          !exactKeys(data, ["status", "token", "user"]) ||
          !isVerification(data) ||
          data.token !== before.session.token ||
          data.user.id !== before.user.id ||
          data.user.phoneNumber !== number ||
          data.user.phoneNumberVerified !== true
        )
          return "unavailable"
        return (await confirmed(client, {
          before,
          phoneNumber: number,
          signal
        }))
          ? "updated"
          : "unavailable"
      })
    ),
    RemoveAccountPhone.toLayer(({ ownerId }) =>
      owned(client, ownerId, async (before, signal) => {
        const { data, error } = await client.updateUser({
          phoneNumber: null,
          fetchOptions: options(signal)
        })
        if (error !== null) return failure(error)
        if (!exactKeys(data, ["status"]) || !isRemoval(data))
          return "unavailable"
        return (await confirmed(client, { before, phoneNumber: null, signal }))
          ? "removed"
          : "unavailable"
      })
    )
  )
}
