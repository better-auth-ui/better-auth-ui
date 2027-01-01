import { Redacted } from "effect"
import { buttonVariants } from "#ui/button"
import { Def, Message, button } from "./definition"
import { Inspector, Page, type Config } from "./runtime"
import { adminIcon } from "./presentation"
import { actionViews } from "./action-form"
import { tableViews } from "./table-view"
import { inspectorView } from "./inspector-view"

export function adminUsersView(config: Config) {
  const l = config.localization
  const forms = actionViews(config)
  const { actionForm, labels } = forms
  const { controls, table } = tableViews(config)
  const inspector = inspectorView(config, forms)
  return Def.view((h, m) => {
    if ((h.props.scopeKey ?? "") !== m.scopeKey)
      return h.section
        .attr("aria-busy", "true")
        .children(h.h1.children(l.users))
    const selectionCurrent =
      !h.props.onSelectedUserIdChange || (h.props.selectedUserId ?? "") === m.id
    const ready = Page.is("Ready")(m.page)
    const detail = Inspector.is("Ready")(m.detail)
      ? Redacted.value(m.detail.detail)
      : null
    const u = detail?.user
    return h.section.class("grid gap-4", h.props.className).children(
      h.header
        .class(
          "flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
        )
        .children(
          h.div.children(
            h.h1.class("text-xl font-semibold").children(l.users),
            h.p
              .class("text-sm text-muted-foreground")
              .children(l.usersDescription)
          ),
          "canCreate" in m.page &&
            m.page.canCreate &&
            h.button
              .attr("type", "button")
              .class(buttonVariants({}))
              .disabled(m.pending || m.refreshing || m.create !== "closed")
              .on("click", Message.OpenedCreate())
              .children(adminIcon(h, "add"), l.createUser)
        ),
      controls(h, Redacted.value(m.table)),
      ready && table(h, m.page, Redacted.value(m.table), m.refreshing, m.id),
      Page.is("Denied")(m.page) &&
        h.div
          .attr("role", "alert")
          .children(
            h.h2.children(l.accessDenied),
            h.p.children(l.accessDeniedDescription)
          ),
      Page.is("Failed")(m.page) &&
        h.p.children(l.loadUsersError, button(h, l.retry, Message.Retried())),
      Page.is("Loading")(m.page) && h.p.attr("aria-busy", "true").children("…"),
      m.create !== "closed" &&
        "canCreate" in m.page &&
        m.page.canCreate &&
        h.dialog
          .modal(true)
          .attr("aria-label", l.createUser)
          .class("m-auto grid gap-3 rounded-lg border bg-card p-6")
          .on("cancel", Message.CancelledCreate())
          .children(h.h2.children(l.createUser), actionForm(h, m, "create")),
      m.create === "closed" &&
        selectionCurrent &&
        !!m.id &&
        !m.action &&
        inspector(h, m),
      m.create === "closed" &&
        selectionCurrent &&
        m.action &&
        h.dialog
          .modal(true)
          .attr("aria-label", labels[m.action])
          .class("m-auto grid gap-3 rounded-lg border bg-card p-6")
          .on("cancel", Message.CancelledAction())
          .children(
            h.h2.children(labels[m.action]),
            u && h.p.children(u.name, " · ", u.email),
            actionForm(h, m, m.action)
          )
    )
  })
}
