import { SignInEmail } from "@better-auth-ui/effect-ui"
import { Html } from "effect/ui/html"
import { Effect, Schema } from "effect"
import { SignIn, SignInEvent, SignInProps } from "./sign-in"

import {
  ChallengeSignInEvent,
  signInFromSettings
} from "./sign-in-with-username"

export const authViewLayer = SignInEmail.layer

export const authFromSettings = Effect.map(
  signInFromSettings,
  (ConfiguredSignIn) =>
    Html.component({
      name: "Auth",
      props: SignInProps,
      model: Schema.Null,
      message: ChallengeSignInEvent,
      events: ChallengeSignInEvent
    }).make({
      init: () => null,
      update: {
        SignedIn: ($) => $.emit(ChallengeSignInEvent.SignedIn()),
        ChallengeRequired: ($, { methods }) =>
          $.emit(ChallengeSignInEvent.ChallengeRequired({ methods }))
      },
      view: (h) =>
        ConfiguredSignIn(h, {
          key: "sign-in",
          props: h.props,
          onEmit: {
            SignedIn: () => ChallengeSignInEvent.SignedIn(),
            ChallengeRequired: ({ methods }) =>
              ChallengeSignInEvent.ChallengeRequired({ methods })
          }
        })
    })
)

export const Auth = Html.component({
  name: "Auth",
  props: SignInProps,
  model: Schema.Null,
  message: SignInEvent,
  events: SignInEvent
}).make({
  init: () => null,
  update: {
    SignedIn: ($) => $.emit(SignInEvent.SignedIn())
  },
  view: (h) =>
    SignIn(h, {
      key: "sign-in",
      props: h.props,
      onEmit: { SignedIn: () => SignInEvent.SignedIn() }
    })
})
