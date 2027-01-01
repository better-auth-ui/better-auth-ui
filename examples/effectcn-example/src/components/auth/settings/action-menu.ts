import { Array, Option } from "effect"
import { Menu } from "effect/ui/kit"
import { AccountFormDef, Message } from "./shared-definition"

import { accountButtonClass, type buttonVariants } from "./styles"

export { accountButtonClass } from "./styles"

const ellipsis = AccountFormDef.fragment((h) =>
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
    .class("size-4")
    .children(
      h.circle.attrs({ cx: "12", cy: "12", r: "1" }),
      h.circle.attrs({ cx: "19", cy: "12", r: "1" }),
      h.circle.attrs({ cx: "5", cy: "12", r: "1" })
    )
)

type MenuAction = {
  readonly value: string
  readonly label: string
  readonly disabled?: boolean
  readonly message: typeof Message.Type
}

export const actionMenu = AccountFormDef.fragment(
  (
    h,
    options: {
      readonly id: string
      readonly label: string
      readonly triggerText?: string
      readonly variant: keyof typeof buttonVariants
      readonly pending: boolean
      readonly maybeOpen: Option.Option<string>
      readonly actions: readonly MenuAction[]
    }
  ) =>
    Menu(h, {
      key: options.id,
      props: {
        open:
          !options.pending &&
          Option.exists(options.maybeOpen, (id) => id === options.id),
        items: options.actions,
        disabled: options.pending,
        align: "end",
        sideOffset: 4
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedMenu({ id: options.id }),
        RequestedClose: () => Message.ClosedMenu({ id: options.id }),
        Picked: ({ value }) =>
          Option.match(
            Array.findFirst(
              options.actions,
              (action) => action.value === value && !action.disabled
            ),
            {
              onNone: () => undefined,
              onSome: (action) => action.message
            }
          ),
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined
      },
      view: (menu) =>
        h.div.class("inline-flex").children(
          menu
            .trigger({
              element: h.button.attrs({
                type: "button",
                "aria-label": options.label
              })
            })
            .class(
              accountButtonClass(
                options.variant,
                options.triggerText ? "sm" : "icon"
              )
            )
            .children(options.triggerText ?? ellipsis(h)),
          menu
            .positioner(h.div.class("m-0 border-0 bg-transparent p-0"))
            .children(
              menu
                .popup(h.div)
                .class(
                  "min-w-36 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  ...Array.map(options.actions, ({ label, value }) =>
                    menu
                      .item({ element: h.div, value })
                      .class(
                        "cursor-default rounded-md px-2 py-1.5 text-sm outline-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                      )
                      .children(label)
                  )
                )
            )
        )
    })
)
