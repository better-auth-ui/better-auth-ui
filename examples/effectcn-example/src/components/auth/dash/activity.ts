import type { DashAuthClient } from "@better-auth-ui/core/plugins/dash"
import { Array, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { evolve } from "effect/ui/UiStruct"
import { Button } from "#ui/button"
import { card, cardHeader, cardTitle, cardContent } from "../../ui/card"
import { dashRoute, type DashContext, type DashOptions } from "../dash-plugin"
import { dashCommand, Filters, Page } from "./commands"

const Message = UiSchema.TaggedEnum({
  RequestedPage: { filters: Filters },
  ReceivedPage: { page: Page }
})

const Def = Html.component({
  name: "Activity",
  model: Schema.Struct({ filters: Filters, page: Page }),
  message: Message,
  props: Schema.Struct({ className: Schema.optionalKey(Schema.String) }),
  restore: false
})

export function makeActivity(
  options: DashOptions,
  context: DashContext & { readonly client: DashAuthClient }
) {
  const maybeRoute = dashRoute(options, context)
  if (Option.isNone(maybeRoute)) {
    return Option.none()
  }
  const route = maybeRoute.value
  const { localization: copy, pageSize } = options
  const command = dashCommand(options, {
    route,
    actor: context.viewer.id,
    client: context.client
  })
  const load = (filters: typeof Filters.Type) =>
    command
      .make({ filters })
      .pipe(Command.map((page) => Message.ReceivedPage({ page })))
  const description = () => {
    if (route.scope === "user") {
      return copy.adminUserActivityDescription
    }
    if (route.organizationId) {
      const access =
        route.scope === "all" ? copy.organizationWide : copy.personalOnly
      return `${copy.organizationActivityDescription} · ${access}`
    }
    return route.scope === "own"
      ? copy.activityDescription
      : copy.adminActivityDescription
  }
  const results = Def.fragment(
    (h, page: typeof Page.Type, filters: typeof Filters.Type) => {
      const { offset } = filters
      const go = (start: number) =>
        Message.RequestedPage({ filters: evolve(filters, { offset: start }) })
      return Page.match(page, {
        Loading: () =>
          h.div
            .attr("aria-busy", "true")
            .class("h-14 animate-pulse rounded-md bg-muted")
            .children(),
        Failed: () =>
          h.div
            .attr("role", "alert")
            .class("grid gap-2")
            .children(
              h.strong.children(copy.activityLoadError),
              h.p.children(copy.activityLoadErrorDescription),
              Button(h, {
                props: { type: "button" },
                onPress: go(offset)
              }).children(copy.retry)
            ),
        Loaded: ({ rows, total }) =>
          h.div.class("grid gap-4").children(
            Array.isReadonlyArrayEmpty(rows) &&
              h.div.children(
                h.strong.children(copy.noActivity),
                h.p.children(copy.noActivityDescription)
              ),
            h.ul.class("divide-y").children(
              ...Array.map(rows, (row) =>
                h.li
                  .key(row.key)
                  .attr("data-slot", "activity-row")
                  .class("grid gap-1 py-3 text-sm")
                  .children(
                    h.strong.children(row.title),
                    !!row.detail && h.span.children(row.detail),
                    h.time
                      .attr("datetime", row.date)
                      .class("text-muted-foreground")
                      .children(row.date),
                    !!row.place && h.span.children(row.place)
                  )
              )
            ),
            (total > 0 || offset > 0) &&
              h.div.class("flex flex-wrap items-center gap-2").children(
                Button(h, {
                  props: { type: "button", disabled: offset === 0 },
                  onPress: go(Math.max(0, offset - pageSize))
                }).children(copy.previousPage),
                rows.length > 0 &&
                  h.span.children(
                    copy.paginationRange
                      .replace("{{from}}", String(offset + 1))
                      .replace("{{to}}", String(offset + rows.length))
                      .replace("{{total}}", String(total))
                  ),
                Button(h, {
                  props: {
                    type: "button",
                    disabled: offset + rows.length >= total
                  },
                  onPress: go(offset + pageSize)
                }).children(copy.nextPage)
              )
          )
      })
    }
  )
  const search = Def.fragment((h, busy: boolean) =>
    h.form
      .class("flex flex-wrap items-end gap-2")
      .on(
        "submit",
        ({ fields }) =>
          Message.RequestedPage({
            filters: {
              offset: 0,
              eventType: fields["eventType"] ?? "",
              identifier: fields["identifier"]?.trim() ?? ""
            }
          }),
        { preventDefault: "always" }
      )
      .children(
        h.label.class("grid gap-1").children(
          copy.eventType,
          h.select
            .class("rounded-md border p-2")
            .attr("name", "eventType")
            .children(
              h.option.attr("value", "").children(copy.allEvents),
              ...Array.map(Object.entries(copy.eventLabels), ([type, label]) =>
                h.option.key(type).attr("value", type).children(label)
              )
            )
        ),
        h.label.class("grid min-w-0 flex-1 gap-1").children(
          copy.identifier,
          h.input.class("rounded-md border p-2").attrs({
            name: "identifier",
            placeholder: copy.identifierPlaceholder
          })
        ),
        Button(h, { props: { type: "submit", disabled: busy } }).children(
          "Filter"
        )
      )
  )
  return Option.some(
    Def.make({
      init: ($) => {
        const filters = { offset: 0, identifier: "", eventType: "" }
        return $.set({ filters, page: Page.Loading() }).run(load(filters))
      },
      update: {
        RequestedPage: ($, { filters }) =>
          Page.is("Loading")($.model.page)
            ? $
            : $.evolve({ filters, page: Page.Loading() }).run(load(filters)),

        ReceivedPage: ($, { page }) => $.evolve({ page })
      },
      view: (h, { page, filters }) =>
        card(h, { className: h.props.className ?? "" }).children(
          cardHeader(h).children(
            cardTitle(h).children(copy.activity),
            h.p.class("text-muted-foreground").children(description())
          ),
          cardContent(h)
            .class("grid gap-4")
            .children(
              search(h, Page.is("Loading")(page)),
              results(h, page, filters)
            )
        )
    })
  )
}
