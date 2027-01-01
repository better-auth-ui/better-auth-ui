import {
  AuthSettings,
  oneTapPlugin,
  type OneTapClient,
  SignInEmail,
  SignInUsername,
  SignUpWithEmail
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Fiber, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { signInFromSettings } from "../../../src/components/auth/sign-in"
import { signUpWithEmailFromSettings } from "../../../src/components/auth/sign-up"

function requiredElement(selector: string) {
  const element = document.querySelector<HTMLElement>(selector)
  if (!element) throw new Error(`Missing fixture element: ${selector}`)
  return element
}
const root = requiredElement("main")
const query = new URLSearchParams(location.search)
const trace = requiredElement("output")
function record(event: string) {
  trace.append(`${event};`)
}
const oneTap: OneTapClient["oneTap"] = ({ context, fetchOptions }) => {
  record(context)
  fetchOptions.signal.addEventListener("abort", () => {
    record("disposed")
  })
  // Dismissal resolves the prompt without a credential callback.
  return Promise.resolve()
}
const client = new Proxy(
  createAuthClient({
    fetchOptions: {
      customFetchImpl: () => {
        throw new Error("Unexpected auth transport")
      }
    }
  }),
  {
    get(target, key): unknown {
      if (key === "oneTap") return oneTap
      if (key === "getSession")
        return () => {
          record("session-read")
          return Promise.resolve({ data: null, error: null })
        }
      return Reflect.get(target, key)
    }
  }
)
const services = Layer.mergeAll(
  AuthSettings.layer({
    authClient: client,
    plugins: [
      oneTapPlugin(query.has("both") ? { views: ["signIn", "signUp"] } : {})
    ]
  }),
  SignInEmail.toLayer(() => Effect.die("Unexpected submission")),
  SignInUsername.toLayer(() => Effect.die("Unexpected submission")),
  SignUpWithEmail.toLayer(() => Effect.die("Unexpected submission"))
)
const mount = Effect.gen(function* () {
  const options = {
    onEmit: () => {
      record("emitted")
    }
  }
  if (location.pathname === "/auth/sign-in") {
    const view = yield* signInFromSettings
    yield* BrowserHost.mountEffect(view, {}, root, options)
  } else {
    const registration = yield* signUpWithEmailFromSettings
    if (registration.mode !== "legacy")
      throw new Error("Unexpected detailed command")
    yield* BrowserHost.mountEffect(registration.component, {}, root, options)
  }
  yield* Effect.never
})
const fiber = Effect.runFork(
  mount.pipe(Effect.provide(services), Effect.scoped)
)
requiredElement("#dispose").addEventListener("click", () => {
  void Effect.runPromise(Fiber.interrupt(fiber)).then(() => {
    record("closed")
  })
})
