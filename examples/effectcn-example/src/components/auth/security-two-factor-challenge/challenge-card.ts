import { localization } from "@better-auth-ui/effect-ui"
import {
  twoFactorLocalization,
  type TwoFactorLocalization
} from "@better-auth-ui/core/plugins/two-factor"

export type ChallengeMethod = "totp" | "otp" | "backup-code"

type ChallengeActions = {
  readonly localization?: Partial<TwoFactorLocalization>
  readonly signInPath: string
  readonly codeLength?: number
  readonly trustDevice?: boolean
  readonly sendEmail: (signal: AbortSignal) => Promise<boolean>
  readonly verify: (
    method: ChallengeMethod,
    code: string,
    signal: AbortSignal,
    trusted: boolean
  ) => Promise<"invalid" | "unconfirmed" | "verified">
  readonly confirmed: () => void
  readonly abandon: () => void
}

const methodLabels = (copy: TwoFactorLocalization) => ({
  totp: {
    label: copy.authenticatorCode,
    description: copy.authenticatorCodeDescription,
    alternative: copy.useAuthenticator
  },
  otp: {
    label: copy.emailedCode,
    description: copy.emailedCodeDescription,
    alternative: copy.useEmailedCode
  },
  "backup-code": {
    label: copy.backupCode,
    description: copy.backupCodeDescription,
    alternative: copy.useBackupCode
  }
})

const buttonClass =
  "inline-flex h-8 items-center justify-center rounded-lg px-3 text-sm font-medium disabled:pointer-events-none disabled:opacity-50"

function button(label: string, type: "button" | "submit", style: string) {
  const element = document.createElement("button")
  element.type = type
  element.textContent = label
  element.className = `${buttonClass} ${style}`
  return element
}

// Keep the code in a native input and the request closure only. It is never a
// message, model field or command payload captured by the Effect UI inspector.
export function mountChallengeCard(
  root: HTMLElement,
  methods: readonly ChallengeMethod[],
  actions: ChallengeActions
) {
  const copy = { ...twoFactorLocalization, ...actions.localization }
  const methodCopy = methodLabels(copy)
  const controller = new AbortController()
  const codeLength = actions.codeLength ?? 6
  let method = methods[0]
  let pending = false
  let emailSent = false
  let closed = false
  let resendAt = 0
  let maybeCooldown: ReturnType<typeof setTimeout> | undefined

  const card = document.createElement("section")
  card.className =
    "flex w-full max-w-sm flex-col gap-4 rounded-xl border bg-card p-4 text-card-foreground shadow-sm"

  const heading = document.createElement("h1")
  heading.textContent = copy.twoFactor
  heading.className = "text-xl font-semibold"

  const description = document.createElement("p")
  description.className = "text-sm text-muted-foreground"

  const form = document.createElement("form")
  form.method = "post"
  form.className = "flex flex-col gap-4"

  const field = document.createElement("label")
  field.className = "flex flex-col gap-2 text-sm font-medium"
  const label = document.createElement("span")
  const input = document.createElement("input")
  input.type = "password"
  input.required = true
  input.autocomplete = "one-time-code"
  input.className =
    "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
  field.append(label, input)

  const trustField = document.createElement("label")
  const trust = document.createElement("input")
  trust.type = "checkbox"
  trustField.append(trust, ` ${copy.trustDevice}`)

  const error = document.createElement("p")
  error.className = "text-sm text-destructive"
  error.setAttribute("role", "alert")
  error.hidden = true

  const primary = "bg-primary text-primary-foreground hover:bg-primary/80"
  const submit = button(copy.verify, "submit", primary)
  const email = button(copy.sendEmailCode, "button", primary)
  const alternatives = methods.map((candidate) => {
    const alternative = button(
      methodCopy[candidate].alternative,
      "button",
      "hover:bg-muted"
    )
    alternative.addEventListener("click", () => {
      method = candidate
      input.value = ""
      showError("")
      render()
    })
    return { method: candidate, button: alternative }
  })

  const back = document.createElement("a")
  back.href = actions.signInPath
  back.className =
    "text-center text-sm text-muted-foreground underline underline-offset-4"
  back.textContent = copy.backToSignIn
  back.addEventListener("click", (event) => {
    event.preventDefault()
    dispose()
    actions.abandon()
  })

  function showError(message: string) {
    error.textContent = message
    error.hidden = message === ""
  }

  function updateSubmit() {
    submit.disabled = input.disabled || !input.validity.valid
  }

  function render() {
    if (method === undefined) {
      form.hidden = true
      description.textContent =
        "No verification method is available. Return to sign in."
      return
    }
    const backup = method === "backup-code"
    const needsEmail = method === "otp" && !emailSent
    description.textContent = needsEmail
      ? "Request an email code to finish signing in."
      : methodCopy[method].description
    label.textContent = methodCopy[method].label
    input.inputMode = backup ? "text" : "numeric"
    input.pattern = backup
      ? globalThis.String.raw`.*\S.*`
      : `[0-9]{${codeLength}}`
    input.maxLength = backup ? 128 : codeLength
    input.disabled = pending || closed || needsEmail
    trust.disabled = pending || closed
    submit.hidden = needsEmail
    updateSubmit()
    email.hidden = method !== "otp"
    email.disabled = pending || closed || Date.now() < resendAt
    const secondary = "border border-input hover:bg-muted"
    const emailStyle = emailSent ? secondary : primary
    email.textContent = emailSent
      ? localization.auth.resend
      : copy.sendEmailCode
    email.className = `${buttonClass} ${emailStyle}`
    form.setAttribute("aria-busy", pending ? "true" : "false")
    for (const alternative of alternatives) {
      alternative.button.hidden = method === alternative.method
      alternative.button.disabled = pending || closed
    }
  }

  async function sendEmail() {
    if (method !== "otp" || pending || closed || Date.now() < resendAt) return
    pending = true
    showError("")
    render()
    try {
      if (await actions.sendEmail(controller.signal)) {
        emailSent = true
        resendAt = Date.now() + 30_000
        maybeCooldown = setTimeout(render, 30_000)
      } else {
        showError("Could not send an email code. Try again.")
      }
    } catch {
      if (!controller.signal.aborted) {
        showError("Could not send an email code. Try again.")
      }
    } finally {
      pending = false
      render()
    }
  }

  async function verify() {
    if (method === undefined || input.disabled || !input.checkValidity()) return
    const code = input.value.trim()
    input.value = ""
    pending = true
    showError("")
    render()
    try {
      const result = await actions.verify(
        method,
        code,
        controller.signal,
        actions.trustDevice === true && trust.checked
      )
      if (controller.signal.aborted) return
      if (result === "verified") {
        closed = true
        actions.confirmed()
      } else if (result === "unconfirmed") {
        closed = true
        showError("Could not confirm your session. Return to sign in.")
      } else {
        showError("Unable to verify the code. Try again.")
      }
    } catch {
      if (!controller.signal.aborted) {
        showError("Unable to verify the code. Try again.")
      }
    } finally {
      pending = false
      render()
    }
  }

  email.addEventListener("click", () => {
    void sendEmail()
  })

  input.addEventListener("input", () => {
    updateSubmit()
    if (method !== "backup-code" && input.value.length === codeLength)
      void verify()
  })

  form.addEventListener("submit", (event) => {
    event.preventDefault()
    void verify()
  })

  function dispose() {
    input.value = ""
    closed = true
    controller.abort()
    clearTimeout(maybeCooldown)
  }

  form.append(
    field,
    ...(actions.trustDevice ? [trustField] : []),
    error,
    submit,
    email,
    ...alternatives.map((item) => item.button)
  )
  card.append(heading, description, form, back)
  render()
  root.replaceChildren(card)
  return dispose
}
