import {
  RequestPasswordResetOtp,
  ResetPasswordOtp
} from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Fiber, Layer } from "effect"
import { PasswordRecoveryOtp } from "./components/auth/password-recovery-otp"
import "./styles.css"

type Args = {
  state:
    | "ready"
    | "request-pending"
    | "request-unconfirmed"
    | "code-entry"
    | "reset-pending"
    | "reset-unconfirmed"
    | "complete"
}

// Storybook may discard a render before attachment. Only attached previews
// acquire a fiber and observer; removing the preview interrupts pending commands.
class RecoveryPreview extends HTMLElement {
  connectedCallback() {
    this.dispatchEvent(new Event("preview-connect"))
  }

  disconnectedCallback() {
    this.dispatchEvent(new Event("preview-disconnect"))
  }
}

const previewTag = "effect-kit-password-recovery-preview"

if (!customElements.get(previewTag)) {
  customElements.define(previewTag, RecoveryPreview)
}

function render({ state }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const preview = document.createElement(previewTag)
  preview.className = "contents"
  canvas.append(preview)

  let stop: (() => void) | undefined
  preview.addEventListener("preview-connect", () => {
    const host = document.createElement("div")
    host.className = "contents"
    preview.append(host)

    const commands = Layer.merge(
      RequestPasswordResetOtp.toLayer(() => {
        if (state === "request-pending") {
          return Effect.never
        }
        return Effect.succeed(
          state === "request-unconfirmed" ? "unconfirmed" : "acknowledged"
        )
      }),
      ResetPasswordOtp.toLayer(() => {
        if (state === "reset-pending") {
          return Effect.never
        }
        return Effect.succeed(
          state === "reset-unconfirmed" ? "unconfirmed" : "reset"
        )
      })
    )

    let requested = false
    const primeReset =
      state === "reset-pending" ||
      state === "reset-unconfirmed" ||
      state === "complete"

    const observer = new MutationObserver(() => {
      const form = host.querySelector("form")
      if (!form) {
        return
      }

      if (!requested) {
        const email = form.querySelector<HTMLInputElement>(
          'input[name="email"]'
        )
        if (!email) {
          return
        }

        requested = true
        if (!primeReset) {
          observer.disconnect()
        }

        email.value = "recovery@example.test"
        form.requestSubmit()
      } else {
        const code = form.querySelector<HTMLInputElement>('input[name="code"]')
        const password = form.querySelector<HTMLInputElement>(
          'input[name="password"]'
        )
        if (!code || !password) {
          return
        }

        observer.disconnect()
        code.value = "000000"
        password.value = "demo-only-password"
        form.requestSubmit()
        code.value = ""
        password.value = ""
      }
    })

    if (state !== "ready") {
      observer.observe(host, { childList: true, subtree: true })
    }

    const app = BrowserHost.mount(
      PasswordRecoveryOtp,
      { signInHref: null },
      host
    ).pipe(Layer.provide(commands))
    const fiber = Effect.runFork(Layer.launch(app))
    stop = () => {
      observer.disconnect()
      Effect.runFork(Fiber.interrupt(fiber))
      host.remove()
    }
  })

  preview.addEventListener("preview-disconnect", () => {
    stop?.()
    stop = undefined
  })

  return canvas
}

const meta = {
  id: "effect-ui-kit-auth-password-recovery-otp",
  title: "Effect UI Kit/Components/Auth/Password Recovery OTP",
  render,
  args: { state: "ready" },
  argTypes: { state: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Ready: StoryObj<Args> = { name: "Request Code" }
export const RequestPending: StoryObj<Args> = {
  args: { state: "request-pending" }
}
export const RequestUnconfirmed: StoryObj<Args> = {
  args: { state: "request-unconfirmed" }
}
export const CodeEntry: StoryObj<Args> = {
  name: "Reset Password",
  args: { state: "code-entry" }
}
export const ResetPending: StoryObj<Args> = { args: { state: "reset-pending" } }
export const ResetUnconfirmed: StoryObj<Args> = {
  args: { state: "reset-unconfirmed" }
}
export const Complete: StoryObj<Args> = { args: { state: "complete" } }
