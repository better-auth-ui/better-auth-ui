import {
  AuthSettings,
  signInEmailLayer,
  signUpWithEmailLayer
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Schema } from "effect"
import { BrowserHost, Html } from "effect/ui/html"
import { Auth } from "../src/components/auth/auth"
import { authWithSignUpFromSettings } from "../src/components/auth/auth-with-sign-up"
import { SignIn } from "../src/components/auth/sign-in"

export function mountPublicContract(root: HTMLElement, component: string) {
  const authClient = createAuthClient()
  const signedIn = () => {
    root.dataset["signedIn"] = "true"
    return undefined
  }

  const view = Effect.gen(function* () {
    const AuthWithSignUp = yield* authWithSignUpFromSettings

    const Example = Html.component({
      name: "InstalledSignInConsumer",
      props: Schema.Struct({}),
      model: Schema.Null,
      message: Schema.Never
    }).make({
      init: () => null,
      update: () => null,
      view: (h) => {
        if (component === "auth") {
          return Auth(h, { onEmit: { SignedIn: signedIn } })
        }
        if (component === "auth-with-sign-up") {
          return AuthWithSignUp(h, { onEmit: { SignedIn: signedIn } })
        }
        return SignIn(h, { onEmit: { SignedIn: signedIn } })
      }
    })

    yield* Layer.launch(BrowserHost.mount(Example, {}, root))
  })

  return Effect.runFork(
    view.pipe(
      Effect.provide(
        Layer.mergeAll(
          AuthSettings.layer({ authClient }),
          signInEmailLayer(authClient),
          signUpWithEmailLayer(authClient)
        )
      )
    )
  )
}
