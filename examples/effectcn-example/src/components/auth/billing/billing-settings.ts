import { Array, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { evolve } from "effect/ui/UiStruct"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import { card, cardContent, cardHeader, cardTitle } from "../../ui/card"
import type { BillingOptions } from "../billing-plugin"
import {
  Action,
  billingCommands,
  Snapshot,
  type BillingSnapshot
} from "./commands"

const Mode = UiSchema.TaggedEnum({
  Idle: {},
  Confirming: { action: Action },
  Submitting: {},
  Failed: {}
})
const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Unavailable: {},
  Ready: { data: Snapshot, seats: Schema.String, mode: Mode }
})
const Message = UiSchema.TaggedEnum({
  LoadedBilling: { maybeData: Schema.Option(Snapshot) },
  PressedRetry: {},
  SelectedAction: { action: Action },
  ConfirmedAction: {},
  DismissedAction: {},
  ChangedSeats: { value: Schema.String },
  SettledAction: { success: Schema.Boolean }
})
const Def = Html.component({
  name: "BillingSettings",
  model: Phase,
  message: Message,
  props: Schema.Struct({ className: Schema.optionalKey(Schema.String) }),
  restore: false
})

function money(amount: number, currency: string) {
  const formatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency
  })
  return formatter.format(
    amount / 10 ** (formatter.resolvedOptions().maximumFractionDigits ?? 2)
  )
}

export function makeBillingSettings(options: BillingOptions) {
  const {
    localization: copy,
    adapter: { supports }
  } = options.plugin
  const commands = billingCommands(options)
  const read = () =>
    commands.read
      .make()
      .pipe(Command.map((maybeData) => Message.LoadedBilling({ maybeData })))
  const submit = (action: typeof Action.Type) =>
    commands.submit
      .make({ action })
      .pipe(Command.map((success) => Message.SettledAction({ success })))
  const interval = {
    month: copy.perMonth,
    year: copy.perYear,
    "one-time": copy.oneTime
  }
  const control = Def.fragment(
    (h, label: string, message: typeof Message.Type, disabled?: boolean) =>
      Button(h, {
        props: { type: "button", disabled: disabled ?? false },
        variant: "outline",
        onPress: message
      }).children(label)
  )
  const plans = Def.fragment((h, data: BillingSnapshot, busy: boolean) =>
    h.section.class("grid gap-3").children(
      h3(h, copy.plans),
      ...Array.map(data.plans, (plan) => {
        const current = data.subscription?.planId === plan.id
        return h.article.class("grid gap-2 rounded-lg border p-4").children(
          h.h4
            .class("font-semibold")
            .children(plan.name, plan.highlighted && ` · ${copy.popular}`),
          plan.description && h.p.children(plan.description),
          ...Array.map(plan.features ?? [], (feature) => h.p.children(feature)),
          ...Array.map(plan.prices, (price) => {
            const label = current ? copy.currentPlan : copy.choosePlan
            return control(
              h,
              `${label} · ${plan.name} · ${money(price.amount, price.currency)} ${interval[price.interval]}`,
              Message.SelectedAction({
                action: Action.Checkout({
                  planId: plan.id,
                  priceId: price.id,
                  ...(plan.seatBased && { seats: 1 })
                })
              }),
              busy || current
            )
          })
        )
      })
    )
  )
  const h3 = Def.fragment((h, label: string) =>
    h.h3.class("font-medium").children(label)
  )
  const usage = Def.fragment(
    (h, data: BillingSnapshot) =>
      Array.isReadonlyArrayNonEmpty(data.usage) &&
      h.section.class("grid gap-2").children(
        h3(h, copy.usage),
        ...Array.map(data.usage, (item) =>
          h.div.class("grid gap-1").children(
            h.span.children(item.label),
            h.span.children(
              `${item.used} / ${item.limit ?? copy.unlimited} ${item.unit ?? ""}`
            ),
            item.limit !== undefined &&
              item.limit > 0 &&
              h.progress.attrs({
                "aria-label": item.label,
                max: String(item.limit),
                value: String(item.used)
              })
          )
        )
      )
  )
  const subscription = Def.fragment(
    (h, data: BillingSnapshot, seats: string, busy: boolean) => {
      const sub = data.subscription
      if (!sub) {
        return h.p.children(copy.noSubscription)
      }
      const ending = sub.cancelAtPeriodEnd === true
      const available = ending ? supports.restore : supports.cancel
      const subscriptionId = sub.id
      const count = Number(seats)
      const valid = Number.isSafeInteger(count) && count > 0
      return h.section.class("grid gap-2").children(
        h3(h, copy.subscription),
        h.strong.children(sub.planName ?? sub.planId),
        h.span.children(sub.status),
        sub.currentPeriodEnd &&
          h.p.children(
            (ending ? copy.endsOn : copy.renewsOn).replace(
              "{{date}}",
              sub.currentPeriodEnd.toLocaleDateString()
            )
          ),
        supports.seats &&
          sub.seats !== undefined &&
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.label.attr("for", h.id("seats")).children(copy.seats),
            h.input
              .class("w-24 rounded-md border p-2")
              .attrs({
                id: h.id("seats"),
                type: "number",
                min: "1",
                disabled: busy ? "" : undefined
              })
              .value(seats)
              .on("input", ({ value }) => Message.ChangedSeats({ value })),
            control(
              h,
              copy.updateSeats,
              Message.SelectedAction({
                action: Action.Seats({
                  subscriptionId,
                  seats: valid ? count : 1
                })
              }),
              busy || count === sub.seats || !valid
            )
          ),
        available &&
          control(
            h,
            ending ? copy.restoreSubscription : copy.cancelSubscription,
            Message.SelectedAction({
              action: ending
                ? Action.Restore({ subscriptionId })
                : Action.Cancel({ subscriptionId })
            }),
            busy
          )
      )
    }
  )
  const confirmation = Def.fragment((h, action: typeof Action.Type) => {
    const cancel = Action.is("Cancel")(action)
    return h.section
      .class("grid gap-2 rounded-lg border p-4")
      .children(
        h3(
          h,
          cancel ? copy.cancelSubscriptionTitle : copy.restoreSubscriptionTitle
        ),
        h.p.children(
          cancel
            ? copy.cancelSubscriptionDescription
            : copy.restoreSubscriptionDescription
        ),
        control(h, copy.cancel, Message.DismissedAction()),
        control(h, copy.confirm, Message.ConfirmedAction())
      )
  })
  return Def.make({
    init: ($) => $.set(Phase.Loading()).run(read()),
    update: {
      LoadedBilling: ($, { maybeData }) =>
        Option.match(maybeData, {
          onNone: () => $.set(Phase.Unavailable()),
          onSome: (data) =>
            $.set(
              Phase.Ready({
                data,
                seats: String(data.subscription?.seats ?? 1),
                mode: Mode.Idle()
              })
            )
        }),

      PressedRetry: ($) =>
        Phase.is("Unavailable")($.model)
          ? $.set(Phase.Loading()).run(read())
          : $,

      ChangedSeats: ($, { value }) =>
        Phase.is("Ready")($.model)
          ? $.set(evolve($.model, { seats: value }))
          : $,

      SelectedAction: ($, { action }) => {
        const model = $.model
        if (
          !Phase.is("Ready")(model) ||
          Mode.is("Submitting")(model.mode) ||
          Mode.is("Confirming")(model.mode)
        ) {
          return $
        }
        if (Action.is("Cancel")(action) || Action.is("Restore")(action)) {
          return $.set(evolve(model, { mode: Mode.Confirming({ action }) }))
        }
        if (
          Action.is("Seats")(action) &&
          (!Number.isSafeInteger(action.seats) || action.seats < 1)
        ) {
          return $
        }
        return $.set(evolve(model, { mode: Mode.Submitting() })).run(
          submit(action)
        )
      },

      DismissedAction: ($) =>
        Phase.is("Ready")($.model) && Mode.is("Confirming")($.model.mode)
          ? $.set(evolve($.model, { mode: Mode.Idle() }))
          : $,

      ConfirmedAction: ($) =>
        Phase.is("Ready")($.model) && Mode.is("Confirming")($.model.mode)
          ? $.set(evolve($.model, { mode: Mode.Submitting() })).run(
              submit($.model.mode.action)
            )
          : $,

      SettledAction: ($, { success }) => {
        if (
          !Phase.is("Ready")($.model) ||
          !Mode.is("Submitting")($.model.mode)
        ) {
          return $
        }
        return success
          ? $.set(Phase.Loading()).run(read())
          : $.set(evolve($.model, { mode: Mode.Failed() }))
      }
    },
    view: (h, model) =>
      card(h, { className: h.props.className ?? "" }).children(
        cardHeader(h).children(
          cardTitle(h).children(copy.billing),
          h.p.class("text-muted-foreground").children(copy.billingDescription)
        ),
        cardContent(h)
          .class("grid gap-5")
          .children(
            Phase.match(model, {
              Loading: () =>
                h.p.attr("role", "status").children(copy.loadingBilling),
              Unavailable: () =>
                h.div
                  .attr("role", "alert")
                  .children(
                    "Could not load billing. ",
                    control(h, "Retry", Message.PressedRetry())
                  ),
              Ready: ({ data, seats, mode }) => {
                const busy =
                  Mode.is("Submitting")(mode) || Mode.is("Confirming")(mode)
                return h.div
                  .class("grid gap-5")
                  .children(
                    subscription(h, data, seats, busy),
                    Mode.is("Confirming")(mode) && confirmation(h, mode.action),
                    Mode.is("Failed")(mode) &&
                      h.p
                        .attr("role", "alert")
                        .children("Billing action failed."),
                    control(
                      h,
                      copy.manageBilling,
                      Message.SelectedAction({ action: Action.Portal() }),
                      busy
                    ),
                    plans(h, data, busy),
                    usage(h, data)
                  )
              }
            })
          )
      )
  })
}
