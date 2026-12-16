import { twoFactorLocalization } from "@better-auth-ui/core/plugins/two-factor"
import { twoFactorPlugin, TwoFactorMethods } from "@better-auth-ui/effect-ui"
import { Context, Effect, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import { fixtureTwoFactorPath, isRecord } from "./contract"
import { Action, actionLabel, ManageTwoFactor } from "./dialog"

const statusFields = {
  enabled: Schema.Boolean,
  passwordRequired: Schema.Boolean,
  deliveredCodeEnrollment: Schema.Boolean
}
const Status = Schema.Union([
  Schema.Struct(statusFields),
  Schema.Literals(["enabled", "disabled", "unavailable"])
])
const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Ready: statusFields,
  Unavailable: {},
  Managing: { ...statusFields, action: Action }
})
const Message = UiSchema.TaggedEnum({
  SettledStatus: { status: Status },
  RetriedStatus: {},
  OpenedDialog: { action: Action },
  DismissedDialog: {}
})

const Def = Html.component({
  name: "TwoFactorSettings",
  props: Schema.Struct({
    enrollmentMethods: Schema.optionalKey(TwoFactorMethods),
    allowPasswordless: Schema.optionalKey(Schema.Boolean),
    backupCodes: Schema.optionalKey(Schema.Boolean),
    localization: Schema.optionalKey(twoFactorPlugin.Localization)
  }),
  model: Phase,
  message: Message,
  restore: false
})

export const TwoFactorStatus = Context.Reference<
  Effect.Effect<typeof Status.Type>
>("effectcn/TwoFactorStatus", {
  defaultValue: () =>
    Effect.tryPromise({
      try: async (signal): Promise<typeof Status.Type> => {
        const response = await fetch(`${fixtureTwoFactorPath}/status`, {
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal
        })
        if (!response.ok) {
          await response.body?.cancel()
          return "unavailable"
        }
        const body: unknown = await response.json()
        if (!isRecord(body) || typeof body["enabled"] !== "boolean")
          return "unavailable"
        return {
          enabled: body["enabled"],
          passwordRequired: body["passwordRequired"] !== false,
          deliveredCodeEnrollment: body["deliveredCodeEnrollment"] === true
        }
      },
      catch: () => undefined
    }).pipe(Effect.orElseSucceed(() => "unavailable" as const))
})

const ReadStatus = Command.make(
  "ReadTwoFactorSettingsStatus",
  { args: {} },
  () => Effect.flatten(TwoFactorStatus)
)
const readStatus = ReadStatus.make().pipe(
  Command.map((status) => Message.SettledStatus({ status }))
)
const init = Def.init(($) => $.set(Phase.Loading()).run(readStatus))
const update = Def.update({
  SettledStatus: ($, { status }) => {
    if (!Phase.is("Loading")($.model)) return $
    return $.set(
      status === "unavailable"
        ? Phase.Unavailable()
        : Phase.Ready(
            typeof status === "string"
              ? {
                  enabled: status === "enabled",
                  passwordRequired: true,
                  deliveredCodeEnrollment: false
                }
              : status
          )
    )
  },
  RetriedStatus: ($) =>
    Phase.is("Unavailable")($.model)
      ? $.set(Phase.Loading()).run(readStatus)
      : $,
  OpenedDialog: ($, { action }) => {
    if (
      !Phase.is("Ready")($.model) ||
      (action === "generate-backup-codes" && $.props.backupCodes === false) ||
      $.model.enabled === (action === "enable")
    )
      return $
    return $.set(
      Phase.Managing({
        enabled: $.model.enabled,
        passwordRequired: $.model.passwordRequired,
        deliveredCodeEnrollment: $.model.deliveredCodeEnrollment,
        action
      })
    )
  },
  DismissedDialog: ($) =>
    Phase.is("Managing")($.model) ? $.set(Phase.Loading()).run(readStatus) : $
})

const actionButton = Def.fragment(
  (h, action: typeof Action.Type, disabled: boolean) =>
    h.button
      .attr("type", "button")
      .class(
        buttonVariants({
          variant:
            action === "disable"
              ? "destructive"
              : action === "enable"
                ? "default"
                : "outline",
          size: "sm",
          class:
            "bg-clip-padding rounded-[min(var(--radius-md),12px)] text-[0.8rem] leading-[1.42857] disabled:opacity-50"
        })
      )
      .disabled(disabled)
      .on("click", Message.OpenedDialog({ action }))
      .children(actionLabel(action, h.props.localization))
)

const managementDialog = Def.fragment(
  (h, phase: typeof Phase.cases.Managing.Type) =>
    h.dialog
      .modal(true)
      .attr("aria-labelledby", h.id("dialog-title"))
      .class(
        "fixed inset-0 m-auto max-h-[90vh] w-[min(28rem,calc(100%-2rem))] overflow-auto rounded-xl border bg-card p-5 text-card-foreground shadow-xl backdrop:bg-black/50"
      )
      .onMount(
        ManageTwoFactor({
          action: phase.action,
          passwordRequired:
            !h.props.allowPasswordless || phase.passwordRequired,
          ...(phase.deliveredCodeEnrollment &&
            h.props.enrollmentMethods && {
              enrollmentMethods: h.props.enrollmentMethods
            }),
          ...(h.props.localization && { localization: h.props.localization })
        }).pipe(Mount.map(() => Message.DismissedDialog()))
      )
      .children(
        h.h3
          .id(h.id("dialog-title"))
          .class("mb-4 font-semibold")
          .children(actionLabel(phase.action, h.props.localization)),
        h.div.attr("data-two-factor-body", "").class("grid gap-4")
      )
)

const disabledCard = Def.fragment((h, managing: boolean) => {
  const copy = { ...twoFactorLocalization, ...h.props.localization }
  return card(h)
    .class("pt-0 pb-0")
    .children(
      cardContent(h)
        .class(
          "flex flex-col items-center gap-4 py-6 pr-6 pl-6 text-center text-balance"
        )
        .children(
          h.div.class("flex max-w-sm flex-col items-center gap-2").children(
            h.span
              .class(
                "mb-2 flex size-8 items-center justify-center rounded-lg bg-muted text-foreground"
              )
              .children(
                h.svg
                  .class("size-4")
                  .attrs({
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    "stroke-width": "2",
                    "stroke-linecap": "round",
                    "stroke-linejoin": "round",
                    "aria-hidden": "true"
                  })
                  .children(
                    h.path.attr(
                      "d",
                      "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"
                    ),
                    h.path.attr("d", "m9 12 2 2 4-4")
                  )
              ),
            h.p
              .class("font-heading text-sm font-medium tracking-tight")
              .children(copy.twoFactorDisabled),
            h.p
              .class("text-sm/relaxed text-muted-foreground")
              .children(copy.twoFactorDescription)
          ),
          actionButton(h, "enable", managing)
        )
    )
})

const cardBody = Def.fragment((h, phase: typeof Phase.Type) => {
  if (Phase.is("Loading")(phase))
    return h.p
      .attr("role", "status")
      .children("Checking two-factor authentication…")
  if (Phase.is("Unavailable")(phase))
    return h.div.class("grid gap-3").children(
      h.p
        .attr("role", "alert")
        .children("Could not check two-factor authentication."),
      h.button
        .attr("type", "button")
        .class(
          buttonVariants({ variant: "outline", size: "sm" }),
          "justify-self-start"
        )
        .on("click", Message.RetriedStatus())
        .children("Try again")
    )
  const copy = { ...twoFactorLocalization, ...h.props.localization }
  return h.div
    .class("flex flex-col items-start gap-4")
    .children(
      h.p.class("text-sm font-medium").children(copy.twoFactorEnabled),
      h.p
        .class("text-sm text-muted-foreground")
        .children(copy.twoFactorDescription),
      h.props.backupCodes !== false &&
        actionButton(h, "generate-backup-codes", Phase.is("Managing")(phase))
    )
})

const view = Def.view((h, phase) => {
  const resolved = Phase.is("Ready")(phase) || Phase.is("Managing")(phase)
  const enabled = resolved && phase.enabled
  return h.section
    .attr("aria-labelledby", h.id("title"))
    .class("flex w-full flex-col gap-3")
    .children(
      h.div.class("flex items-end justify-between gap-3").children(
        h.h2
          .id(h.id("title"))
          .class("truncate text-sm font-semibold")
          .children(
            h.props.localization?.twoFactor ?? twoFactorLocalization.twoFactor
          ),
        actionButton(
          h,
          enabled ? "disable" : "enable",
          !Phase.is("Ready")(phase)
        )
      ),
      resolved && !enabled
        ? disabledCard(h, Phase.is("Managing")(phase))
        : card(h).children(cardContent(h).children(cardBody(h, phase))),
      Phase.is("Managing")(phase) && managementDialog(h, phase)
    )
})

export const TwoFactorSettings = Def.make({ init, update, view })
