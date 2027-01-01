import { defaultAuthLocale, type Localization } from "@better-auth-ui/core"
import type { agentAuthPlugin } from "@better-auth-ui/core/plugins/agent-auth"
import { Array, Effect, Schema } from "effect"
import { Command } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import {
  Def,
  Message,
  Phase,
  grantRow,
  grantsProps,
  cancelRef,
  confirmRef
} from "./grants/definition"
import { makeGrantsView } from "./grants/view"

export function makeAgentAuthorizations(
  plugin: ReturnType<typeof agentAuthPlugin>,
  locale: Localization = defaultAuthLocale.localization
) {
  const list = Command.make("ListAgentAuthorizations", { args: {} }, () =>
    Effect.tryPromise((signal) => plugin.adapter.listAgents(signal)).pipe(
      Effect.map((rows) =>
        Message.LoadedAgents({ agents: Array.map(rows, grantRow) })
      ),
      Effect.orElseSucceed(() => Message.FailedList())
    )
  )
  const revoke = Command.make(
    "RevokeAgentGrant",
    { args: { agentId: Schema.String, capability: Schema.String } },
    ({ agentId, capability }) =>
      Effect.tryPromise(() =>
        plugin.adapter.revoke(agentId, [capability])
      ).pipe(
        Effect.as(Message.RevokedGrant()),
        Effect.orElseSucceed(() => Message.FailedRevoke())
      )
  )
  const SessionAgentGrants = Def.make({
    init: ($) => {
      const pending = $.set({ phase: Phase.Loading(), agents: [] })
      return $.props.userId ? pending.run(list.make({})) : pending
    },
    update: {
      LoadedAgents: ($, { agents }) =>
        $.evolve({ phase: Phase.Ready(), agents }),

      FailedList: ($) => $.evolve({ phase: Phase.ListFailed() }),

      SelectedGrant: ($, { agentId, capability }) => {
        if (
          !Phase.is("Ready")($.model.phase) ||
          !Array.some(
            $.model.agents,
            (agent) =>
              agent.id === agentId &&
              Array.some(
                agent.grants,
                (grant) =>
                  grant.status === "active" && grant.capability === capability
              )
          )
        ) {
          return $
        }
        return $.evolve({
          phase: Phase.Confirming({ agentId, capability, failed: false })
        })
      },

      WrappedDialogTab: ($, { reverse }) =>
        $.run(
          HtmlCommand.focus(
            reverse || Phase.is("Revoking")($.model.phase)
              ? confirmRef
              : cancelRef,
            () => Message.FocusedDialogButton()
          )
        ),

      FocusedDialogButton: ($) => $,

      CancelledRevoke: ($) =>
        Phase.is("Confirming")($.model.phase)
          ? $.evolve({ phase: Phase.Ready() })
          : $,

      ConfirmedRevoke: ($) => {
        const phase = $.model.phase
        if (!Phase.is("Confirming")(phase)) {
          return $
        }
        const target = { agentId: phase.agentId, capability: phase.capability }
        return $.evolve({ phase: Phase.Revoking(target) }).run(
          revoke.make(target)
        )
      },

      RevokedGrant: ($) =>
        $.evolve({ phase: Phase.Loading(), agents: [] }).run(list.make({})),

      FailedRevoke: ($) => {
        const phase = $.model.phase
        if (!Phase.is("Revoking")(phase)) {
          return $
        }
        return $.evolve({
          phase: Phase.Confirming({
            agentId: phase.agentId,
            capability: phase.capability,
            failed: true
          })
        })
      }
    },
    view: makeGrantsView(plugin.localization, locale)
  })

  return Html.component({
    name: "AgentAuthorizations",
    props: grantsProps,
    model: Schema.Null,
    message: Schema.Never,
    restore: false
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      SessionAgentGrants(h, {
        key: h.props.userId ? `owner:${h.props.userId}` : "unconfirmed",
        props: h.props
      })
  })
}
