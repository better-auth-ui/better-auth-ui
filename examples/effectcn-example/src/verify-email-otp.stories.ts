import {
  SendVerificationOtp,
  VerifyEmailOtp as VerifyCommand
} from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Fiber, Layer } from "effect"
import { VerifyEmailOtp } from "./components/auth/verify-email-otp"
import "./styles.css"

type Args = {
  state: "ready" | "sending" | "code-entry" | "unconfirmed" | "verified"
}

function render({ state }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full flex-col items-center justify-center gap-3 bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "contents"
  const result = document.createElement("p")
  result.className = "text-center text-sm empty:hidden"
  canvas.append(host, result)

  const fixture = Layer.merge(
    SendVerificationOtp.toLayer(() =>
      state === "sending" ? Effect.never : Effect.succeed("acknowledged")
    ),
    VerifyCommand.toLayer(() =>
      Effect.succeed(state === "unconfirmed" ? "unconfirmed" : "verified")
    )
  )

  const app = BrowserHost.mount(VerifyEmailOtp, {}, host, {
    onEmit: () => {
      result.textContent =
        "Verified event emitted by the fixture. No account changed."
    }
  }).pipe(Layer.provide(fixture))
  const fiber = Effect.runFork(Layer.launch(app))

  let attached = false
  let requested = state === "ready"
  let submitted = state !== "unconfirmed" && state !== "verified"
  const observer = new MutationObserver(() => {
    if (!canvas.isConnected) {
      if (!attached) {
        return
      }

      observer.disconnect()
      Effect.runFork(Fiber.interrupt(fiber))
      return
    }
    attached = true

    const form = host.querySelector("form")
    if (!form) {
      return
    }

    if (!requested) {
      const send = form.querySelector<HTMLButtonElement>(
        'button[type="button"]'
      )
      if (!send) {
        return
      }

      requested = true
      send.click()
    }

    if (!submitted) {
      const input = form.querySelector<HTMLInputElement>('input[name="code"]')
      if (!input) {
        return
      }

      submitted = true
      input.value = "000000" // Synthetic preview input, not a delivered code.
      form.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true })
      )
      input.value = ""
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })

  return canvas
}

const meta = {
  id: "effect-ui-kit-verify-email-otp",
  title: "Effect UI Kit/Components/Verify Email OTP",
  render,
  args: { state: "ready" },
  argTypes: { state: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Ready: StoryObj<Args> = {
  name: "Verify email with a code (fixture)"
}
export const Sending: StoryObj<Args> = { args: { state: "sending" } }
export const CodeEntry: StoryObj<Args> = { args: { state: "code-entry" } }
export const Unconfirmed: StoryObj<Args> = { args: { state: "unconfirmed" } }
export const Verified: StoryObj<Args> = { args: { state: "verified" } }
