import { SignUpEmail, SignUpOutcome } from "@better-auth-ui/effect-ui"
import { BrowserHost } from "effect/ui/html"
import { Effect, Fiber, Layer } from "effect"
import { SignUp } from "./components/auth/sign-up"
import "./styles.css"

export type Args = {
  state: "ready" | "pending" | "unconfirmed" | "accepted"
}

function submitFixture(form: HTMLFormElement) {
  const sample = new Map([
    ["name", "Example Person"],
    ["email", "example@example.test"],
    ["username", "example.user"],
    ["password", "5754b78d-3129-481a-a94e-b34660c063d9"]
  ])

  const inputs = [...form.querySelectorAll("input")]
  for (const input of inputs) input.value = sample.get(input.name) ?? ""

  // Exercise the component's submit handler without initiating browser form navigation.
  form.dispatchEvent(
    new SubmitEvent("submit", { bubbles: true, cancelable: true })
  )

  for (const input of inputs) input.value = ""
}

export function render({ state }: Args) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full flex-col items-center justify-center gap-3 bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "contents"
  const result = document.createElement("p")
  result.className = "text-center text-sm empty:hidden"
  result.setAttribute("role", "status")
  canvas.append(host, result)

  const fixture = SignUpEmail.toLayer(() => {
    if (state === "pending") {
      return Effect.never
    }
    return Effect.succeed(
      state === "accepted"
        ? SignUpOutcome.cases.Accepted.make({})
        : SignUpOutcome.cases.Unconfirmed.make({})
    )
  })
  const app = BrowserHost.mount(SignUp, { signInHref: null }, host, {
    onEmit: ({ _tag }) => {
      result.textContent = `${_tag} event emitted by the fixture. No account or session was created.`
    }
  }).pipe(Layer.provide(fixture))

  const fiber = app.pipe(Layer.launch, Effect.runFork)

  let submitted = state === "ready"
  let attached = false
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
    if (submitted) {
      return
    }

    const form = host.querySelector("form")
    if (form?.querySelectorAll("input").length !== 4) {
      return
    }

    submitted = true
    submitFixture(form)
  })
  observer.observe(document.body, { childList: true, subtree: true })

  return canvas
}
