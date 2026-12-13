import {
  AuthSettings,
  SignUpEmailDetailed,
  signInEmailLayer,
  signInUsernameLayer,
  signUpEmailDetailedLayer
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { usernameClient } from "better-auth/client/plugins"
import { Effect, Layer, Schema } from "effect"
import { Route, Router, UiSchema } from "effect/ui"
import { BrowserHost, BrowserRouter, Html } from "effect/ui/html"
import { SignInWithUsername } from "../../../src/components/auth/sign-in"
import { signUpFromSettings } from "../../../src/components/auth/sign-up"
import { account, signIn, signUp } from "./paths"

const root = document.querySelector("main")
if (!root) {
  throw new Error("Missing registration fixture mount")
}

const client = createAuthClient({ plugins: [usernameClient()] })
const enabled = Object.hasOwn(root.dataset, "additionalFields")
const settings = AuthSettings.layer({
  authClient: client,
  emailAndPassword: { strengthMeter: false },
  ...(enabled && {
    additionalFields: [
      {
        name: "themeLabel",
        label: "Theme label",
        type: "string",
        required: true,
        signUp: "above"
      },
      {
        name: "alias",
        label: "Public alias",
        type: "string",
        defaultValue: "Initial alias",
        signUp: "above"
      },
      {
        name: "showWelcome",
        label: "Show welcome",
        type: "boolean",
        inputType: "checkbox",
        signUp: "below"
      }
    ]
  })
})
const detailed = enabled
  ? SignUpEmailDetailed.layerWithAdditionalFields.pipe(Layer.provide(settings))
  : signUpEmailDetailedLayer(client)

const routes = Route.union({
  SignIn: Route.make(signIn),
  SignUp: Route.make(signUp)
})
const event = UiSchema.TaggedEnum({ Accepted: {} })

const message = UiSchema.TaggedEnum({
  Routed: { route: routes },
  Accepted: {}
})

const goToAccount = () => {
  window.location.assign(account)
}

const formProps = { signInHref: signIn, exampleLayout: true }

const app = Effect.gen(function* () {
  const registration = yield* signUpFromSettings
  if (registration.mode !== "detailed") {
    throw new Error("Missing detailed registration command")
  }
  const SignUp = registration.component
  if (
    new URL(window.location.href).searchParams.get("fixture") === "standalone"
  ) {
    yield* BrowserHost.mountEffect(SignUp, formProps, root, {
      onEmit: goToAccount
    })
  } else {
    const initialProps = yield* Router.props(routes)
    const AdditionalFieldsFixturePage = Html.component({
      name: "AdditionalFieldsFixturePage",
      props: Schema.Struct({ route: routes }),
      model: routes,
      message,
      events: event
    }).make({
      init: ({ props }) => props.route,
      update: {
        Routed: (_, { route }) => route,

        Accepted: ($) => $.emit(event.Accepted())
      },
      subscriptions: ({ model }) => [
        Router.subscription(routes, model, (route) => message.Routed({ route }))
      ],
      view: (h, route) =>
        routes.match(route, {
          SignIn: () =>
            SignInWithUsername(h, {
              props: { exampleLayout: true, signUpHref: signUp },
              onEmit: { SignedIn: () => message.Accepted() }
            }),
          SignUp: () =>
            SignUp(h, {
              props: formProps,
              onEmit: { Accepted: () => message.Accepted() }
            })
        })
    })
    yield* BrowserHost.mountEffect(
      AdditionalFieldsFixturePage,
      initialProps,
      root,
      {
        onEmit: goToAccount
      }
    )
  }
  yield* Effect.never
})

Effect.runFork(
  app.pipe(
    Effect.provide(
      Layer.mergeAll(
        BrowserRouter.layer({ routes }),
        settings,
        detailed,
        signInEmailLayer(client),
        signInUsernameLayer(client)
      )
    ),
    Effect.scoped
  )
)
