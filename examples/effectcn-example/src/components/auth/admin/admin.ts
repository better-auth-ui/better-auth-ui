import { adminPlugin } from "@better-auth-ui/core/plugins/admin"
import { buttonVariants } from "#ui/button"
import { adminIcon } from "./presentation"
import { Schema } from "effect"
import { Html } from "effect/ui/html"
import type { Config } from "./runtime"
import { makeAdminUsers } from "./admin-users"

export function makeAdmin(config: Config = adminPlugin()) {
  const tabs = (config.plugins ?? []).flatMap(
    (plugin) => plugin.adminTabs ?? []
  )
  const Users = makeAdminUsers(config)
  return Html.component({
    name: "Admin",
    props: Schema.Struct({
      view: Schema.optionalKey(Schema.String),
      path: Schema.optionalKey(Schema.String),
      usersPath: Schema.optionalKey(Schema.String),
      basePath: Schema.optionalKey(Schema.String),
      hideNav: Schema.optionalKey(Schema.Boolean),
      scopeKey: Schema.optionalKey(Schema.String),
      className: Schema.optionalKey(Schema.String)
    }),
    model: Schema.Null,
    message: Schema.Never
  }).make({
    init: () => null,
    update: () => null,
    view: (h) => {
      const { view, path, usersPath = "users", basePath = "/admin" } = h.props
      if (!view && !path)
        throw new Error(
          "[Better Auth UI] Either `view` or `path` must be provided"
        )
      const users = view ? view === "users" : path === usersPath
      const active = tabs.find((tab) =>
        view ? tab.id === view : tab.path === path
      )
      const content = () => {
        if (users)
          return Users(h, {
            props: {
              ...(h.props.scopeKey !== undefined && {
                scopeKey: h.props.scopeKey
              })
            }
          })
        if (active) return active.component(h, { props: {} })
        return h.section.children(
          h.h2.children(config.localization.unknownView),
          h.p.children(
            config.localization.unknownViewDescription,
            " ",
            path ?? view
          )
        )
      }
      return h.div.class("grid gap-6", h.props.className).children(
        !h.props.hideNav &&
          h.nav
            .attr("aria-label", config.localization.admin)
            .class("flex gap-1 border-b")
            .children(
              h.a
                .attr("aria-current", users ? "page" : "false")
                .attr("href", `${basePath}/${usersPath}`)
                .class(
                  buttonVariants({
                    variant: users ? "secondary" : "ghost",
                    class: "rounded-b-none"
                  })
                )
                .children(adminIcon(h, "users"), config.localization.users),
              ...tabs.map((tab) =>
                h.a
                  .key(tab.id)
                  .attr("href", `${basePath}/${tab.path}`)
                  .attr(
                    "aria-current",
                    !users && tab === active ? "page" : "false"
                  )
                  .class(
                    buttonVariants({
                      variant: tab === active ? "secondary" : "ghost",
                      class: "rounded-b-none"
                    })
                  )
                  .children(tab.label)
              )
            ),
        content()
      )
    }
  })
}
export const Admin = makeAdmin()
