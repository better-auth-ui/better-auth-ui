import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { buttonVariants } from "#ui/button"
import type { PersonalApiKeyAdapter, PersonalOptionsResolved } from "./client"
import { KeyExpiration, personalApiKeysPath } from "./contract"

export const dialogStyle =
  "fixed inset-0 m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border bg-card p-5 text-card-foreground shadow-xl backdrop:bg-black/50"
export const inputStyle =
  "w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm"

export function postPersonalKey(body: object, signal: AbortSignal) {
  return fetch(personalApiKeysPath, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  })
}

// Neither the value nor the reveal nodes are part of an Effect UI view, message,
// command or mount argument. A rendered replay has no copy of an issued key.
function showOneTimeKey(
  doc: Document,
  key: { value: string },
  trigger: HTMLElement | null,
  labels?: PersonalOptionsResolved["localization"]
) {
  const dialog = doc.createElement("dialog")
  const title = doc.createElement("h3")
  const warning = doc.createElement("p")
  const controls = doc.createElement("div")
  const secret = doc.createElement("input")
  const reveal = doc.createElement("button")
  const copy = doc.createElement("button")
  const done = doc.createElement("button")
  const feedback = doc.createElement("p")
  const listeners = new AbortController()
  const { signal } = listeners

  const dismiss = () => {
    if (signal.aborted) return
    key.value = ""
    secret.value = ""
    listeners.abort()
    dialog.close()
    dialog.remove()
    if (trigger?.isConnected) trigger.focus()
  }

  dialog.className = dialogStyle
  dialog.setAttribute("aria-label", labels?.newApiKey ?? "New API key")
  title.className = "font-semibold"
  title.textContent = labels?.newApiKey ?? "New API key"
  warning.className = "my-3 text-sm text-muted-foreground"
  warning.textContent =
    labels?.newApiKeyWarning ??
    "Save this API key now. You won't be able to see it again after closing this dialog."
  controls.className = "flex flex-wrap gap-2"
  secret.className = `${inputStyle} mb-3 font-mono`
  secret.setAttribute("aria-label", "Issued API key")
  secret.autocomplete = "off"
  secret.spellcheck = false
  secret.readOnly = true

  reveal.type = "button"
  copy.type = "button"
  done.type = "button"
  reveal.textContent = "Reveal key"
  copy.textContent = "Copy API key"
  done.textContent = labels?.dismissNewKey ?? "Done"
  const outline = buttonVariants({ variant: "outline" })
  reveal.className = outline
  copy.className = outline
  done.className = buttonVariants()
  feedback.className = "mt-2 text-sm"
  feedback.setAttribute("role", "status")
  controls.append(reveal, done)
  dialog.append(title, warning, controls, feedback)

  reveal.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted || signal.aborted) return
      secret.value = key.value
      controls.before(secret)
      reveal.replaceWith(copy)
      copy.focus()
    },
    { signal }
  )
  copy.addEventListener(
    "click",
    (event) => {
      if (!event.isTrusted || signal.aborted) return
      void (async () => {
        try {
          if (!doc.defaultView?.navigator.clipboard)
            throw new Error("Clipboard unavailable")
          await doc.defaultView.navigator.clipboard.writeText(key.value)
          if (!signal.aborted) feedback.textContent = "Copied to clipboard"
        } catch {
          if (!signal.aborted)
            feedback.textContent = "Could not copy the API key."
        }
      })()
    },
    { signal }
  )
  done.addEventListener("click", dismiss, { signal })
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault()
      dismiss()
    },
    { signal }
  )
  dialog.addEventListener("close", dismiss, { signal })
  doc.defaultView?.addEventListener("pagehide", dismiss, { signal })
  doc.body.append(dialog)
  try {
    dialog.showModal()
  } catch {
    dismiss()
  }
  return dismiss
}

const isExpiration = Schema.is(KeyExpiration)
type IssueStatus = "started" | "created" | "failed" | "signed-out"

function listenForIssue(
  form: HTMLFormElement,
  triggerId: string,
  report: (status: IssueStatus) => void,
  adapter?: PersonalApiKeyAdapter
) {
  const life = new AbortController()
  const doc = form.ownerDocument
  let pending: AbortController | undefined
  let dismissReveal: (() => void) | undefined
  const discard = () => {
    pending?.abort()
    dismissReveal?.()
    dismissReveal = undefined
  }

  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault()
      if (!event.isTrusted || pending || !form.closest("dialog")?.open) return
      const values = new FormData(form)
      const name = values.get("name")
      const expiration = values.get("expiration")
      if (typeof name !== "string" || (!adapter && !isExpiration(expiration)))
        return
      const issuance = new AbortController()
      pending = issuance
      report("started")
      void (async () => {
        try {
          const reveal = (value: string) => {
            if (issuance.signal.aborted) return
            form.reset()
            dismissReveal?.()
            dismissReveal = showOneTimeKey(
              doc,
              { value },
              doc.querySelector<HTMLElement>(`#${CSS.escape(triggerId)}`),
              adapter?.options.localization
            )
          }
          if (adapter) {
            const configId = values.get("configId")
            if (
              adapter.configurations?.length &&
              typeof configId !== "string"
            ) {
              report("failed")
              return
            }
            const status = await adapter.issue(
              name,
              expiration,
              issuance.signal,
              reveal,
              typeof configId === "string" ? configId : undefined
            )
            if (!issuance.signal.aborted) report(status)
            return
          }
          const response = await postPersonalKey(
            { action: "create", expiration, name },
            issuance.signal
          )
          if (response.status !== 201) {
            await response.body?.cancel()
            report(response.status === 401 ? "signed-out" : "failed")
            return
          }
          const body: unknown = await response.json()
          if (issuance.signal.aborted) return
          if (
            !body ||
            typeof body !== "object" ||
            !("key" in body) ||
            typeof body.key !== "string" ||
            body.key.length === 0
          ) {
            report("failed")
            return
          }
          reveal(body.key)
          report("created")
        } catch {
          if (!issuance.signal.aborted) report("failed")
        } finally {
          pending = undefined
        }
      })()
    },
    { signal: life.signal }
  )
  doc.defaultView?.addEventListener(
    "pagehide",
    () => {
      if (pending) report("failed")
      discard()
    },
    { signal: life.signal }
  )
  return () => {
    life.abort()
    discard()
  }
}

export function makeCaptureIssuance(adapter?: PersonalApiKeyAdapter) {
  return Mount.makeStream(
    "CapturePersonalKeyIssuance",
    { args: { triggerId: Schema.String } },
    (node: HTMLFormElement, { triggerId }) =>
      Stream.callback<IssueStatus>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() =>
            listenForIssue(
              node,
              triggerId,
              (status) => {
                Queue.offerUnsafe(queue, status)
              },
              adapter
            )
          ),
          (dispose) => Effect.sync(dispose)
        )
      )
  )
}
