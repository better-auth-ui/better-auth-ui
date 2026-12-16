import {
  parseTwoFactorMethods,
  twoFactorLocalization,
  type TwoFactorMethod,
  type TwoFactorLocalization
} from "@better-auth-ui/core/plugins/two-factor"
import { TwoFactorMethods, twoFactorPlugin } from "@better-auth-ui/effect-ui"
import { Context, Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { encode } from "uqr"
import { buttonVariants } from "#ui/button"
import {
  backupCodes,
  fixtureTwoFactorPath,
  isRecord,
  provisioningUri
} from "./contract"

export const Action = Schema.Literals([
  "enable",
  "disable",
  "generate-backup-codes"
])
type ManagementAction = typeof Action.Type

const actionKeys = {
  enable: "enableTwoFactor",
  disable: "disableTwoFactor",
  "generate-backup-codes": "regenerateBackupCodes"
} as const

export function actionLabel(
  action: ManagementAction,
  localization?: Partial<TwoFactorLocalization>
) {
  const key = actionKeys[action]
  return localization?.[key] ?? twoFactorLocalization[key]
}

const actionDescription = {
  disable:
    "Confirm your current password to turn off two-factor authentication.",
  "generate-backup-codes":
    "Confirm your current password. Your old backup codes will stop working."
} as const

async function submit(path: string, body: object, signal: AbortSignal) {
  const response = await fetch(`${fixtureTwoFactorPath}/${path}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  })
  if (!response.ok) {
    await response.body?.cancel()
    return response.status
  }
  const value: unknown = await response.json()
  return value
}

export const SubmitTwoFactorChange = Context.Reference<typeof submit>(
  "effectcn/SubmitTwoFactorChange",
  { defaultValue: () => submit }
)

function failureText(result: unknown, verifying: boolean) {
  if (result === 400)
    return verifying
      ? "Could not verify that code. Try again."
      : "Could not confirm your current password. Try again."
  if (result === 401 || result === 403)
    return "This request was not authorized. Close the dialog and check your session."
  if (result === 409)
    return "Two-factor settings changed. Close the dialog and try again."
  if (result === 429) return "Too many requests. Wait a moment and try again."
  return "Could not confirm the change. Try again."
}

// Keep secrets out of Effect UI events, props, model, view and command results.
// This mount owns the dialog's transient DOM and the abortable network exchange.
function listen(
  dialog: HTMLDialogElement,
  action: ManagementAction,
  copy: TwoFactorLocalization,
  dismissed: () => void,
  sendChange: typeof submit,
  passwordRequired: boolean,
  enrollmentMethods: readonly TwoFactorMethod[] | undefined
) {
  const document = dialog.ownerDocument
  const life = new AbortController()
  const { signal } = life
  const host = dialog.querySelector("[data-two-factor-body]")
  if (!host)
    return () => {
      life.abort()
    }
  let pending = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let clearPhase: (() => void) | undefined
  let phaseLife = new AbortController()

  function node<T extends keyof HTMLElementTagNameMap>(
    tag: T,
    label = "",
    classes = ""
  ) {
    const element = document.createElement(tag)
    element.className = classes
    element.textContent = label
    return element
  }

  function button(
    text: string,
    variant: "default" | "destructive" | "outline",
    click?: () => void
  ) {
    const element = node("button", text, buttonVariants({ variant }))
    element.type = click ? "button" : "submit"
    if (click)
      element.addEventListener(
        "click",
        (event) => {
          if (event.isTrusted && !pending && dialog.open) click()
        },
        { signal: phaseLife.signal }
      )
    return element
  }

  function clear() {
    phaseLife.abort()
    clearPhase?.()
    host?.replaceChildren()
    clearPhase = undefined
  }

  function nextPhase() {
    clear()
    phaseLife = new AbortController()
  }

  function dispose() {
    life.abort()
    clearTimeout(timer)
    clear()
  }

  function close() {
    dispose()
    if (dialog.open) dialog.close()
    dismissed()
  }

  function expire() {
    clearTimeout(timer)
    timer = setTimeout(close, 300_000)
  }

  function copyText(
    text: string,
    status: HTMLElement,
    success: string,
    failure: string
  ) {
    const clipboard = document.defaultView?.navigator.clipboard
    if (!clipboard) {
      status.textContent = failure
      return
    }
    void clipboard.writeText(text).then(
      () => {
        if (!signal.aborted && status.isConnected) status.textContent = success
      },
      () => {
        if (!signal.aborted && status.isConnected) status.textContent = failure
      }
    )
  }

  function download(codes: string) {
    const url = URL.createObjectURL(new Blob([codes], { type: "text/plain" }))
    try {
      const anchor = node("a")
      anchor.href = url
      anchor.download = "backup-codes.txt"
      anchor.click()
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  function reveal(codes: string[]) {
    nextPhase()
    const list = node(
      "ul",
      "",
      "grid grid-cols-2 gap-2 rounded-md border p-3 font-mono text-sm"
    )
    for (const code of codes) list.append(node("li", code))
    const heading = node("h4", copy.backupCodes, "font-semibold")
    heading.tabIndex = -1
    const status = node("p", "", "text-sm text-muted-foreground")
    status.setAttribute("role", "status")
    const controls = node("div", "", "flex flex-wrap gap-2")
    let printFrame: HTMLIFrameElement | undefined
    controls.append(
      button("Copy", "outline", () => {
        copyText(
          codes.join("\n"),
          status,
          copy.backupCodesCopied,
          copy.backupCodesCopyFailed
        )
      }),
      button(copy.downloadBackupCodes, "outline", () => {
        download(codes.join("\n"))
      }),
      button(copy.printBackupCodes, "outline", () => {
        printFrame?.remove()
        const frame = node("iframe")
        frame.title = "Backup codes print preview"
        frame.hidden = true
        printFrame = frame
        dialog.append(frame)
        const printWindow = frame.contentWindow
        const page = frame.contentDocument
        if (!printWindow || !page) {
          frame.remove()
          return
        }
        const text = page.createElement("pre")
        text.textContent = codes.join("\n")
        page.body.append(text)
        printWindow.addEventListener(
          "afterprint",
          () => {
            frame.remove()
          },
          { once: true }
        )
        printWindow.print()
      }),
      button(copy.done, "default", close)
    )
    host?.replaceChildren(
      heading,
      node("p", copy.backupCodesDescription, "text-sm text-muted-foreground"),
      list,
      controls,
      status
    )
    clearPhase = () => {
      printFrame?.remove()
      list.replaceChildren()
      codes.fill("")
    }
    expire()
    heading.focus()
  }

  function form(
    label: string,
    field: "password" | "code" | "none",
    send: (secret: string) => Promise<unknown>,
    settle: (result: unknown) => boolean,
    details: HTMLElement[]
  ) {
    const element = node("form", "", "grid gap-4")
    element.method = "dialog"
    const input = node(
      "input",
      "",
      "w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
    )
    input.type = field === "password" ? "password" : "text"
    input.autocomplete = field === "password" ? "current-password" : "off"
    input.maxLength = field === "password" ? 1024 : 6
    if (field === "code") {
      input.inputMode = "numeric"
      input.pattern = "[0-9]{6}"
    }
    input.required = field !== "none"
    const wrapped = node(
      "label",
      field === "password" ? copy.passwordConfirmation : copy.authenticatorCode,
      "grid gap-2 text-sm font-medium"
    )
    wrapped.append(input)
    const alert = node("p", "", "text-sm text-destructive")
    alert.setAttribute("role", "alert")
    alert.hidden = true
    const cancel = button("Cancel", "outline", close)
    const confirm = button(
      label,
      action === "disable" ? "destructive" : "default"
    )
    const footer = node("div", "", "flex flex-wrap justify-end gap-2")
    footer.append(cancel, confirm)
    element.append(...details)
    if (field !== "none") element.append(wrapped)
    element.append(alert, footer)
    element.addEventListener(
      "submit",
      (event) => {
        event.preventDefault()
        if (
          !event.isTrusted ||
          pending ||
          !dialog.open ||
          !input.validity.valid
        )
          return
        const secret = input.value
        input.value = ""
        pending = true
        element.setAttribute("aria-busy", "true")
        confirm.disabled = true
        cancel.disabled = true
        input.disabled = true
        if (selector) selector.disabled = true
        alert.hidden = true
        const complete = (result: unknown) => {
          if (signal.aborted) return
          pending = false
          if (settle(result)) return
          element.removeAttribute("aria-busy")
          confirm.disabled = false
          cancel.disabled = false
          input.disabled = false
          if (selector) selector.disabled = false
          alert.textContent =
            field === "none" && result === 400
              ? failureText(undefined, false)
              : failureText(result, field === "code")
          alert.hidden = false
          if (field === "none") confirm.focus()
          else input.focus()
        }
        void send(secret).then(complete, () => {
          complete(undefined)
        })
      },
      { signal: phaseLife.signal }
    )
    return { element, input }
  }

  function verification(uri: URL, setupId: string, codes: string[]) {
    nextPhase()
    const setup = node(
      "input",
      "",
      "w-full rounded-md border px-3 py-2 font-mono text-xs"
    )
    setup.readOnly = true
    setup.value = uri.searchParams.get("secret") ?? ""
    const label = node("label", copy.setupKey, "grid gap-2 text-sm")
    label.append(setup)
    const canvas = node(
      "canvas",
      "",
      "size-44 self-center rounded-md border [image-rendering:pixelated]"
    )
    canvas.setAttribute("aria-hidden", "true")
    const matrix = encode(uri.href, { border: 4, ecc: "M" })
    canvas.height = matrix.size
    canvas.width = matrix.size
    const ctx = canvas.getContext("2d")
    if (ctx) {
      ctx.fillStyle = "white"
      ctx.fillRect(0, 0, matrix.size, matrix.size)
      ctx.fillStyle = "black"
      for (const [y, row] of matrix.data.entries()) {
        for (const [x, dark] of row.entries())
          if (dark) ctx.fillRect(x, y, 1, 1)
      }
    }
    const status = node("p", "", "text-sm text-muted-foreground")
    status.setAttribute("role", "status")
    const verify = form(
      copy.verify,
      "code",
      (code) => sendChange("verify-totp", { setupId, code }, signal),
      (result) => {
        if (!isRecord(result) || result["enabled"] !== true) return false
        reveal([...codes])
        return true
      },
      [
        node("p", copy.scanQrCode, "text-sm text-muted-foreground"),
        canvas,
        label,
        button("Copy setup key", "outline", () => {
          copyText(
            setup.value,
            status,
            copy.setupKeyCopied,
            copy.setupKeyCopyFailed
          )
        }),
        status
      ]
    )
    host?.replaceChildren(verify.element)
    clearPhase = () => {
      setup.value = ""
      verify.input.value = ""
      canvas.height = 0
      canvas.width = 0
      codes.fill("")
    }
    expire()
    verify.input.focus()
  }

  const methods = parseTwoFactorMethods(enrollmentMethods)
  let method = methods[0] ?? "totp"
  let selector: HTMLSelectElement | undefined
  const details: HTMLElement[] = []
  if (action === "enable") {
    const description = node("p", "", "text-sm text-muted-foreground")
    const describeMethod = () => {
      description.textContent =
        method === "otp"
          ? copy.deliveredCodeDescription
          : copy.authenticatorAppDescription
    }
    if (methods.length > 1) {
      selector = node("select")
      const select = selector
      select.setAttribute("aria-label", copy.chooseEnrollmentMethod)
      for (const value of methods) {
        const option = node(
          "option",
          value === "otp" ? copy.deliveredCode : copy.authenticatorApp
        )
        option.value = value
        select.append(option)
      }
      select.addEventListener(
        "change",
        () => {
          if (pending) return
          method = methods.find((value) => value === select.value) ?? method
          describeMethod()
        },
        { signal: phaseLife.signal }
      )
      details.push(select)
    }
    describeMethod()
    details.push(description)
  } else {
    details.push(
      node(
        "p",
        passwordRequired
          ? actionDescription[action]
          : copy.twoFactorDescription,
        "text-sm text-muted-foreground"
      )
    )
  }
  const confirm = form(
    actionLabel(action, copy),
    passwordRequired ? "password" : "none",
    (password) =>
      sendChange(
        action,
        {
          ...(passwordRequired && { password }),
          ...(action === "enable" && method === "otp" && { method })
        },
        signal
      ),
    (result) => {
      if (!isRecord(result)) return false
      if (action === "enable" && method === "otp") {
        if (result["enabled"] !== true) return false
        close()
        return true
      }
      if (action === "disable") {
        if (result["enabled"] !== false) return false
        close()
        return true
      }
      const codes = backupCodes(result["backupCodes"])
      if (!codes) return false
      if (action === "generate-backup-codes") {
        reveal(codes)
        return true
      }
      const uri = provisioningUri(result["totpURI"])
      const setupId = result["setupId"]
      if (!uri || typeof setupId !== "string") return false
      verification(uri, setupId, codes)
      return true
    },
    details
  )
  host.replaceChildren(confirm.element)
  clearPhase = () => {
    confirm.input.value = ""
  }
  if (passwordRequired) confirm.input.focus()
  else (selector ?? confirm.element.querySelector("button"))?.focus()
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault()
      if (!pending) close()
    },
    { signal }
  )
  dialog.addEventListener("close", close, { signal })
  document.defaultView?.addEventListener("pagehide", close, { signal })
  return dispose
}

export const ManageTwoFactor = Mount.makeStream(
  "ManageTwoFactor",
  {
    args: {
      action: Action,
      passwordRequired: Schema.Boolean,
      enrollmentMethods: Schema.optionalKey(TwoFactorMethods),
      localization: Schema.optionalKey(twoFactorPlugin.Localization)
    }
  },
  (
    dialog: HTMLDialogElement,
    { action, localization, passwordRequired, enrollmentMethods }
  ) =>
    Stream.callback<"dismissed">((queue) =>
      Effect.acquireRelease(
        Effect.map(SubmitTwoFactorChange, (sendChange) =>
          listen(
            dialog,
            action,
            { ...twoFactorLocalization, ...localization },
            () => {
              Queue.offerUnsafe(queue, "dismissed")
            },
            sendChange,
            passwordRequired,
            enrollmentMethods
          )
        ),
        (dispose) => Effect.sync(dispose)
      )
    )
)
