import { SessionStatus } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Fiber, Layer } from "effect"
import { AuthRedirect } from "./components/auth/auth-redirect"
import "./styles.css"

type Args = {
  status: "pending" | "signedIn" | "anonymous" | "unavailable"
}

function render({ status }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "contents"
  const result = document.createElement("p")
  result.className = "text-sm"
  result.setAttribute("role", "status")
  canvas.append(host, result)

  const fixture = SessionStatus.toLayer(() =>
    status === "pending" ? Effect.never : Effect.succeed(status)
  )
  const app = BrowserHost.mount(AuthRedirect, {}, host, {
    onEmit: ({ _tag }) => {
      result.textContent = `${_tag} intent emitted. No navigation occurred.`
    }
  }).pipe(Layer.provide(fixture))

  const fiber = app.pipe(Layer.launch, Effect.runFork)

  const observer = new MutationObserver(() => {
    if (canvas.isConnected) {
      return
    }

    observer.disconnect()
    Effect.runFork(Fiber.interrupt(fiber))
  })
  observer.observe(document.body, { childList: true, subtree: true })

  return canvas
}

const meta = {
  id: "effect-ui-kit-auth-redirect",
  title: "Effect UI Kit/Components/Component states/Auth redirect",
  render,
  args: { status: "pending" },
  argTypes: { status: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Pending: StoryObj<Args> = {}
export const SignedIn: StoryObj<Args> = { args: { status: "signedIn" } }
export const Anonymous: StoryObj<Args> = { args: { status: "anonymous" } }
export const Unavailable: StoryObj<Args> = { args: { status: "unavailable" } }
