import { Effect, Fiber, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { Select } from "effect/ui/kit"
import type { OAuthProviderLocalization } from "@better-auth-ui/core/plugins/oauth-provider"

const Type = Schema.Literals(["web", "native"])
const Message = UiSchema.TaggedEnum({
  OpenedOptions: {},
  ClosedOptions: {},
  PickedType: { value: Type }
})
const ApplicationType = Html.component({
  name: "OAuthApplicationType",
  props: Schema.Struct({
    initial: Type,
    label: Schema.String,
    web: Schema.String,
    native: Schema.String
  }),
  model: Schema.Struct({ open: Schema.Boolean, value: Type }),
  message: Message,
  restore: false
}).make({
  init: ($) => ({ open: false, value: $.props.initial }),
  update: {
    OpenedOptions: ($) => $.evolve({ open: true }),
    ClosedOptions: ($) => $.evolve({ open: false }),
    PickedType: ($, { value }) => $.evolve({ open: false, value })
  },
  view: (h, model) => {
    const items = [
      { value: "web", label: h.props.web },
      { value: "native", label: h.props.native }
    ]
    return Select(h, {
      props: {
        open: model.open,
        value: model.value,
        items,
        name: "applicationType"
      },
      onEmit: {
        RequestedOpen: () => Message.OpenedOptions(),
        RequestedClose: () => Message.ClosedOptions(),
        Picked: ({ value }) =>
          Message.PickedType({ value: value === "native" ? "native" : "web" }),
        Settled: () => undefined
      },
      view: (select) =>
        h.div.class("grid gap-2").children(
          select
            .label(h.div)
            .class("text-sm leading-snug font-medium")
            .children(h.props.label),
          select
            .trigger(h.button)
            .class(
              "flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
            )
            .children(
              select.value(h.span),
              select.icon(h.span).children(
                h.svg
                  .attrs({
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    "stroke-width": "2",
                    "aria-hidden": "true"
                  })
                  .class("size-4 text-muted-foreground")
                  .children(h.path.attr("d", "m6 9 6 6 6-6"))
              )
            ),
          select
            .positioner(h.div)
            .class("m-0 overflow-visible border-0 bg-transparent p-0")
            .children(
              select
                .popup(h.div)
                .class(
                  "min-w-[var(--anchor-width)] overflow-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
                )
                .children(
                  items.map(({ value, label }) =>
                    select
                      .item({ element: h.div, value })
                      .class(
                        "relative flex w-full items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground"
                      )
                      .children(
                        select.itemText(h.div).children(label),
                        select
                          .itemIndicator({ element: h.span, value })
                          ?.class("absolute right-2")
                          .children("✓")
                      )
                  )
                )
            )
        )
    })
  }
})

export function applicationTypeField(
  container: HTMLElement,
  options: {
    initial: typeof Type.Type
    l: OAuthProviderLocalization
    dialog: HTMLDialogElement
  }
) {
  const fiber = Effect.runFork(
    Effect.scoped(
      BrowserHost.mountEffect(
        ApplicationType,
        {
          initial: options.initial,
          label: options.l.applicationType,
          web: options.l.webApplication,
          native: options.l.nativeApplication
        },
        container
      ).pipe(Effect.andThen(Effect.never))
    )
  )
  options.dialog.addEventListener(
    "close",
    () => {
      Effect.runFork(Fiber.interrupt(fiber))
    },
    { once: true }
  )
}
