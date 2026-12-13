import { Effect, Match, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Auth } from "./auth"
import { SignInEvent, SignInProps } from "./sign-in"
import { signUpWithEmailFromSettings } from "./sign-up"

const props = Schema.Struct({
  ...SignInProps.fields,
  view: Schema.optional(Schema.Literals(["sign-in", "sign-up"])),
  signInHref: Schema.optional(Schema.NullOr(Schema.String))
})

export const authWithSignUpFromSettings = Effect.gen(function* () {
  const registration = yield* signUpWithEmailFromSettings

  return Html.component({
    name: "AuthWithSignUp",
    props,
    model: Schema.Null,
    message: SignInEvent,
    events: SignInEvent
  }).make({
    init: () => null,
    update: { SignedIn: ($) => $.emit(SignInEvent.SignedIn()) },
    view: (h) => {
      const { view, signInHref, ...signInProps } = h.props
      const renderSignUp = () => {
        const options = {
          key: "sign-up",
          props: { signInHref },
          onEmit: { Accepted: () => SignInEvent.SignedIn() }
        }

        return Match.value(registration).pipe(
          Match.when({ mode: "legacy" }, ({ component }) =>
            component(h, options)
          ),
          Match.when({ mode: "detailed" }, ({ component }) =>
            component(h, options)
          ),
          Match.exhaustive
        )
      }

      return view === "sign-up"
        ? renderSignUp()
        : Auth(h, {
            key: "sign-in",
            props: signInProps,
            onEmit: { SignedIn: () => SignInEvent.SignedIn() }
          })
    }
  })
})
