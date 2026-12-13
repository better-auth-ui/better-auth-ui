import { Redacted } from "effect"
import { Menu, Tabs } from "effect/ui/kit"
import { buttonVariants } from "#ui/button"
import { UserAvatar } from "../../user/user-avatar"
import { Def, Message, button, type Model } from "./definition"
import { inspectorTabs, Inspector, type Config } from "./runtime"
import { adminIcon, badge, iconButton } from "./presentation"
import type { actionViews } from "./action-form"

export function inspectorView(
  config: Config,
  { actionForm, labels }: ReturnType<typeof actionViews>
) {
  const l = config.localization
  const tabs = inspectorTabs(config)
  const more = Def.fragment((h, open: boolean, enabled: boolean) =>
    Menu(h, {
      props: {
        open,
        items: [
          { value: "impersonate", label: l.impersonateUser, disabled: !enabled }
        ],
        align: "end",
        sideOffset: 4
      },
      onEmit: {
        RequestedOpen: () => Message.MoreChanged({ open: true }),
        RequestedClose: () => Message.MoreChanged({ open: false }),
        Picked: () =>
          enabled ? Message.OpenedAction({ action: "impersonate" }) : undefined,
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.children(
          menu
            .trigger({
              element: h.button.attrs({
                type: "button",
                "aria-label": l.moreActions
              })
            })
            .class(buttonVariants({ variant: "ghost", size: "icon-sm" }))
            .children(adminIcon(h, "more")),
          menu
            .positioner(h.div.class("border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(
                  h.div.class("w-48 rounded-lg border bg-popover p-1 shadow-md")
                )
                .children(
                  menu
                    .item({ element: h.div, value: "impersonate" })
                    .class(
                      "rounded px-2 py-1 text-sm data-disabled:opacity-50 data-highlighted:bg-accent"
                    )
                    .children(l.impersonateUser)
                )
            )
        )
    })
  )
  return Def.fragment((h, m: typeof Model.Type) => {
    const detail = Inspector.is("Ready")(m.detail)
      ? Redacted.value(m.detail.detail)
      : null
    const u = detail?.user
    const access = detail?.access
    const selected = m.contribution || (m.sessions ? "sessions" : "overview")
    const action = (a: keyof typeof labels, enabled: boolean) =>
      h.button
        .attr("type", "button")
        .class(
          buttonVariants({
            variant: a === "remove" ? "destructive" : "outline"
          }),
          "disabled:opacity-50"
        )
        .disabled(!enabled || m.pending)
        .on("click", Message.OpenedAction({ action: a }))
        .children(labels[a])
    const info = (label: string, value: string) =>
      h.div
        .class("grid gap-1")
        .children(
          h.dt.class("text-muted-foreground").children(label),
          h.dd.children(value)
        )
    const section = "grid gap-4 border-b p-6"
    return h.dialog
      .modal(true)
      .attr("aria-label", l.userDetails)
      .class(
        "fixed inset-0 m-auto grid h-[min(52rem,calc(100vh-2rem))] max-h-none w-[calc(100%-2rem)] max-w-4xl sm:w-full grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-xl bg-popover p-0 text-sm text-popover-foreground shadow-lg backdrop:bg-black/20"
      )
      .on("cancel", Message.Closed())
      .children(
        h.header
          .class(
            "relative flex items-center justify-between gap-4 border-b px-6 py-5 pr-14"
          )
          .children(
            u
              ? h.div.class("flex min-w-0 items-center gap-3").children(
                  UserAvatar(h, {
                    key: `inspected:${u.id}`,
                    props: { user: u, className: "size-12!" }
                  }),
                  h.div
                    .class("min-w-0")
                    .children(
                      h.h2
                        .class("truncate text-base font-semibold")
                        .children(u.name),
                      h.p
                        .class("truncate text-muted-foreground")
                        .children(u.email)
                    )
                )
              : h.h2.children(l.userDetails),
            u &&
              access &&
              h.div
                .class("flex shrink-0 items-center gap-2")
                .children(
                  badge(
                    h,
                    u.banned ? l.banned : l.active,
                    u.banned ? "banned" : "active"
                  ),
                  more(h, m.moreOpen, access.impersonate && !m.pending)
                ),
            h.div
              .class("absolute top-2 right-2")
              .children(
                iconButton(h, l.close, "close", Message.Closed(), m.pending)
              )
          ),
        detail &&
          access &&
          u &&
          Tabs(h, {
            props: {
              value: selected,
              tabs: [
                { value: "overview" },
                { value: "sessions", disabled: !access.sessions },
                ...tabs.map((t) => ({ value: t.key }))
              ]
            },
            onEmit: {
              Selected: ({ value }) => {
                if (value === "overview") return Message.OpenedOverview()
                if (value === "sessions") return Message.OpenedSessions()
                return Message.OpenedContribution({ key: value })
              }
            },
            view: (parts) => {
              const tab = (
                value: string,
                label: string,
                icon?: "overview" | "sessions"
              ) =>
                parts
                  .tab({
                    value,
                    element: h.button.class(
                      "inline-flex h-11 items-center gap-2 border-b-2 border-transparent px-2 text-sm data-active:border-foreground data-disabled:opacity-50"
                    )
                  })
                  .children(icon && adminIcon(h, icon), label)
              return parts
                .root(
                  h.div.class(
                    "grid min-h-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden"
                  )
                )
                .children(
                  parts
                    .list(h.div.class("mx-6 flex gap-1 overflow-x-auto"))
                    .children(
                      tab("overview", l.overview, "overview"),
                      tab("sessions", l.sessions, "sessions"),
                      ...tabs.map((t) => tab(t.key, t.tab.label))
                    ),
                  parts
                    .panel({
                      value: "overview",
                      element: h.div.class(
                        "grid min-h-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden"
                      )
                    })
                    ?.children(
                      h.div
                        .class("min-h-0 overflow-y-auto")
                        .children(
                          h.section
                            .class(section)
                            .children(
                              h.h3
                                .class("font-medium")
                                .children(l.profileAndAccess),
                              actionForm(h, m, "profile")
                            ),
                          h.section
                            .class(section)
                            .children(
                              h.h3
                                .class("font-medium")
                                .children(l.accountInformation),
                              h.dl
                                .class("grid gap-x-8 gap-y-4 sm:grid-cols-2")
                                .children(
                                  h.div
                                    .class("grid gap-1")
                                    .children(
                                      h.dt
                                        .class("text-muted-foreground")
                                        .children(l.userId),
                                      h.dd
                                        .class("flex items-center gap-1")
                                        .children(
                                          h.code
                                            .class("truncate text-xs")
                                            .children(u.id),
                                          iconButton(
                                            h,
                                            l.copyUserId,
                                            m.copied ? "check" : "copy",
                                            Message.RequestedCopy()
                                          )
                                        )
                                    ),
                                  info(l.created, u.created),
                                  info(
                                    l.status,
                                    u.banned ? l.banned : l.active
                                  ),
                                  u.banned &&
                                    !!u.banReason &&
                                    info(l.banReason, u.banReason),
                                  u.banned &&
                                    !!u.banExpires &&
                                    info(l.banExpires, u.banExpires)
                                )
                            ),
                          h.section
                            .class(section)
                            .children(
                              h.h3.class("font-medium").children(l.security),
                              h.div.children(
                                action("password", access.password)
                              )
                            ),
                          h.section
                            .class(section)
                            .children(
                              h.h3.class("font-medium").children(l.dangerZone),
                              h.div
                                .class("flex flex-wrap gap-2")
                                .children(
                                  action(
                                    u.banned ? "unban" : "ban",
                                    access.ban
                                  ),
                                  action("remove", access.remove)
                                )
                            )
                        ),
                      h.footer
                        .class(
                          "flex flex-col-reverse gap-2 border-t bg-muted/50 px-6 py-4 sm:flex-row sm:justify-end"
                        )
                        .children(
                          button(h, l.cancel, Message.Closed(), m.pending),
                          h.button
                            .attrs({
                              type: "submit",
                              form: h.id("profile-form")
                            })
                            .class(buttonVariants({}))
                            .disabled(
                              m.pending || (!access.update && !access.role)
                            )
                            .children(l.saveChanges)
                        )
                    ),
                  parts
                    .panel({
                      value: "sessions",
                      element: h.div.class("min-h-0 overflow-y-auto p-6")
                    })
                    ?.children(
                      h.div.class("grid gap-3").children(
                        m.error &&
                          h.p
                            .attr("role", "alert")
                            .children("The action could not be completed."),
                        detail.sessions.length === 0 &&
                          h.p
                            .class(
                              "py-8 text-center text-sm text-muted-foreground"
                            )
                            .children(l.noSessions),
                        detail.sessions.length > 0 &&
                          h.div
                            .class("justify-self-end")
                            .children(action("revokeAll", access.revoke)),
                        ...detail.sessions.map((s) =>
                          h.div
                            .key(s.id)
                            .class(
                              "flex items-start justify-between gap-3 rounded-lg border p-3"
                            )
                            .children(
                              h.div
                                .class("min-w-0")
                                .children(
                                  h.p
                                    .class("truncate font-medium")
                                    .children(s.label),
                                  h.p
                                    .class("text-xs text-muted-foreground")
                                    .children(s.created, " · ", s.expires),
                                  !!s.ip &&
                                    h.p
                                      .class("mt-1 font-mono text-xs")
                                      .children(s.ip)
                                ),
                              button(
                                h,
                                l.revoke,
                                Message.OpenedAction({
                                  action: "revoke",
                                  sessionId: s.id
                                }),
                                !access.revoke || m.pending
                              )
                            )
                        )
                      )
                    ),
                  ...tabs.map((t) =>
                    parts
                      .panel({
                        value: t.key,
                        element: h.div.class("min-h-0 overflow-y-auto p-6")
                      })
                      ?.children(
                        t.tab.component(h, {
                          key: `${u.id}:${t.key}`,
                          props: { userId: u.id }
                        })
                      )
                  )
                )
            }
          }),
        Inspector.is("Failed")(m.detail) &&
          h.p.attr("role", "alert").class("p-6").children(l.loadUsersError),
        Inspector.is("Denied")(m.detail) &&
          h.p.class("p-6").children(l.accessDeniedDescription)
      )
  })
}
