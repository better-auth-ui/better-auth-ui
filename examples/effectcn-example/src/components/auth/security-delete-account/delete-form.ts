import { Effect, Option, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { deleteBinding, type DeleteTransport } from "../delete-user-plugin"

export const DeleteProgress = Schema.Literals([
  "started",
  "failed",
  "deleted",
  "verification-sent",
  "reauthentication-required"
])

type Progress = typeof DeleteProgress.Type

// The password lives only in the DOM control and the direct fetch, not in the
// model, a form event payload, or the arguments/results of a traced command.
function listenForDelete(
  form: HTMLFormElement,
  needsPassword: boolean,
  deleteAccount: DeleteTransport["Service"]["submit"],
  labels: { showPassword: string; hidePassword: string },
  report: (progress: Progress) => void
) {
  const life = new AbortController()
  const { signal } = life
  const input = form.querySelector<HTMLInputElement>("[data-current-password]")
  const toggle = form.querySelector<HTMLButtonElement>("[data-toggle-password]")
  let submitting = false
  const hide = () => {
    if (!input || !toggle) return
    input.type = "password"
    delete toggle.dataset["visible"]
    toggle.title = labels.showPassword
    toggle.setAttribute("aria-label", labels.showPassword)
  }
  toggle?.addEventListener(
    "click",
    () => {
      if (!input || submitting) return
      if (input.type === "password") {
        input.type = "text"
        toggle.dataset["visible"] = ""
        toggle.title = labels.hidePassword
        toggle.setAttribute("aria-label", labels.hidePassword)
      } else hide()
    },
    { signal }
  )
  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault()
      if (!event.isTrusted || submitting || !form.closest("dialog")?.open)
        return
      const password = needsPassword ? input?.value : undefined
      if (needsPassword && !password) return
      if (input) input.value = ""
      hide()
      submitting = true
      report("started")
      void deleteAccount(password, signal)
        .then(
          (result) => {
            if (!signal.aborted) report(result)
          },
          () => {
            if (!signal.aborted) report("failed")
          }
        )
        .finally(() => {
          submitting = false
        })
    },
    { signal }
  )
  const dispose = () => {
    if (input) input.value = ""
    hide()
    life.abort()
  }
  form.ownerDocument.defaultView?.addEventListener("pagehide", dispose, {
    signal
  })
  return dispose
}

export const CaptureDelete = Mount.makeStream(
  "CaptureDeleteAccount",
  { args: { needsPassword: Schema.Boolean } },
  (node: HTMLFormElement, { needsPassword }) =>
    Stream.unwrap(
      deleteBinding.pipe(
        Effect.map((maybeBinding) => {
          if (Option.isNone(maybeBinding)) return Stream.empty
          const { transport, localization } = maybeBinding.value
          return Stream.callback<Progress>((queue) =>
            Effect.acquireRelease(
              Effect.sync(() =>
                listenForDelete(
                  node,
                  needsPassword,
                  transport.submit,
                  localization.auth,
                  (progress) => {
                    Queue.offerUnsafe(queue, progress)
                  }
                )
              ),
              (dispose) => Effect.sync(dispose)
            )
          )
        })
      )
    )
)
