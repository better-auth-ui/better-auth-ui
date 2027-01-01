import {
  dashAllAuditLogsOptions,
  dashUserAuditLogsOptions,
  dashAuditLogsOptions,
  formatDashEventName,
  getDashEventDetail,
  getDashEventKey,
  getDashEventLocation,
  type DashAuthClient
} from "@better-auth-ui/core/plugins/dash"
import { Array, Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import type { DashOptions, DashScope } from "../dash-plugin"

export const Filters = Schema.Struct({
  offset: Schema.Int,
  eventType: Schema.String,
  identifier: Schema.String
})

const Row = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  detail: Schema.String,
  date: Schema.String,
  place: Schema.String
})

export const Page = UiSchema.TaggedEnum({
  Loading: {},
  Failed: {},
  Loaded: { rows: Schema.Array(Row), total: Schema.Int }
})

export function dashCommand(
  options: DashOptions,
  {
    client,
    actor,
    route
  }: {
    readonly client: DashAuthClient
    readonly actor: string
    readonly route: DashScope
  }
) {
  return Command.make(
    "ReadDashActivity",
    { args: { filters: Filters } },
    ({ filters }) =>
      Effect.tryPromise(async () => {
        const params = {
          limit: options.pageSize,
          offset: filters.offset,
          ...(filters.eventType && { eventType: filters.eventType }),
          ...(filters.identifier && { identifier: filters.identifier })
        }
        const read = () => {
          if (route.scope === "user") {
            return dashUserAuditLogsOptions(client, actor, route.userId, params)
          }
          const query =
            route.scope === "all"
              ? dashAllAuditLogsOptions
              : dashAuditLogsOptions
          return query(
            client,
            actor,
            route.organizationId
              ? { ...params, organizationId: route.organizationId }
              : params
          )
        }
        const { queryFn } = read()
        if (typeof queryFn !== "function") {
          return Page.Failed()
        }
        const { events, total } = await queryFn()
        const copy = options.localization
        const rows = Array.map(events, (event) => ({
          key: getDashEventKey(event),
          title:
            (Object.hasOwn(copy.eventLabels, event.eventType)
              ? copy.eventLabels[event.eventType]
              : undefined) ??
            formatDashEventName(event.eventType) ??
            copy.unknownEvent,
          detail: getDashEventDetail(event) ?? "",
          date: new Date(event.createdAt).toISOString(),
          place: getDashEventLocation(event, options.showIpAddress)
        }))

        return Page.Loaded({ rows, total })
      }).pipe(Effect.orElseSucceed(() => Page.Failed()))
  )
}
