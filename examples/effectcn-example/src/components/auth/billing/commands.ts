import {
  billingCheckoutOptions,
  billingPortalOptions,
  cancelBillingSubscriptionOptions,
  followBillingAction,
  restoreBillingSubscriptionOptions,
  updateBillingSeatsOptions
} from "@better-auth-ui/core/plugins/billing"
import { Effect, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import type { BillingOptions } from "../billing-plugin"

const subscription = { subscriptionId: Schema.String }
export const Action = UiSchema.TaggedEnum({
  Checkout: {
    planId: Schema.String,
    priceId: Schema.String,
    seats: Schema.optionalKey(Schema.Int)
  },
  Portal: {},
  Cancel: subscription,
  Restore: subscription,
  Seats: { ...subscription, seats: Schema.Int.check(Schema.isGreaterThan(0)) }
})

const optionalText = Schema.optionalKey(Schema.String)
export const Snapshot = Schema.Struct({
  plans: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      description: optionalText,
      features: Schema.optionalKey(Schema.Array(Schema.String)),
      highlighted: Schema.optionalKey(Schema.Boolean),
      seatBased: Schema.optionalKey(Schema.Boolean),
      prices: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          currency: Schema.String.check(Schema.isPattern(/^[a-zA-Z]{3}$/u)),
          amount: Schema.Number,
          interval: Schema.Literals(["month", "year", "one-time"])
        })
      )
    })
  ),
  subscription: Schema.optionalKey(
    Schema.Struct({
      id: Schema.String,
      planId: Schema.String,
      planName: optionalText,
      status: Schema.String,
      currentPeriodEnd: Schema.optionalKey(Schema.Date),
      cancelAtPeriodEnd: Schema.optionalKey(Schema.Boolean),
      seats: Schema.optionalKey(Schema.Int)
    })
  ),
  usage: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      used: Schema.Number,
      limit: Schema.optionalKey(Schema.Number),
      unit: optionalText
    })
  )
})
export type BillingSnapshot = typeof Snapshot.Type

export function billingCommands({
  plugin: { adapter },
  scope
}: BillingOptions) {
  const read = Command.make("ReadBilling", { args: {} }, () =>
    Effect.all(
      {
        plans: Effect.tryPromise((signal) => adapter.listPlans(scope, signal)),
        state: Effect.tryPromise((signal) => adapter.getState(scope, signal))
      },
      { concurrency: "unbounded" }
    ).pipe(
      Effect.map(({ plans, state }) =>
        Schema.decodeUnknownOption(Snapshot)({ ...state, plans })
      ),
      Effect.orElseSucceed(() => Option.none<BillingSnapshot>())
    )
  )
  const submit = Command.make(
    "SubmitBilling",
    { args: { action: Action } },
    ({ action }) =>
      Effect.tryPromise(async (signal) => {
        const { supports } = adapter
        if (
          (Action.is("Cancel")(action) && !supports.cancel) ||
          (Action.is("Restore")(action) && !supports.restore) ||
          (Action.is("Seats")(action) && !supports.seats)
        ) {
          return false
        }

        const result = await Action.match(action, {
          Checkout: ({ planId, priceId, seats }) =>
            billingCheckoutOptions(adapter, scope).mutationFn({
              planId,
              priceId,
              ...(seats && { seats })
            }),
          Portal: () => billingPortalOptions(adapter, scope).mutationFn(),
          Cancel: ({ subscriptionId }) =>
            cancelBillingSubscriptionOptions(adapter, scope).mutationFn(
              subscriptionId
            ),
          Restore: ({ subscriptionId }) =>
            restoreBillingSubscriptionOptions(adapter, scope).mutationFn(
              subscriptionId
            ),
          Seats: ({ subscriptionId, seats }) =>
            updateBillingSeatsOptions(adapter, scope).mutationFn({
              subscriptionId,
              seats
            })
        })
        if (!signal.aborted) {
          followBillingAction(result)
        }
        return true
      }).pipe(Effect.orElseSucceed(() => false))
  )
  return { read, submit }
}
