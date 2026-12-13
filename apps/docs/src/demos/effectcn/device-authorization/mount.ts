// oxlint-disable-next-line import/no-unassigned-import -- register only the preview font faces
import "@fontsource-variable/inter"
import { startPreview } from "../../../../../../examples/effectcn-example/src/stories/device-authorization/inline-preview"
import css from "./preview.css?inline"

const styles = css.replaceAll(":root", ".preview-root")

export function mount(element: HTMLElement) {
  const root = element.shadowRoot ?? element.attachShadow({ mode: "open" })
  const style = document.createElement("style")
  style.textContent = styles
  const canvas = document.createElement("div")
  canvas.className =
    "preview-root flex min-h-[348px] w-full items-center justify-center bg-background p-4 text-foreground sm:p-10"
  const host = document.createElement("div")
  // Document shortcuts see the shadow host instead of the focused code input.
  canvas.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLInputElement) event.stopPropagation()
  })
  canvas.append(host)
  root.replaceChildren(style, canvas)
  const syncTheme = () => {
    canvas.dataset["mode"] = document.documentElement.classList.contains("dark")
      ? "dark"
      : "light"
  }
  syncTheme()
  const observer = new MutationObserver(syncTheme)
  observer.observe(document.documentElement, { attributeFilter: ["class"] })
  const stop = startPreview(host)
  return () => {
    observer.disconnect()
    stop()
    root.replaceChildren()
  }
}
