import { isImpersonatingSession } from "@better-auth-ui/core/plugins/admin"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

import {
  ThemeValue,
  UserButtonPropsSchema,
  UserButtonWithMenuItem
} from "../user/user-button"

const Outcome = Schema.Literals(["restored", "unconfirmed"])

export class RestoreAdminSession extends Command.Service<RestoreAdminSession>()(
  "admin/RestoreAdminSession",
  { args: {}, success: Outcome }
) {}

const isSession = Schema.is(
  Schema.Struct({
    session: Schema.Struct({ userId: Schema.NonEmptyString }),
    user: Schema.Struct({ id: Schema.NonEmptyString })
  })
)

type StopClient = {
  admin: {
    stopImpersonating: (options: {
      fetchOptions: { signal: AbortSignal; throw: false; retry: 0 }
    }) => Promise<{ data: unknown; error: unknown }>
  }
}

export function stopImpersonatingLayer(client: StopClient) {
  return RestoreAdminSession.toLayer(() =>
    Effect.tryPromise(async (signal): Promise<typeof Outcome.Type> => {
      const { data, error } = await client.admin.stopImpersonating({
        fetchOptions: { signal, throw: false, retry: 0 }
      })
      signal.throwIfAborted()
      return error === null &&
        isSession(data) &&
        data.user.id === data.session.userId &&
        !isImpersonatingSession(data)
        ? "restored"
        : "unconfirmed"
    }).pipe(Effect.orElseSucceed(() => "unconfirmed" as const))
  )
}

const Message = UiSchema.TaggedEnum({
  ChangedTheme: { theme: ThemeValue },
  ClickedStop: {},
  SettledStop: { outcome: Outcome }
})
const Event = UiSchema.TaggedEnum({
  StoppedImpersonating: {},
  ThemeChanged: { theme: ThemeValue }
})

const unconfirmed = "Could not confirm the restored session."

export const StopImpersonating = Html.component({
  name: "StopImpersonating",
  props: Schema.Struct({
    label: Schema.String,
    userButton: Schema.optionalKey(UserButtonPropsSchema)
  }),
  model: Schema.Struct({
    phase: Schema.Literals(["ready", "pending", "restored", "unconfirmed"])
  }),
  message: Message,
  events: Event,
  restore: false
}).make({
  init: ($) => $.set({ phase: "ready" }),
  update: {
    ChangedTheme: ($, { theme }) => $.emit(Event.ThemeChanged({ theme })),

    ClickedStop: ($) => {
      if ($.model.phase === "pending" || $.model.phase === "restored")
        return $.model

      return $.evolve({ phase: "pending" }).run(
        RestoreAdminSession.make().pipe(
          Command.map((outcome) => Message.SettledStop({ outcome }))
        )
      )
    },

    SettledStop: ($, { outcome }) => {
      if ($.model.phase !== "pending") return $.model

      const next = $.evolve({ phase: outcome })
      return outcome === "restored"
        ? next.emit(Event.StoppedImpersonating())
        : next
    }
  },
  view: (h, { phase }) => {
    if (h.props.userButton) {
      return UserButtonWithMenuItem(h, {
        props: {
          ...h.props.userButton,
          ...(phase !== "restored" && {
            menuItem: {
              label: h.props.label,
              disabled: phase === "pending",
              ...(phase === "unconfirmed" && { error: unconfirmed })
            }
          })
        },
        onEmit: {
          PickedMenuItem: () => Message.ClickedStop(),
          ThemeChanged: ({ theme }) => Message.ChangedTheme({ theme })
        }
      })
    }

    return h.div.children(
      phase !== "restored" &&
        h.button
          .attrs({
            type: "button",
            role: "menuitem",
            "aria-busy": phase === "pending" ? "true" : undefined
          })
          .disabled(phase === "pending")
          .class(
            "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent focus-visible:bg-accent"
          )
          .on("click", Message.ClickedStop())
          .children(h.props.label),
      phase === "unconfirmed" &&
        h.p
          .attr("role", "alert")
          .class("text-sm text-destructive")
          .children(unconfirmed)
    )
  }
})
