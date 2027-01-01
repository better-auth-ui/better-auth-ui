import { SendVerificationEmail } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import { Effect, Fiber, Layer } from "effect"
import {
  VerifyEmail,
  type VerifyEmailProps
} from "./components/auth/verify-email"
import "./styles.css"

export function render(props: VerifyEmailProps) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background px-4 py-6 text-foreground"

  const fixture = SendVerificationEmail.toLayer(() =>
    Effect.succeed("acknowledged")
  )
  const app = BrowserHost.mount(VerifyEmail, props, canvas).pipe(
    Layer.provide(fixture)
  )
  const fiber = Effect.runFork(Layer.launch(app))

  let attached = false
  const observer = new MutationObserver(() => {
    if (canvas.isConnected) {
      attached = true
    } else if (attached) {
      observer.disconnect()
      Effect.runFork(Fiber.interrupt(fiber))
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })

  return canvas
}
