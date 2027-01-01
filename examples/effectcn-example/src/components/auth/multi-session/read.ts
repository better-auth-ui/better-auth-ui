import type { MultiSessionAuthClient } from "@better-auth-ui/core/plugins/multi-session"
import {
  AccountImage,
  AccountSession,
  type AccountSettingsState
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Option, Predicate, Schema } from "effect"

export type Client = Pick<MultiSessionAuthClient, "getSession" | "multiSession">

const id = AccountSession.fields.sessionId
const nullableText = Schema.optionalKey(Schema.NullOr(Schema.String))
const IdentitySchema = Schema.Struct({
  session: Schema.Struct({ id, userId: id, token: Schema.NonEmptyString }),
  user: Schema.Struct({
    id,
    name: Schema.String,
    email: Schema.String,
    emailVerified: Schema.Boolean,
    image: nullableText,
    username: nullableText,
    displayUsername: nullableText
  })
})
type Identity = typeof IdentitySchema.Type

const isIdentity = Schema.is(IdentitySchema)
const isImage = Schema.is(AccountImage)
const unavailable = { _tag: "Unavailable" } as const

export function valid(value: unknown): value is Identity {
  return isIdentity(value) && value.session.userId === value.user.id
}

export function matches(left: Identity, right: Identity) {
  return (
    left.session.id === right.session.id &&
    left.user.id === right.user.id &&
    left.session.token === right.session.token
  )
}

function project({ user }: Identity) {
  const { name, email, image } = user
  return { name, email, image: isImage(image) ? image : null }
}

function settings({
  current,
  members
}: {
  readonly current: Identity
  readonly members: readonly Identity[]
}): typeof AccountSettingsState.Type {
  const { username, displayUsername, emailVerified } = current.user
  return {
    _tag: "Loaded",
    profile: {
      ...project(current),
      username: username ?? null,
      ...(displayUsername !== undefined && { displayUsername }),
      emailVerified
    },
    sessions: Array.map(members, (member) => ({
      sessionId: member.session.id,
      ...project(member),
      active: member === current
    }))
  }
}

export function fetchOptions(signal: AbortSignal) {
  signal.throwIfAborted()
  return { signal, cache: "no-store", redirect: "error" } as const
}

export async function snapshot(client: Client, signal: AbortSignal) {
  const result = await client.getSession({
    query: { disableCookieCache: true, disableRefresh: true },
    fetchOptions: fetchOptions(signal)
  })
  signal.throwIfAborted()
  if (result.error) {
    return unavailable
  }
  const current = result.data
  if (current === null) {
    return { _tag: "SignedOut" } as const
  }
  if (!valid(current)) {
    return unavailable
  }

  const list = await client.multiSession.listDeviceSessions({
    fetchOptions: fetchOptions(signal)
  })
  signal.throwIfAborted()
  if (list.error || !globalThis.Array.isArray(list.data)) {
    return unavailable
  }

  const members: Identity[] = [current]
  for (const member of list.data) {
    if (!valid(member)) {
      return unavailable
    }
    const duplicate = Array.findFirst(
      members,
      ({ session, user }) =>
        session.id === member.session.id ||
        user.id === member.user.id ||
        session.token === member.session.token
    )
    if (Option.isNone(duplicate)) {
      members.push(member)
    } else if (!matches(duplicate.value, member)) {
      return unavailable
    }
  }
  return { _tag: "Loaded", current, members } as const
}

export function readAccountSettings(client: Client) {
  return Effect.tryPromise(async (signal) => {
    const state = await snapshot(client, signal)
    return Predicate.isTagged(state, "Loaded") ? settings(state) : state
  }).pipe(Effect.orElseSucceed(() => unavailable))
}
