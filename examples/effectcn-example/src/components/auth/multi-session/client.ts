import {
  ReadAccountSettings,
  RemoveAccountSession,
  SwitchAccountSession
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Layer, Option, Predicate, Schema } from "effect"
import {
  type Client,
  fetchOptions,
  matches,
  readAccountSettings,
  snapshot,
  valid
} from "./read"

const revoked = Schema.is(Schema.Struct({ status: Schema.Literal(true) }))
const unconfirmed = "unconfirmed" as const

function mutate(
  client: Client,
  {
    action,
    sessionId
  }: { readonly action: "switch" | "remove"; readonly sessionId: string }
) {
  return Effect.tryPromise(
    async (signal): Promise<"confirmed" | "unconfirmed"> => {
      const before = await snapshot(client, signal)
      if (!Predicate.isTagged(before, "Loaded")) {
        return unconfirmed
      }
      const maybeTarget = Array.findFirst(
        before.members,
        (member) => member.session.id === sessionId
      )
      if (Option.isNone(maybeTarget)) {
        return unconfirmed
      }
      const target = maybeTarget.value
      const body = {
        sessionToken: target.session.token,
        fetchOptions: fetchOptions(signal)
      }
      if (action === "switch") {
        const reply = await client.multiSession.setActive(body)
        if (reply.error || !valid(reply.data) || !matches(reply.data, target)) {
          return unconfirmed
        }
        const after = await snapshot(client, signal)
        return Predicate.isTagged(after, "Loaded") &&
          matches(after.current, target)
          ? "confirmed"
          : unconfirmed
      }

      const reply = await client.multiSession.revoke(body)
      if (reply.error || !revoked(reply.data)) {
        return unconfirmed
      }
      const after = await snapshot(client, signal)
      if (
        Predicate.isTagged(after, "SignedOut") &&
        before.members.length === 1
      ) {
        const list = await client.multiSession.listDeviceSessions({
          fetchOptions: fetchOptions(signal)
        })
        signal.throwIfAborted()
        return !list.error &&
          globalThis.Array.isArray(list.data) &&
          Array.isReadonlyArrayEmpty(list.data)
          ? "confirmed"
          : unconfirmed
      }
      if (
        !Predicate.isTagged(after, "Loaded") ||
        Array.some(after.members, (member) => member.session.id === sessionId)
      ) {
        return unconfirmed
      }
      const expected =
        target === before.current
          ? Array.some(before.members, (member) =>
              matches(member, after.current)
            )
          : matches(before.current, after.current)
      return expected ? "confirmed" : unconfirmed
    }
  ).pipe(Effect.orElseSucceed(() => unconfirmed))
}

export function multiSessionLayer(
  authClient: Client
): Layer.Layer<
  ReadAccountSettings | SwitchAccountSession | RemoveAccountSession
> {
  return Layer.mergeAll(
    ReadAccountSettings.toLayer(() => readAccountSettings(authClient)),
    SwitchAccountSession.toLayer(({ sessionId }) =>
      mutate(authClient, { action: "switch", sessionId })
    ),
    RemoveAccountSession.toLayer(({ sessionId }) =>
      mutate(authClient, { action: "remove", sessionId })
    )
  )
}
