import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { renderUserAvatar, UserIdentity } from "./user-avatar"

const UserViewPropsSchema = Schema.Struct({
  user: Schema.optional(UserIdentity),
  isPending: Schema.optional(Schema.Boolean),
  hideSubtitle: Schema.optional(Schema.Boolean),
  className: Schema.optional(Schema.String)
})

export type UserViewProps = typeof UserViewPropsSchema.Type

export function renderUserView<Msg>(
  h: Html.H<Msg>,
  { user, isPending, hideSubtitle, className }: UserViewProps
) {
  const primary = user?.displayUsername || user?.name || user?.email
  const subtitle =
    !hideSubtitle && user?.email && user.email !== primary
      ? user.email
      : undefined

  return h.div.class("flex min-w-0 items-center gap-2", className).children(
    renderUserAvatar(h, {
      ...(user && { user }),
      ...(isPending && { isPending })
    }),
    isPending && !user
      ? h.div
          .attr("aria-hidden", "true")
          .class("grid flex-1 gap-1")
          .children(
            h.span.class("h-4 w-24 animate-pulse rounded-md bg-muted"),
            !hideSubtitle &&
              h.span.class("h-3 w-32 animate-pulse rounded-md bg-muted")
          )
      : h.div
          .class("grid min-w-0 flex-1 text-left text-sm/tight")
          .children(
            primary &&
              h.span
                .class("truncate font-medium text-foreground")
                .children(primary),
            subtitle &&
              h.span
                .class("truncate text-xs text-muted-foreground")
                .children(subtitle)
          )
  )
}

export const UserView = Html.component({
  name: "UserView",
  props: UserViewPropsSchema,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => renderUserView(h, h.props)
})
