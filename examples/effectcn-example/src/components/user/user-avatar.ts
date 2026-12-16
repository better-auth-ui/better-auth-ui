import { Html } from "effect/ui/html"
import { Avatar } from "effect/ui/kit"
import { Array, Schema } from "effect"

const identityText = Schema.optional(Schema.NullOr(Schema.String))

export const UserIdentity = Schema.Struct({
  username: identityText,
  displayUsername: identityText,
  name: identityText,
  email: identityText,
  image: identityText
})

const UserAvatarPropsSchema = Schema.Struct({
  user: Schema.optional(UserIdentity),
  isPending: Schema.optional(Schema.Boolean),
  fallback: Schema.optional(Schema.String),
  className: Schema.optional(Schema.String)
})

export type UserAvatarProps = typeof UserAvatarPropsSchema.Type

function loadingAvatar<Msg>(h: Html.H<Msg>, className: string | undefined) {
  return h.span
    .attrs({ role: "status", "aria-label": "Loading user" })
    .class(
      "block size-8 shrink-0 animate-pulse rounded-full bg-muted",
      className
    )
}

function identityAvatar<Msg>(
  h: Html.H<Msg>,
  { className, user, fallback }: UserAvatarProps
) {
  const label = user?.displayUsername || user?.name || user?.email || "Account"
  const identity = user?.username || user?.name || user?.email
  const initials =
    identity &&
    Array.take(globalThis.Array.from(identity), 2).join("").toUpperCase()

  return Avatar(h, {
    props: user?.image
      ? { src: user.image, referrerPolicy: "no-referrer" }
      : {},
    view: (avatar) =>
      avatar
        .root(h.span)
        .class(
          "relative flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm text-foreground",
          user && "overflow-hidden",
          !user &&
            "after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten",
          className
        )
        .children(
          avatar.image(
            h.img.attr("alt", label).class("size-full object-cover")
          ),
          avatar
            .fallback(h.span.attrs({ role: "img", "aria-label": label }))
            ?.class(
              "text-muted-foreground",
              !user &&
                "flex size-full items-center justify-center rounded-full bg-muted"
            )
            .children(
              fallback ||
                initials ||
                h.svg
                  .attrs({
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    "stroke-width": "2",
                    "stroke-linecap": "round",
                    "aria-hidden": "true"
                  })
                  .class("size-4")
                  .children(
                    h.circle.attrs({ cx: "12", cy: "8", r: "5" }),
                    h.path.attr("d", "M20 21a8 8 0 0 0-16 0")
                  )
            )
        )
  })
}

export function renderUserAvatar<Msg>(h: Html.H<Msg>, props: UserAvatarProps) {
  return props.isPending && !props.user
    ? loadingAvatar(h, props.className)
    : identityAvatar(h, props)
}

export const UserAvatar = Html.component({
  name: "UserAvatar",
  props: UserAvatarPropsSchema,
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => renderUserAvatar(h, h.props)
})
