// oxlint-disable-next-line import/no-unassigned-import -- load only the preview font faces
import "@fontsource-variable/inter"
import { startPreview } from "../../../../../../examples/effectcn-example/src/stories/multi-session/inline-preview"
import css from "./preview.css?inline"

const styles = css.replaceAll(":root", ".preview-root")

// AccountImage accepts small inline images, not remote profile URLs.
export async function loadAvatar() {
  const avatar = new Image()
  avatar.src = "/avatars/daveycodez.png"
  try {
    await avatar.decode()
    const canvas = document.createElement("canvas")
    canvas.width = 48
    canvas.height = 48
    const context = canvas.getContext("2d")
    if (!context) return null
    context.drawImage(avatar, 0, 0, 48, 48)
    const image = canvas.toDataURL("image/jpeg", 0.8)
    return image.length <= 4096 ? image : null
  } catch {
    return null
  }
}

// Menu looks up focus targets on ownerDocument, which cannot see shadow IDs.
// Follow the kit's own highlight and close decisions within this preview.
function observeMenuFocus(root: ShadowRoot) {
  const observer = new MutationObserver((changes) => {
    const highlighted = root.querySelector<HTMLElement>(
      '[role="menuitem"][data-highlighted]:not([aria-expanded="true"]):not([inert] *)'
    )
    const closed = changes.find(
      ({ attributeName, target }) =>
        attributeName === "aria-expanded" &&
        target instanceof HTMLElement &&
        target.getAttribute("aria-expanded") === "false"
    )
    const target = highlighted ?? closed?.target
    if (target instanceof HTMLElement && target !== root.activeElement) {
      target.focus({ preventScroll: true })
    }
  })
  observer.observe(root, {
    subtree: true,
    attributeFilter: ["data-highlighted", "aria-expanded"]
  })
  return observer
}

export function mount(
  element: HTMLElement,
  options: {
    readonly kind: "user-button" | "manage-accounts"
    readonly image: string | null
  }
) {
  const root = element.shadowRoot ?? element.attachShadow({ mode: "open" })
  const style = document.createElement("style")
  style.textContent = styles
  const canvas = document.createElement("div")
  canvas.className =
    "preview-root flex min-h-[348px] w-full items-center justify-center rounded-xl bg-background p-4 text-foreground sm:p-10"
  const host = document.createElement("div")
  host.className = options.kind === "manage-accounts" ? "w-full" : "max-w-full"
  host.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a"))
      event.preventDefault()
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
  const focus = observeMenuFocus(root)
  const stop = startPreview(host, options)
  return () => {
    focus.disconnect()
    observer.disconnect()
    stop()
    root.replaceChildren()
  }
}
