// oxlint-disable-next-line import/no-unassigned-import -- register only the preview font faces, not the catalog stylesheet
import "@fontsource-variable/inter"
import { startPreview } from "../../../../../../examples/effectcn-example/src/stories/passkey/inline-preview"
import css from "./preview.css?inline"

// Use a local theme root in place of the catalog document's :root. The
// stylesheet (including Tailwind preflight) never enters the docs document.
const styles = css.replaceAll(":root", ".preview-root")

export function mount(element: HTMLElement, kind: "sign-in" | "passkeys") {
  const root = element.shadowRoot ?? element.attachShadow({ mode: "open" })
  const style = document.createElement("style")
  style.textContent = styles
  const canvas = document.createElement("div")
  canvas.className =
    "preview-root flex min-h-[348px] w-full items-center justify-center bg-background p-4 text-foreground sm:p-10"
  if (kind === "sign-in") {
    canvas.classList.replace("min-h-[348px]", "min-h-[543px]")
    canvas.classList.add("sm:min-h-[591px]")
  }
  const host = document.createElement("div")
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
  const stop = startPreview(host, kind)
  return () => {
    observer.disconnect()
    stop()
    root.replaceChildren()
  }
}
