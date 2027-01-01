import { Redacted } from "effect"
import { UserAvatar } from "../../user/user-avatar"
import { Def, Message } from "./definition"
import { adminIcon, badge, iconButton, inputClass } from "./presentation"
import type { Config, Page, Table } from "./runtime"

export function tableViews(config: Config) {
  const l = config.localization
  const select = Def.fragment(
    (
      h,
      name: string,
      label: string,
      value: string,
      options: readonly (readonly [string, string])[]
    ) =>
      h.select
        .attrs({ name, "aria-label": label })
        .class(inputClass)
        .on("change", ({ value: next }) =>
          Message.Filtered({ entries: Redacted.make([[name, next]]) })
        )
        .children(
          ...options.map(([key, text]) =>
            h.option
              .attr("value", key)
              .selected(key === value)
              .children(text)
          )
        )
  )
  const controls = Def.fragment((h, t: typeof Table.Type) => {
    const search = t.field === "email" ? l.searchByEmail : l.searchByName
    return h.form
      .class(
        "grid gap-2 sm:grid-cols-2 lg:grid-cols-[9rem_10rem_minmax(14rem,1fr)_10rem]"
      )
      .on("submit", ({ entries }) =>
        Message.Filtered({ entries: Redacted.make(entries) })
      )
      .children(
        select(h, "field", l.search, t.field, [
          ["email", l.email],
          ["name", l.name]
        ]),
        select(h, "operator", l.searchOperator, t.operator, [
          ["contains", l.searchContains],
          ["starts_with", l.startsWith],
          ["ends_with", l.endsWith]
        ]),
        h.div.class("relative flex items-center").children(
          h.span
            .class("pointer-events-none absolute left-2 text-muted-foreground")
            .children(adminIcon(h, "search")),
          h.input
            .attrs({
              name: "search",
              "aria-label": search,
              placeholder: search,
              value: t.search
            })
            .class(inputClass, "pl-8")
            .on("input", ({ value }) =>
              Message.Filtered({ entries: Redacted.make([["search", value]]) })
            )
        ),
        select(h, "status", l.status, t.status, [
          ["all", l.filterAllStatuses],
          ["active", l.active],
          ["banned", l.banned]
        ])
      )
  })
  const table = Def.fragment(
    (
      h,
      page: Extract<typeof Page.Type, { _tag: "Ready" }>,
      sorting: typeof Table.Type,
      refreshing: boolean,
      selectedId: string
    ) => {
      const rows = Redacted.value(page.users)
      const from = page.total ? page.page * config.pageSize + 1 : 0
      const to = Math.min(page.total, (page.page + 1) * config.pageSize)
      const cell = "px-2 py-2 align-middle"
      const head = "h-10 px-2 font-medium"
      const sort = (column: "name" | "createdAt", label: string) =>
        h.button
          .attr("type", "button")
          .class("inline-flex items-center gap-1")
          .on("click", Message.Sorted({ column }))
          .children(
            label,
            sorting.sort === column &&
              (sorting.direction === "asc" ? " ↑" : " ↓")
          )
      return h.div.class("grid gap-4").children(
        h.div.class("overflow-hidden rounded-lg border").children(
          h.table.class("w-full text-left text-sm").children(
            h.thead
              .class("border-b")
              .children(
                h.tr.children(
                  h.th.class(head).children(sort("name", l.name)),
                  h.th.class(head, "hidden md:table-cell").children(l.role),
                  h.th.class(head).children(l.status),
                  h.th
                    .class(head, "hidden lg:table-cell")
                    .children(sort("createdAt", l.created))
                )
              ),
            h.tbody.children(
              ...rows.map((u) =>
                h.tr
                  .key(u.id)
                  .attr("aria-selected", selectedId === u.id ? "true" : "false")
                  .class(
                    "border-b last:border-0 hover:bg-muted/50",
                    page.canGet && !refreshing && "cursor-pointer"
                  )
                  .on("click", () =>
                    page.canGet && !refreshing
                      ? Message.Selected({ id: u.id })
                      : undefined
                  )
                  .children(
                    h.td.class(cell).children(
                      h.div.class("flex items-center gap-3").children(
                        UserAvatar(h, {
                          key: `row:${u.id}`,
                          props: { user: u }
                        }),
                        h.div
                          .class("min-w-0")
                          .children(
                            page.canGet
                              ? h.button
                                  .attr("type", "button")
                                  .class("truncate font-medium hover:underline")
                                  .disabled(refreshing)
                                  .children(u.name)
                              : h.span.class("font-medium").children(u.name),
                            h.div
                              .class("truncate text-xs text-muted-foreground")
                              .children(u.email)
                          )
                      )
                    ),
                    h.td
                      .class(cell, "hidden md:table-cell")
                      .children(badge(h, u.role, "role")),
                    h.td
                      .class(cell)
                      .children(
                        badge(
                          h,
                          u.banned ? l.banned : l.active,
                          u.banned ? "banned" : "active"
                        )
                      ),
                    h.td
                      .class(cell, "hidden text-muted-foreground lg:table-cell")
                      .children(u.created)
                  )
              ),
              rows.length === 0 &&
                h.tr.children(
                  h.td
                    .attr("colspan", "4")
                    .class("h-40 text-center")
                    .children(
                      h.strong.children(l.noUsers),
                      h.p.children(l.noUsersDescription)
                    )
                )
            )
          )
        ),
        h.footer
          .class(
            "flex items-center justify-between gap-3 text-sm text-muted-foreground"
          )
          .children(
            h.span.children(
              l.usersPaginationRange
                .replace("{{from}}", String(from))
                .replace("{{to}}", String(to))
                .replace("{{total}}", String(page.total))
            ),
            h.div
              .class("flex gap-1")
              .children(
                iconButton(
                  h,
                  l.previousPage,
                  "previous",
                  Message.Paged({ page: page.page - 1 }),
                  refreshing || page.page === 0
                ),
                iconButton(
                  h,
                  l.nextPage,
                  "next",
                  Message.Paged({ page: page.page + 1 }),
                  refreshing || to >= page.total
                )
              )
          )
      )
    }
  )
  return { controls, table }
}
