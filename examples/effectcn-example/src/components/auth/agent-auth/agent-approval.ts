import {
  agentAuthPlugin,
  type AgentAuthPluginOptions
} from "@better-auth-ui/core/plugins/agent-auth"
import { AuthSettings } from "@better-auth-ui/effect-ui"
import { Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import { mountApproval } from "./approval/card"

export function makeAgentApproval(
  options: AgentAuthPluginOptions | ReturnType<typeof agentAuthPlugin>
) {
  const plugin = "id" in options ? options : agentAuthPlugin(options)
  const Observe = Mount.make(
    "ObserveAgentApproval",
    { args: { signInPath: Schema.String } },
    (root: HTMLElement, { signInPath }) =>
      Effect.gen(function* () {
        const { authClient } = yield* AuthSettings
        yield* Effect.acquireRelease(
          Effect.sync(() =>
            mountApproval(root, {
              plugin,
              signInPath,
              readSession: async (signal) => {
                const { error, data } = await authClient.getSession({
                  query: { disableCookieCache: true, disableRefresh: true },
                  fetchOptions: { signal, cache: "no-store", redirect: "error" }
                })
                if (error) throw new Error("Session unavailable")
                if (!data) return null
                if (!data.user.id || data.session.userId !== data.user.id)
                  throw new Error("Unconfirmed session")
                return {
                  id: data.user.id,
                  label: data.user.name || data.user.email
                }
              }
            })
          ),
          (dispose) => Effect.sync(dispose)
        )
        return yield* Effect.never
      }).pipe(Effect.scoped)
  )
  return Html.component({
    name: "AgentApproval",
    model: Schema.Null,
    message: Schema.Never,
    props: Schema.Struct({
      signInPath: Schema.optionalKey(Schema.String),
      className: Schema.optionalKey(Schema.String)
    }),
    restore: false
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      h.div
        .class(h.props.className ?? "w-full max-w-lg")
        .onMount(Observe({ signInPath: h.props.signInPath ?? "/auth/sign-in" }))
  })
}
