import { Effect, Queue, type Schema, Stream } from "effect"
import { type Command, Mount } from "effect/ui"
import { paths } from "./presentation"
import { buttonVariants } from "#ui/button"
import type { OAuthProviderLocalization } from "@better-auth-ui/core/plugins/oauth-provider"

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  classes: string,
  text?: string
) {
  const el = document.createElement(tag)
  el.className = classes
  if (text !== undefined) el.textContent = text
  return el
}

export function footerButtonClass(
  variant: "default" | "outline" | "destructive" = "default"
) {
  return buttonVariants({
    variant,
    class:
      variant === "outline"
        ? "h-8 rounded-lg border-transparent px-2.5 text-sm shadow-none hover:bg-muted dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
        : "h-8 rounded-lg px-2.5 text-sm"
  })
}

const dialogIcon = (name: keyof typeof paths, classes: string) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", classes)
  const path = document.createElementNS(svg.namespaceURI, "path")
  path.setAttribute("d", paths[name])
  svg.append(path)
  return svg
}

export function openDialog(
  trigger: HTMLButtonElement,
  opts: {
    title: string
    description: string
    titleIcon?: "code" | "edit" | "plus"
    alert?: boolean
    shield?: boolean
    dismissed?: () => void
    signal: AbortSignal
  }
) {
  const dialog = element(
    "dialog",
    `fixed inset-0 m-auto w-full max-h-[90dvh] overflow-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 backdrop:bg-black/10 backdrop:backdrop-blur-xs sm:max-w-sm ${opts.alert ? "max-w-xs" : "max-w-[calc(100%-2rem)]"}`
  )
  const body = element("div", "grid gap-4")
  const header = element(
    "header",
    opts.alert
      ? "grid place-items-center gap-1.5 text-center sm:place-items-start sm:text-left"
      : "grid gap-2"
  )
  if (opts.shield) {
    const media = element(
      "div",
      "mb-2 grid size-10 place-items-center rounded-md bg-muted sm:row-span-2"
    )
    media.append(
      dialogIcon("shieldOff", "size-6 fill-none stroke-current stroke-2")
    )
    header.classList.add("sm:grid-cols-[auto_1fr]", "sm:gap-x-4")
    header.append(media)
  }
  const title = element(
    "h3",
    opts.titleIcon
      ? "flex items-center gap-2 font-heading text-base leading-none font-medium"
      : "text-base font-semibold",
    opts.title
  )
  if (opts.titleIcon)
    title.prepend(
      dialogIcon(opts.titleIcon, "size-6 fill-none stroke-current stroke-2")
    )
  header.append(
    title,
    element("p", "text-sm text-muted-foreground", opts.description)
  )
  const footer = element(
    "footer",
    "-mx-4 -mb-4 mt-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
  )
  const alert = element("p", "text-sm text-destructive")
  alert.setAttribute("role", "alert")
  let pending = false
  dialog.setAttribute("aria-label", opts.title)
  dialog.setAttribute("aria-description", opts.description)
  if (opts.alert) dialog.setAttribute("role", "alertdialog")
  body.append(header)
  dialog.append(body, alert, footer)
  trigger.after(dialog)
  const close = () => {
    dialog.close()
    dialog.remove()
    opts.signal.removeEventListener("abort", close)
    if (trigger.isConnected && !opts.signal.aborted) trigger.focus()
  }
  opts.signal.addEventListener("abort", close, { once: true })
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault()
    if (!pending) {
      close()
      opts.dismissed?.()
    }
  })
  dialog.addEventListener("click", (e) => {
    if (opts.alert || pending || e.target !== dialog) return
    const b = dialog.getBoundingClientRect()
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      close()
  })
  const buttons = () =>
    Array.from(
      dialog.querySelectorAll<HTMLElement>(
        "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)"
      )
    )
  dialog.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return
    const controls = buttons()
    const first = controls[0],
      last = controls.at(-1)
    if (
      (e.shiftKey && document.activeElement === first) ||
      (!e.shiftKey && document.activeElement === last)
    ) {
      e.preventDefault()
      ;(e.shiftKey ? last : first)?.focus()
    }
  })
  const button = (
    label: string,
    variant: "default" | "outline" | "destructive",
    click: () => void
  ) => {
    const b = element("button", footerButtonClass(variant), label)
    b.type = "button"
    b.addEventListener("click", click)
    footer.append(b)
    return b
  }
  const run = async (work: () => Promise<void>, failure: string) => {
    if (pending || !dialog.open || opts.signal.aborted) return
    pending = true
    alert.textContent = ""
    const controls = Array.from(dialog.querySelectorAll("button"))
    controls.forEach((b) => {
      b.disabled = true
    })
    try {
      await work()
    } catch {
      if (dialog.isConnected) alert.textContent = failure
    } finally {
      pending = false
      controls.forEach((b) => {
        b.disabled = false
      })
    }
  }
  return {
    dialog,
    body,
    footer,
    button,
    close,
    run,
    show: () => {
      dialog.showModal()
    }
  }
}

export function confirmChange(
  trigger: HTMLButtonElement,
  options: {
    title: string
    description: string
    label: string
    clientName?: string
    destructive: boolean
    signal: AbortSignal
    l: OAuthProviderLocalization
    submit: () => Promise<void>
    dismissed?: () => void
    success: () => void
  }
) {
  const modal = openDialog(trigger, {
    ...options,
    alert: true,
    shield: !!options.clientName
  })
  if (options.clientName)
    modal.body.append(element("p", "text-sm font-medium", options.clientName))
  modal.button(options.l.cancel, "outline", () => {
    modal.close()
    options.dismissed?.()
  })
  modal.button(
    options.label,
    options.destructive ? "destructive" : "default",
    () =>
      void modal.run(async () => {
        await options.submit()
        if (options.signal.aborted) return
        modal.close()
        options.success()
      }, options.l.tryAgain)
  )
  modal.show()
}

// Only the refresh notification crosses into Effect history; dialog controls and one-time secrets never do.
export function actionMount<A extends Schema.Struct.Fields>(
  name: string,
  args: A,
  activate: (
    button: HTMLButtonElement,
    args: Schema.Struct<Command.ArgsFields<A>>["Type"],
    signal: AbortSignal,
    changed: () => void
  ) => void
) {
  return Mount.makeStream(
    name,
    { args },
    (node: HTMLButtonElement, initial, changes) =>
      Stream.callback<true>((queue) =>
        Effect.gen(function* () {
          // A keyed row retains its button after refetch. Read the latest mount args when opening a new dialog.
          let value = initial
          yield* changes.pipe(
            Stream.runForEach((next) =>
              Effect.sync(() => {
                value = next
              })
            ),
            Effect.forkScoped
          )
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              const life = new AbortController()
              node.addEventListener(
                "click",
                () => {
                  if (
                    !node.isConnected ||
                    node.disabled ||
                    node.nextElementSibling instanceof HTMLDialogElement
                  )
                    return
                  activate(node, value, life.signal, () => {
                    if (!life.signal.aborted) Queue.offerUnsafe(queue, true)
                  })
                },
                { signal: life.signal }
              )
              return life
            }),
            (life) =>
              Effect.sync(() => {
                life.abort()
              })
          )
        })
      )
  )
}
