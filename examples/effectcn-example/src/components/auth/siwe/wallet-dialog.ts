import type { SiweLocalization } from "@better-auth-ui/core/plugins/siwe"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"

export const walletCancelRef = Html.ref("siwe-dialog-cancel", "button")
export const walletConfirmRef = Html.ref("siwe-dialog-confirm", "button")

export function walletIcon<Msg>(h: Html.H<Msg>, size: string) {
  return h.svg
    .class(size)
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .children(
      h.path.attr(
        "d",
        "M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6 M21 12h-4a2 2 0 0 0 0 4h4"
      )
    )
}

export function walletDialog<Msg>(
  h: Html.H<Msg>,
  {
    address,
    labels,
    cancelLabel,
    cancel,
    confirm,
    wrappedTab
  }: {
    address: string
    labels: SiweLocalization
    cancelLabel: string
    cancel: Msg
    confirm: Msg
    wrappedTab: (reverse: boolean) => Msg
  }
) {
  const boundaryButton = (reverse: boolean) =>
    h.button
      .ref(reverse ? walletCancelRef : walletConfirmRef)
      .on(
        "keydown",
        ({ key, shift, ctrl, alt, meta }) =>
          key === "Tab" && shift === reverse && !ctrl && !alt && !meta
            ? wrappedTab(reverse)
            : undefined,
        { preventDefault: true }
      )
  return h.dialog
    .modal(true)
    .class(
      "fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xs overflow-y-auto rounded-[14px] bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs sm:max-w-sm"
    )
    .attrs({
      role: "alertdialog",
      "aria-labelledby": h.id("remove-title"),
      "aria-describedby": `${h.id("remove-warning")} ${h.id("remove-address")}`
    })
    .on("cancel", cancel, { preventDefault: true })
    .children(
      h.div.class("grid min-w-0 gap-4").children(
        h.div
          .class(
            "grid place-items-center gap-1.5 text-center sm:grid-cols-[auto_1fr] sm:place-items-start sm:gap-x-4 sm:text-left"
          )
          .children(
            h.div
              .class(
                "mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:row-span-2"
              )
              .children(walletIcon(h, "size-6")),
            h.h3
              .id(h.id("remove-title"))
              .class("text-base font-medium")
              .children(labels.removeWalletTitle),
            h.p
              .id(h.id("remove-warning"))
              .class(
                "text-sm text-balance text-muted-foreground sm:col-start-2 md:text-pretty"
              )
              .children(labels.removeWalletWarning)
          ),
        h.code
          .id(h.id("remove-address"))
          .class("min-w-0 rounded-lg bg-muted p-3 text-xs break-all")
          .children(address),
        h.div
          .class(
            "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
          )
          .children(
            Button(h, {
              element: boundaryButton(true),
              variant: "outline",
              class: "h-8 rounded-lg px-2.5 text-sm dark:bg-input/30",
              props: { type: "button" },
              onPress: cancel
            })
              .attr("autofocus", "")
              .children(cancelLabel),
            Button(h, {
              element: boundaryButton(false),
              variant: "destructive",
              class:
                "h-8 rounded-lg bg-destructive/10 px-2.5 text-sm text-destructive hover:bg-destructive/20 dark:bg-destructive/20",
              props: { type: "button" },
              onPress: confirm
            }).children(labels.removeWallet)
          )
      )
    )
}
