import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import type { OrganizationLifecycleAction } from "./lifecycle-commands"
import { organizationMark } from "./presentation"

export const lifecycleIdentityFields = {
  name: Schema.String,
  slug: Schema.optionalKey(Schema.String),
  logo: Schema.optionalKey(Schema.NullOr(Schema.String))
}

const props = Schema.Struct({
  ...lifecycleIdentityFields,
  pending: Schema.optionalKey(Schema.Boolean),
  failed: Schema.optionalKey(Schema.Boolean)
})
export type OrganizationLifecycleDialogProps = typeof props.Type

export const OrganizationLifecycleDialogEvent = UiSchema.TaggedEnum({
  Dismissed: {},
  Confirmed: {}
})

export const lifecycleCopy = {
  leave: {
    title: "Leave organization",
    description:
      "Leave this organization and lose access to its data and resources. You'll need a new invitation to rejoin.",
    success: "You left the organization",
    icon: "M10 17l5-5-5-5m5 5H3m9-8h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"
  },
  delete: {
    title: "Delete organization",
    description:
      "Permanently delete this organization and all of its data. All members will lose access and this cannot be undone.",
    success: "Organization deleted successfully",
    icon: "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4m0 4h.01"
  }
} as const

const actionStyle =
  "h-auto min-h-8 rounded-lg px-2.5 py-1 text-sm whitespace-normal wrap-anywhere outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"

export const makeLifecycleDialog = (
  name: string,
  action: OrganizationLifecycleAction
) => {
  const copy = lifecycleCopy[action]
  const Def = Html.component({
    name,
    props,
    model: Schema.Null,
    message: OrganizationLifecycleDialogEvent,
    events: OrganizationLifecycleDialogEvent,
    restore: false
  })

  const header = Def.fragment((h) =>
    h.div
      .class(
        "grid min-w-0 justify-items-center gap-1.5 text-center sm:grid-cols-[auto_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:justify-items-start sm:gap-x-4 sm:text-left"
      )
      .children(
        h.span
          .class(
            "mb-2 grid size-10 place-items-center rounded-md bg-destructive/10 text-destructive sm:row-span-2"
          )
          .children(
            h.svg
              .attrs({
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                "stroke-width": "2",
                "stroke-linejoin": "round",
                "stroke-linecap": "round",
                "aria-hidden": "true"
              })
              .class("size-6")
              .children(h.path.attr("d", copy.icon))
          ),
        h.h2
          .id(h.id("title"))
          .class("text-base font-medium sm:col-start-2")
          .children(copy.title),
        h.p
          .id(h.id("description"))
          .class(
            "text-sm text-balance text-muted-foreground sm:col-start-2 md:text-pretty"
          )
          .children(copy.description)
      )
  )

  const identity = Def.fragment((h) =>
    card(h).children(
      cardContent(h)
        .class("flex min-w-0 items-center gap-2")
        .children(
          organizationMark(h, true, h.props),
          h.div
            .class("grid min-w-0")
            .children(
              h.p
                .class("leading-tight font-medium wrap-anywhere")
                .children(h.props.name),
              h.props.slug &&
                h.p
                  .class(
                    "font-mono text-xs/tight wrap-anywhere text-muted-foreground"
                  )
                  .children(h.props.slug)
            )
        )
    )
  )

  const footer = Def.fragment((h) =>
    h.div
      .class(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
      )
      .children(
        h.button
          .attrs({ type: "button", autofocus: "" })
          .class(buttonVariants({ variant: "outline", class: actionStyle }))
          .disabled(h.props.pending === true)
          .on("click", OrganizationLifecycleDialogEvent.Dismissed())
          .children("Cancel"),
        h.button
          .attrs({
            type: "submit",
            "data-loading": h.props.pending ? "" : undefined
          })
          .class(buttonVariants({ variant: "destructive", class: actionStyle }))
          .disabled(h.props.pending === true)
          .children(copy.title)
      )
  )

  return Def.make({
    init: () => null,
    update: ($, event) => ($.props.pending ? $ : $.emit(event)),
    view: (h) =>
      h.dialog
        .modal(true)
        .class(
          "fixed inset-0 m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-xs overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs sm:max-w-sm"
        )
        .attrs({
          role: "alertdialog",
          "aria-labelledby": h.id("title"),
          "aria-describedby": h.id("description")
        })
        .on("cancel", OrganizationLifecycleDialogEvent.Dismissed(), {
          preventDefault: "always"
        })
        .children(
          h.form
            .class(
              "flex min-w-0 flex-col",
              action === "leave" ? "gap-4" : "gap-6"
            )
            .attrs({
              "aria-labelledby": h.id("title"),
              "aria-busy": h.props.pending ? "true" : undefined
            })
            .on("submit", OrganizationLifecycleDialogEvent.Confirmed(), {
              preventDefault: "always"
            })
            .children(
              header(h),
              identity(h),
              h.props.failed &&
                h.p
                  .attr("role", "alert")
                  .class("text-sm text-destructive")
                  .children(
                    "Could not complete this organization action. Try again."
                  ),
              footer(h)
            )
        )
  })
}
