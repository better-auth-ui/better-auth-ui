import { SignOut as SignOutCommand } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import { Effect, Fiber, Layer } from "effect"
import { SignOut } from "./components/auth/sign-out"
import "./styles.css"

export type Args = {
  outcome: "pending" | "unconfirmed" | "signedOut"
}

export function render({ outcome }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "contents"
  const result = document.createElement("p")
  result.className = "text-sm"
  result.setAttribute("role", "status")
  result.hidden = true
  canvas.append(host, result)

  const fixture = SignOutCommand.toLayer(() =>
    outcome === "pending" ? Effect.never : Effect.succeed(outcome)
  )
  const app = BrowserHost.mount(SignOut, {}, host, {
    onEmit: () => {
      result.textContent =
        "SignedOut event emitted by the fixture. No session was changed."
      result.hidden = false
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
