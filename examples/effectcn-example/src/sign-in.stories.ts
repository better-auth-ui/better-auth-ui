import { SignInEmail, SignInOutcome } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import type { Meta, StoryObj } from "@storybook/html-vite"
import { Effect, Fiber, Layer } from "effect"
import { Auth as AuthComponent } from "./components/auth/auth"
import { SignIn as SignInComponent } from "./components/auth/sign-in"
import "./styles.css"
import "./components/auth/sign-in.css"

type Args = {
  outcome: "accept" | "reject" | "pending"
  variant: "sign-in" | "auth"
  rememberMe: boolean
}

function render({ outcome, variant, rememberMe }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "contents"
  const result = document.createElement("p")
  result.className = "sr-only"
  result.setAttribute("role", "status")
  canvas.append(host, result)

  const fixture = SignInEmail.toLayer(() => {
    if (outcome === "pending") {
      return Effect.never
    }

    return Effect.succeed(
      outcome === "reject"
        ? SignInOutcome.cases.Rejected.make({ reason: "credentials" })
        : SignInOutcome.cases.Accepted.make({})
    )
  })

  const props = { previewLayout: true, rememberMe }
  const options = {
    onEmit: () => {
      result.textContent = "Example response accepted. No session was created."
    }
  }

  const app =
    variant === "auth"
      ? BrowserHost.mount(AuthComponent, props, host, options)
      : BrowserHost.mount(SignInComponent, props, host, options)
  const fiber = app.pipe(Layer.provide(fixture), Layer.launch, Effect.runFork)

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
  id: "effect-ui-kit-authentication",
  title: "Effect UI Kit/Components/Authentication",
  render,
  args: { outcome: "reject", variant: "sign-in", rememberMe: false },
  argTypes: {
    variant: { control: false },
    outcome: {
      control: "inline-radio",
      options: ["reject", "pending", "accept"]
    }
  },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Auth: StoryObj<Args> = { args: { variant: "auth" } }
export const SignIn: StoryObj<Args> = { name: "Sign in" }
