import { lastLoginMethodPlugin } from "@better-auth-ui/core/plugins/last-login-method"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Effect, Option, Schema, Stream } from "effect"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const StoredMethod = Schema.Struct({
  method: Schema.String,
  localization: Schema.Struct({
    lastUsed: Schema.String,
    lastUsedShort: Schema.String
  })
})

const Message = UiSchema.TaggedEnum({ ReadMethod: { stored: StoredMethod } })

// Better Auth's proxy also returns a callable for unknown endpoints.
// Only invoke the concrete synchronous client action, never a fallback route.
function isClientAction(value: unknown): value is () => unknown {
  return typeof value === "function" && typeof value.name === "string"
}

const readMethod = Effect.gen(function* () {
  const maybeSettings = yield* Effect.serviceOption(AuthSettings)
  if (Option.isNone(maybeSettings)) return Option.none()
  const { plugins, authClient } = maybeSettings.value
  const maybePlugin = Array.findFirst(
    plugins,
    (plugin) => plugin.id === lastLoginMethodPlugin.id
  )
  if (Option.isNone(maybePlugin)) return Option.none()

  const read: unknown = Reflect.get(authClient, "getLastUsedLoginMethod")
  if (!isClientAction(read)) {
    return Option.none()
  }

  const method: unknown = read()
  if (typeof method !== "string" || !method) return Option.none()

  return Schema.decodeUnknownOption(StoredMethod)({
    method,
    localization: maybePlugin.value.localization
  })
}).pipe(Effect.catchCause(() => Effect.succeed(Option.none())))

export const LastUsedBadge = Html.component({
  name: "LastUsedBadge",
  props: Schema.Struct({
    method: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
    compact: Schema.optionalKey(Schema.Boolean),
    floating: Schema.optionalKey(Schema.Boolean)
  }),
  model: Schema.Option(StoredMethod),
  message: Message,
  restore: false
}).make({
  init: () => Option.none(),
  subscriptions: () => [
    Subscription.make(
      "last-used",
      Stream.fromEffect(readMethod).pipe(
        Stream.filter(Option.isSome),
        Stream.map(({ value }) => Message.ReadMethod({ stored: value }))
      )
    )
  ],
  update: { ReadMethod: ($, { stored }) => $.set(Option.some(stored)) },
  view: (h, maybeStored) => {
    const { method, compact, floating } = h.props
    const methods = typeof method === "string" ? [method] : method
    if (
      Option.isNone(maybeStored) ||
      !Array.contains(methods, maybeStored.value.method)
    ) {
      return h.span.attr("hidden", "")
    }

    const { lastUsed, lastUsedShort } = maybeStored.value.localization
    return h.span
      .attr("data-slot", "last-used-badge")
      .class(
        "inline-flex h-5 w-fit shrink-0 items-center justify-center rounded-4xl border border-transparent bg-secondary px-2 py-0.5 text-xs font-medium whitespace-nowrap text-secondary-foreground",
        floating &&
          "pointer-events-none absolute top-0 right-0 z-10 translate-x-1/4 -translate-y-1/2 shadow-sm"
      )
      .children(compact || floating ? lastUsedShort : lastUsed)
  }
})
