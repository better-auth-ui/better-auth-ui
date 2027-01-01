import { localization } from "@better-auth-ui/core"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Option } from "effect"
import { appearance } from "./appearance"
import { changeEmail } from "./change-email"
import {
  AccountSettingsDef,
  type Message,
  type Model,
  visibleSection
} from "./definition"
import { manageAccounts } from "./manage-accounts"
import { userProfile } from "./profile"
import { accountPending, feedback, maybeAccountSnapshot } from "./shared-view"

const tabClass =
  "inline-flex h-[calc(100%-1px)] items-center justify-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:outline-1 focus-visible:outline-ring focus-visible:ring-3 focus-visible:ring-ring/50"

const inactiveTabClass =
  "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"

const tabIcon = AccountSettingsDef.fragment((h) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .class("size-4 shrink-0 text-muted-foreground")
)

const accountNavigation = AccountSettingsDef.fragment(
  (
    h,
    href: string | undefined,
    securityHref: string | undefined,
    organizationsHref: string | undefined
  ) =>
    h.nav
      .attr("aria-label", localization.settings.settings)
      .class("-my-1 min-w-0 overflow-x-auto py-1")
      .children(
        h.div
          .class("flex h-8 w-max items-center rounded-lg bg-muted p-0.75")
          .children(
            h.a
              .attrs({ href, "aria-current": "page" })
              .class(
                tabClass,
                "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30"
              )
              .children(
                tabIcon(h).children(
                  h.circle.attrs({ cx: "12", cy: "8", r: "5" }),
                  h.path.attr("d", "M20 21a8 8 0 0 0-16 0")
                ),
                localization.settings.account
              ),
            securityHref &&
              h.a
                .attr("href", securityHref)
                .class(tabClass, inactiveTabClass)
                .children(
                  tabIcon(h).children(
                    h.path.attr(
                      "d",
                      "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"
                    )
                  ),
                  localization.settings.security
                ),
            organizationsHref &&
              h.a
                .attr("href", organizationsHref)
                .class(tabClass, inactiveTabClass)
                .children(
                  tabIcon(h).children(
                    h.path.attr(
                      "d",
                      "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"
                    ),
                    h.rect.attrs({
                      width: "20",
                      height: "14",
                      x: "2",
                      y: "6",
                      rx: "2"
                    })
                  ),
                  "Organizations"
                )
          )
      )
)

export type AccountPluginCards<R> = (
  h: Html.H<typeof Message.Type>
) => View.Input<typeof Message.Type, R>

export type AccountEmailCard<R> = (
  h: Html.H<typeof Message.Type>,
  props: { readonly className?: string | undefined }
) => View.Input<typeof Message.Type, R>

export function makeAccountView<R = never, E = never>(
  pluginCards?: AccountPluginCards<R>,
  emailCard?: AccountEmailCard<E>
) {
  return AccountSettingsDef.fragment(
    (
      h,
      model: Model,
      options: {
        readonly className?: string | undefined
        readonly hideNav?: boolean | undefined
      } = {}
    ) => {
      const { email, revision, maybeMenu, avatarPickerRevision } = model
      const maybeSnapshot = maybeAccountSnapshot(model)
      const maybeProfile = Option.map(maybeSnapshot, ({ profile }) => profile)
      const pending = accountPending(model)
      const fullAccount =
        h.props.section === undefined || h.props.section === "account"

      return h.div
        .class("flex w-full flex-col gap-4 md:gap-6", options.className)
        .children(
          fullAccount &&
            !options.hideNav &&
            (h.props.accountHref ||
              h.props.securityHref ||
              h.props.organizationsHref) &&
            accountNavigation(
              h,
              h.props.accountHref,
              h.props.securityHref,
              h.props.organizationsHref
            ),
          visibleSection(h.props, "profile") &&
            userProfile(h, {
              maybeProfile,
              pending,
              revision,
              maybeOpen: maybeMenu,
              avatarPickerRevision
            }),
          visibleSection(h.props, "email") &&
            (emailCard
              ? emailCard(h, { className: options.className })
              : changeEmail(h, {
                  email,
                  maybeAddress: Option.map(
                    maybeProfile,
                    (profile) => profile.email
                  ),
                  pending,
                  revision
                })),
          fullAccount && pluginCards?.(h),
          fullAccount && h.props.showAppearance !== false && appearance(h),
          fullAccount &&
            h.props.showManageAccounts !== false &&
            manageAccounts(h, {
              maybeOpen: maybeMenu,
              sessions: Option.match(maybeSnapshot, {
                onNone: () => [],
                onSome: ({ sessions }) => sessions
              }),
              pending
            }),
          ...feedback(h, model)
        )
    }
  )
}

export const accountView = makeAccountView()

export const view = AccountSettingsDef.view((h, model) =>
  accountView(h, model, h.props)
)
