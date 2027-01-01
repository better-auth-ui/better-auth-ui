import { SendVerificationEmail } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Fiber, Layer } from "effect"
import { VerifyEmailLink } from "./components/auth/verify-email-link"
import "./styles.css"

type Args = {
  state:
    | "ready"
    | "pending"
    | "acknowledged"
    | "unconfirmed"
    | "verified"
    | "unavailable"
}

function render({ state }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"

  const status =
    state === "verified" || state === "unavailable" ? state : "unverified"
  const fixture = SendVerificationEmail.toLayer(() => {
    if (state === "pending") {
      return Effect.never
    }
    return Effect.succeed(
      state === "unconfirmed" ? "unconfirmed" : "acknowledged"
    )
  })
  const app = BrowserHost.mount(VerifyEmailLink, { status }, canvas).pipe(
    Layer.provide(fixture)
  )
  const fiber = Effect.runFork(Layer.launch(app))

  let attached = false
  let prime =
    state === "pending" || state === "acknowledged" || state === "unconfirmed"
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
    if (!prime) {
      return
    }

    const button = canvas.querySelector<HTMLButtonElement>(
      'button[type="button"]'
    )
    if (!button) {
      return
    }

    prime = false
    button.click()
  })
  observer.observe(document.body, { childList: true, subtree: true })

  return canvas
}

const meta = {
  id: "effect-ui-kit-verify-email-link",
  title: "Effect UI Kit/Components/Component states/Verify email link",
  render,
  args: { state: "ready" },
  argTypes: { state: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Ready: StoryObj<Args> = {}
export const Pending: StoryObj<Args> = { args: { state: "pending" } }
export const Acknowledged: StoryObj<Args> = { args: { state: "acknowledged" } }
export const Unconfirmed: StoryObj<Args> = { args: { state: "unconfirmed" } }
export const Verified: StoryObj<Args> = { args: { state: "verified" } }
export const Unavailable: StoryObj<Args> = { args: { state: "unavailable" } }
