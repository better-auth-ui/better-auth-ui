import { Array } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import {
  Toast,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastIcon,
  ToastText,
  ToastTitle,
  ToastViewport
} from "#ui/toast"

export function toaster<Msg, R>(
  h: Html.H<Msg>,
  view: () => View.Content<Msg, R>
) {
  return ToastProvider(h, {
    view: (parts) =>
      h.div.class("contents").children(
        view(),
        ToastViewport(h, parts, {
          class:
            "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        }).children(
          Array.map(parts.toasts, (toast) =>
            Toast(h, parts, toast).children(
              ToastContent(h, parts, toast).children(
                ToastIcon(h, toast),
                ToastText(h, { class: "wrap-anywhere" }).children(
                  ToastTitle(h, parts, toast),
                  toast.description !== undefined &&
                    ToastDescription(h, parts, toast)
                ),
                // Loading is a visual state, not a restriction on dismissal.
                ToastClose(h, parts, toast)
              )
            )
          )
        )
      )
  })
}

export { toaster as Toaster }
