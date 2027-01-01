import { makeBillingSettings } from "./billing/billing-settings"
import {
  billingLocalization,
  billingPlugin,
  billingScopeKey,
  type BillingScope
} from "@better-auth-ui/core/plugins/billing"
import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Array, Option, Record, Schema } from "effect"

export { billingPlugin }

type Registration = ReturnType<typeof billingPlugin>
export type BillingOptions = {
  readonly plugin: Registration
  readonly scope: BillingScope
}

const method = Schema.declare(
  (value): value is (...args: never[]) => unknown => typeof value === "function"
)
const registered = Schema.is(
  Schema.Struct({
    id: Schema.Literal(billingPlugin.id),
    user: Schema.Boolean,
    organization: Schema.Boolean,
    adapter: Schema.Struct({
      id: Schema.String,
      supports: Schema.Struct({
        cancel: Schema.Boolean,
        restore: Schema.Boolean,
        seats: Schema.Boolean
      }),
      listPlans: method,
      getState: method,
      checkout: method,
      openPortal: method,
      cancel: method,
      restore: method,
      updateSeats: method
    }),
    localization: Schema.Struct(
      Record.map(billingLocalization, () => Schema.String)
    ),
    viewPaths: Schema.Struct({
      settings: Schema.Struct({
        billing: Schema.String.check(
          Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
        )
      })
    })
  })
)

export function billingTab(
  settings: Pick<AuthSettings["Service"], "plugins">,
  scope: BillingScope
) {
  return readBillingOptions(settings, scope).pipe(
    Option.map((options) => ({
      key: billingScopeKey(options.scope),
      label: options.plugin.localization.billing,
      path: options.plugin.viewPaths.settings.billing,
      component: makeBillingSettings(options)
    }))
  )
}

export function readBillingOptions(
  settings: Pick<AuthSettings["Service"], "plugins">,
  scope: BillingScope
): Option.Option<BillingOptions> {
  const identified =
    scope.type === "user"
      ? scope.userId.trim()
      : scope.organizationId.trim() && scope.organizationSlug.trim()
  if (!identified) {
    return Option.none()
  }
  return Array.findFirst(
    settings.plugins,
    (plugin): plugin is Registration => registered(plugin) && plugin[scope.type]
  ).pipe(
    Option.map((plugin) => ({ plugin, scope: Object.freeze({ ...scope }) }))
  )
}
