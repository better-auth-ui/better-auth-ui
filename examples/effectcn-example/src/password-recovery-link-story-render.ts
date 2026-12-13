import { Effect, Fiber, Layer } from "effect"

const tag = "effect-kit-recovery-link-preview"

class LinkRecoveryPreview extends HTMLElement {
  connectedCallback() {
    this.dispatchEvent(new Event("preview-connect"))
  }

  disconnectedCallback() {
    this.dispatchEvent(new Event("preview-disconnect"))
  }
}

if (!customElements.get(tag)) customElements.define(tag, LinkRecoveryPreview)

export function preview(mount: (host: HTMLElement) => Layer.Layer<never>) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const element = document.createElement(tag)
  element.className = "contents"
  canvas.append(element)

  let stop: (() => void) | undefined
  element.addEventListener("preview-connect", () => {
    const host = document.createElement("div")
    host.className = "contents"
    element.replaceChildren(host)

    const fiber = Effect.runFork(Layer.launch(mount(host)))
    stop = () => {
      Effect.runFork(Fiber.interrupt(fiber))
    }
  })

  element.addEventListener("preview-disconnect", () => {
    stop?.()
    stop = undefined
  })

  return canvas
}
