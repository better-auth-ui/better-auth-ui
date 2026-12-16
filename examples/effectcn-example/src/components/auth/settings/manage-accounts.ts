import { localization } from "@better-auth-ui/core"
import { multiSessionLocalization } from "@better-auth-ui/core/plugins/multi-session"
import { Array, type Option, Result } from "effect"
import { Button } from "effect/ui/kit"
import { card, cardContent } from "../../ui/card"
import { renderUserView, UserView } from "../../user/user-view"
import { accountButtonClass, actionMenu } from "./action-menu"
import { AccountSettingsDef, Message, type AccountRow } from "./definition"

const rowClass =
  "flex w-full flex-wrap items-center gap-2.5 rounded-lg border border-transparent px-3 py-2.5 text-sm"

const signOutIcon = AccountSettingsDef.fragment((h) =>
  h.svg
    .attrs({
      "aria-hidden": "true",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    })
    .class("size-3.5")
    .children(
      h.path.attr("d", "m16 17 5-5-5-5"),
      h.path.attr("d", "M21 12H9"),
      h.path.attr("d", "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4")
    )
)

const sessionRow = AccountSettingsDef.fragment(
  (
    h,
    {
      session,
      maybeOpen,
      pending
    }: {
      readonly session: AccountRow
      readonly maybeOpen: Option.Option<string>
      readonly pending: boolean
    }
  ) => {
    const { sessionId, name, active, email, image, username, displayUsername } =
      session
    const removed = Message.RemovedAccount({ sessionId })
    return h.li
      .key(sessionId)
      .class(rowClass)
      .children(
        UserView(h, {
          key: sessionId,
          props: {
            user: { name, email, image, username, displayUsername },
            className:
              "flex-1 *:first:overflow-visible *:first:*:flex *:first:*:size-full *:first:*:items-center *:first:*:justify-center *:first:*:rounded-full *:first:*:bg-muted *:first:after:pointer-events-none *:first:after:absolute *:first:after:inset-0 *:first:after:rounded-full *:first:after:border *:first:after:border-border *:first:after:mix-blend-darken dark:*:first:after:mix-blend-lighten"
          }
        }),
        active
          ? Button(h, {
              props: { type: "button", disabled: pending },
              onPress: removed
            })
              .attr("aria-label", `Sign Out of ${name}`)
              .class(accountButtonClass("outline"))
              .children(signOutIcon(h), localization.auth.signOut)
          : actionMenu(h, {
              id: `account:${sessionId}`,
              label: `Options for ${name}`,
              variant: "ghost",
              maybeOpen,
              pending,
              actions: [
                {
                  value: "switch",
                  label: (h.props.multiSession ?? multiSessionLocalization)
                    .switchAccount,
                  message: Message.SwitchedAccount({ sessionId })
                },
                {
                  value: "remove",
                  label: localization.auth.signOut,
                  message: removed
                }
              ]
            })
      )
  }
)

export function currentAccountFirst(sessions: readonly AccountRow[]) {
  const [current, others] = Array.partition(sessions, (session) =>
    session.active ? Result.succeed(session) : Result.fail(session)
  )

  return [...current, ...others]
}

export const manageAccounts = AccountSettingsDef.fragment(
  (
    h,
    {
      sessions,
      className,
      maybeOpen,
      pending
    }: {
      readonly sessions: readonly AccountRow[]
      readonly className?: string | undefined
      readonly maybeOpen: Option.Option<string>
      readonly pending: boolean
    }
  ) => {
    const labels = h.props.multiSession ?? multiSessionLocalization
    return h.div.children(
      h.h2.class("mb-3 text-sm font-semibold").children(labels.manageAccounts),
      card(h, { className: className ? `p-0! ${className}` : "p-0!" }).children(
        cardContent(h)
          .class("p-0!")
          .children(
            h.ul
              .attr("aria-label", labels.manageAccounts)
              .class("flex w-full flex-col")
              .children(
                ...Array.flatMap(
                  currentAccountFirst(sessions),
                  (session, index) => {
                    const row = sessionRow(h, { session, maybeOpen, pending })
                    if (index === 0) return [row]
                    return [
                      h.li
                        .key(`separator:${session.sessionId}`)
                        .attr("aria-hidden", "true")
                        .class("my-2 h-px w-full shrink-0 bg-border"),
                      row
                    ]
                  }
                ),
                pending &&
                  Array.isReadonlyArrayEmpty(sessions) &&
                  h.li
                    .attr("aria-hidden", "true")
                    .class(rowClass)
                    .children(renderUserView(h, { isPending: true }))
              )
          )
      )
    )
  }
)
