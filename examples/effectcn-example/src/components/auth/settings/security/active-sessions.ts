import { Array, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AlertDialog, type AlertDialogParts, DialogEvents } from "effect/ui/kit"
import { Button, buttonVariants } from "#ui/button"
import { card, cardContent } from "../../../ui/card"
import {
  ReadSecuritySessions,
  RevokeSecuritySession,
  RevokeSecuritySessions,
  SecurityMutationResult,
  type SecuritySession,
  SecuritySessionsResult,
  SessionScope
} from "./commands"
import { sessionProps } from "./configuration"
import {
  authCopy,
  dialogBackdropClass,
  dialogClass,
  dialogViewportClass,
  feedback,
  heading,
  icon,
  reauthenticate,
  retry,
  rowClass,
  rowTitleClass,
  rowDescriptionClass,
  outlineAction,
  smallAction,
  itemMediaClass,
  rowSkeleton,
  settingsCopy
} from "./presentation"

export type ActiveSessionsProps = typeof sessionProps.Type
export const ActiveSessionsEvent = UiSchema.TaggedEnum({ SignedOut: {} })

type Scope = typeof SessionScope.Type
const Operation = UiSchema.TaggedEnum({
  Ready: {},
  Confirming: { scope: SessionScope },
  Revoking: { id: Schema.String },
  RevokingBulk: { scope: SessionScope },
  RefreshingOthers: {},
  SignedOut: {}
})

const Message = UiSchema.TaggedEnum({
  SettledRead: { result: SecuritySessionsResult },
  RetriedRead: {},
  RequestedRevoke: { id: Schema.String },
  OpenedConfirmation: { scope: SessionScope },
  DismissedConfirmation: {},
  ConfirmedRevoke: {},
  SettledRevoke: { result: SecurityMutationResult }
})

const Model = Schema.Struct({
  readResult: Schema.NullOr(SecuritySessionsResult),
  operation: Operation,
  error: Schema.String,
  status: Schema.String,
  restoreEverywhere: Schema.Boolean
})

const Def = Html.component({
  name: "ActiveSessions",
  props: sessionProps,
  model: Model,
  message: Message,
  events: ActiveSessionsEvent,
  restore: false
})

const read = () =>
  ReadSecuritySessions.make().pipe(
    Command.map((result) => Message.SettledRead({ result }))
  )
const settle = (result: typeof SecurityMutationResult.Type) =>
  Message.SettledRevoke({ result })
const bulkLabel = (scope: Scope) =>
  scope === "all"
    ? settingsCopy.signOutEverywhere
    : settingsCopy.signOutOtherDevices
const bulkDescription = (scope: Scope) =>
  scope === "all"
    ? settingsCopy.signOutEverywhereDescription
    : settingsCopy.signOutOtherDevicesDescription
const busy = (operation: typeof Operation.Type) =>
  Operation.is("Revoking")(operation) ||
  Operation.is("RevokingBulk")(operation) ||
  Operation.is("RefreshingOthers")(operation)

const destructiveAction = `${smallAction} bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-3 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40`

const currentAction = Def.fragment((h) =>
  h.props.signOutHref
    ? h.a
        .attr("href", h.props.signOutHref)
        .class(
          buttonVariants({
            variant: "outline",
            size: "sm",
            class: outlineAction
          })
        )
        .children(icon(h, "signOut"), authCopy.signOut)
    : Button(h, {
        variant: "outline",
        size: "sm",
        class: outlineAction,
        props: { type: "button", disabled: true }
      }).children(icon(h, "signOut"), authCopy.signOut)
)

const sessionRow = Def.fragment(
  (
    h,
    session: typeof SecuritySession.Type,
    operation: typeof Operation.Type
  ) => {
    const { id, current, browser, os, mobile, createdLabel } = session
    return h.li
      .key(id)
      .class(rowClass)
      .children(
        h.div
          .class(itemMediaClass, !current && "translate-y-0.5 self-start")
          .children(icon(h, mobile ? "smartphone" : "monitor")),
        h.div
          .class("flex flex-1 flex-col gap-1")
          .children(
            h.p
              .class(rowTitleClass)
              .children(browser || "Unknown Browser", os && `, ${os}`),
            current
              ? h.span
                  .class(
                    "inline-flex h-5 w-fit items-center rounded-4xl border border-transparent bg-secondary whitespace-nowrap px-2 py-0.5 text-xs font-medium text-secondary-foreground"
                  )
                  .children(settingsCopy.currentSession)
              : h.p
                  .class(rowDescriptionClass, "capitalize")
                  .children(createdLabel)
          ),
        current
          ? currentAction(h)
          : Button(h, {
              variant: "outline",
              size: "sm",
              class: outlineAction,
              props: {
                type: "button",
                disabled: !Operation.is("Ready")(operation)
              },
              loading:
                Operation.is("Revoking")(operation) && operation.id === id,
              onPress: Message.RequestedRevoke({ id })
            })
              .attr("aria-label", settingsCopy.revokeSession)
              .children(icon(h, "close"), settingsCopy.revoke)
      )
  }
)

const sessionList = Def.fragment(
  (
    h,
    sessions: readonly (typeof SecuritySession.Type)[],
    operation: typeof Operation.Type
  ) => {
    const current = Array.filter(sessions, (session) => session.current)
    const remote = Array.filter(sessions, (session) => !session.current)
    return h.ul
      .class("m-0 flex list-none flex-col divide-y p-0")
      .children(
        ...Array.map([...current, ...remote], (session) =>
          sessionRow(h, session, operation)
        )
      )
  }
)

const bulkButtons = Def.fragment(
  (
    h,
    { operation, readResult, restoreEverywhere }: typeof Model.Type,
    dialog: AlertDialogParts
  ) => {
    const everywhere = Button(h, {
      variant: "destructive",
      size: "sm",
      class: destructiveAction,
      props: { type: "button", disabled: busy(operation) },
      onPress: Message.OpenedConfirmation({ scope: "all" })
    })
      .attr("id", h.id("bulk", "all"))
      .children(settingsCopy.signOutEverywhere)
    const hasOtherSessions =
      SecuritySessionsResult.is("Loaded")(readResult) &&
      Array.some(readResult.sessions, (session) => !session.current)
    return h.div
      .class("flex flex-wrap justify-end gap-2 border-t p-4")
      .children(
        Button(h, {
          variant: "outline",
          size: "sm",
          class: outlineAction,
          props: {
            type: "button",
            disabled: !hasOtherSessions || busy(operation)
          },
          onPress: Message.OpenedConfirmation({ scope: "other" })
        })
          .attr("id", h.id("bulk", "other"))
          .children(settingsCopy.signOutOtherDevices),
        restoreEverywhere ? dialog.finalFocus(everywhere) : everywhere
      )
  }
)

const sessionPanel = Def.fragment((h, model: typeof Model.Type) => {
  const { operation, error, readResult, status } = model
  const refreshing = Operation.is("RefreshingOthers")(operation)
  const open =
    refreshing ||
    Operation.is("Confirming")(operation) ||
    Operation.is("RevokingBulk")(operation)
  const scope = "scope" in operation ? operation.scope : "other"
  const label = bulkLabel(scope)
  const pending = refreshing || Operation.is("RevokingBulk")(operation)
  return AlertDialog(h, {
    props: { open, triggerId: h.id("bulk", scope) },
    onEmit: (event) =>
      DialogEvents.is("RequestedClose")(event)
        ? Message.DismissedConfirmation()
        : undefined,
    view: (dialog) =>
      h.div.children(
        heading(h, settingsCopy.activeSessions),
        card(h)
          .class("gap-y-0 pt-0 pb-0", h.props.className)
          .children(
            cardContent(h)
              .class("pr-0 pl-0")
              .children(content(h, readResult, operation)),
            SecuritySessionsResult.is("Loaded")(readResult) &&
              bulkButtons(h, model, dialog),
            error &&
              !Operation.is("Confirming")(operation) &&
              feedback(h, "alert", error),
            status && feedback(h, "status", status)
          ),
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class(dialogBackdropClass)),
          dialog.viewport(h.div.class(dialogViewportClass)).children(
            dialog.popup(h.div.class(dialogClass)).children(
              h.div
                .class("grid gap-2")
                .children(
                  h.div
                    .class(
                      "flex size-9 items-center justify-center rounded-lg bg-destructive/10 text-destructive"
                    )
                    .children(icon(h, "signOut")),
                  dialog.title(h.h3.class("font-semibold")).children(label),
                  dialog
                    .description(h.p.class("text-sm text-muted-foreground"))
                    .children(bulkDescription(scope))
                ),
              error && feedback(h, "alert", error),
              h.div.class("flex justify-end gap-2").children(
                dialog
                  .initialFocus(
                    Button(h, {
                      size: "sm",
                      variant: "outline",
                      class: outlineAction,
                      props: { type: "button", disabled: pending },
                      onPress: Message.DismissedConfirmation()
                    })
                  )
                  .children(settingsCopy.cancel),
                Button(h, {
                  size: "sm",
                  variant: scope === "all" ? "destructive" : "default",
                  class: scope === "all" ? destructiveAction : outlineAction,
                  loading: pending,
                  props: { type: "button" },
                  onPress: Message.ConfirmedRevoke()
                })
                  .attr("aria-label", `Confirm ${label.toLowerCase()}`)
                  .children(label)
              )
            )
          )
        )
      )
  })
})

const content = Def.fragment(
  (
    h,
    result: typeof SecuritySessionsResult.Type | null,
    operation: typeof Operation.Type
  ) => {
    if (Operation.is("SignedOut")(operation)) return undefined
    if (result === null)
      return h.div.attr("aria-busy", "true").children(rowSkeleton(h, "session"))
    return SecuritySessionsResult.match(result, {
      ReauthenticationRequired: () =>
        h.div
          .class("p-4")
          .children(reauthenticate(h, h.props.reauthenticateHref)),
      Unavailable: () =>
        h.div
          .class("grid justify-items-start gap-2 p-4")
          .children(
            feedback(h, "alert", "Could not load active sessions."),
            retry(h, Message.RetriedRead())
          ),
      Loaded: ({ sessions }) => sessionList(h, sessions, operation)
    })
  }
)

const init = Def.init(($) =>
  $.set({
    readResult: null,
    operation: Operation.Ready(),
    error: "",
    status: "",
    restoreEverywhere: false
  }).run(read())
)

const update = Def.update({
  SettledRead: ($, { result }) =>
    Operation.is("RefreshingOthers")($.model.operation)
      ? $.evolve({
          readResult: result,
          operation: Operation.Ready(),
          status: settingsCopy.signOutOtherDevicesSuccess,
          restoreEverywhere: SecuritySessionsResult.is("Loaded")(result)
        })
      : $.evolve({ readResult: result }),

  RetriedRead: ($) =>
    SecuritySessionsResult.is("Unavailable")($.model.readResult)
      ? $.evolve({ readResult: null, error: "", status: "" }).run(read())
      : $.model,

  RequestedRevoke: ($, { id }) => {
    const { readResult, operation } = $.model
    if (
      !SecuritySessionsResult.is("Loaded")(readResult) ||
      !Operation.is("Ready")(operation) ||
      !Array.some(
        readResult.sessions,
        (session) => !session.current && session.id === id
      )
    )
      return $.model
    return $.evolve({
      operation: Operation.Revoking({ id }),
      error: "",
      status: ""
    }).run(
      RevokeSecuritySession.make({ id }).pipe(
        Command.map((result) => settle(result))
      )
    )
  },

  OpenedConfirmation: ($, { scope }) => {
    const { readResult, operation } = $.model
    if (
      !SecuritySessionsResult.is("Loaded")(readResult) ||
      !Operation.is("Ready")(operation) ||
      (scope === "other" &&
        !Array.some(readResult.sessions, (session) => !session.current))
    )
      return $.model
    return $.evolve({
      operation: Operation.Confirming({ scope }),
      error: "",
      status: "",
      restoreEverywhere: false
    })
  },

  DismissedConfirmation: ($) =>
    Operation.is("Confirming")($.model.operation)
      ? $.evolve({ operation: Operation.Ready(), error: "" })
      : $.model,

  ConfirmedRevoke: ($) => {
    const { operation } = $.model
    if (!Operation.is("Confirming")(operation)) return $.model
    return $.evolve({
      operation: Operation.RevokingBulk({ scope: operation.scope }),
      error: ""
    }).run(
      RevokeSecuritySessions.make({ scope: operation.scope }).pipe(
        Command.map((result) => settle(result))
      )
    )
  },

  SettledRevoke: ($, { result }) => {
    const { operation } = $.model
    if (
      !Operation.is("Revoking")(operation) &&
      !Operation.is("RevokingBulk")(operation)
    )
      return $.model
    if (result === "reauthentication-required")
      return $.evolve({
        operation: Operation.Ready(),
        readResult: SecuritySessionsResult.ReauthenticationRequired()
      })
    if (result === "unconfirmed")
      return $.evolve({
        operation: Operation.is("Revoking")(operation)
          ? Operation.Ready()
          : Operation.Confirming({ scope: operation.scope }),
        error: "Could not revoke the session. Try again."
      })
    if (Operation.is("RevokingBulk")(operation) && operation.scope === "all") {
      return $.evolve({
        readResult: null,
        operation: Operation.SignedOut()
      }).emit(ActiveSessionsEvent.SignedOut())
    }
    if (Operation.is("RevokingBulk")(operation)) {
      // Keep the dialog open until the refreshed fallback control is available.
      return $.evolve({ operation: Operation.RefreshingOthers() }).run(read())
    }
    return $.evolve({
      operation: Operation.Ready(),
      readResult: null,
      status: settingsCopy.revokeSessionSuccess
    }).run(read())
  }
})

const view = Def.view((h, model) => sessionPanel(h, model))

export const ActiveSessions = Def.make({ init, update, view })
