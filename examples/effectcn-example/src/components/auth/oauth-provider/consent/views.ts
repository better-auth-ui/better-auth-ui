import {
  parseOAuthAuthorizationRequest,
  hasOAuthPrompt
} from "@better-auth-ui/core/plugins/oauth-provider"
import { Effect, Schema } from "effect"
import { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  RoutedEmailSignUp,
  RoutedUsernameSignUp,
  RoutedSignUpEvent
} from "../../sign-up"
import { signUpProps } from "../../sign-up/definition"
import { mountRequest } from "./card"
import type { OAuthRequestOptions } from "./contract"

export type { OAuthRequestOptions, OAuthResult, OAuthAccount } from "./contract"

function requestMount(
  options: OAuthRequestOptions,
  view: "consent" | "accounts" | "created"
) {
  return Mount.make(`ObserveOAuth-${view}`, { args: {} }, (root: HTMLElement) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const controller = new AbortController()
          mountRequest(root, options, view, controller.signal)
          return controller
        }),
        (controller) =>
          Effect.sync(() => {
            controller.abort()
          })
      )
      return yield* Effect.never
    }).pipe(Effect.scoped)
  )
}

function requestView(
  options: OAuthRequestOptions,
  view: "consent" | "accounts"
) {
  const Observe = requestMount(options, view)
  return Html.component({
    name: view === "consent" ? "OAuthConsent" : "OAuthSelectAccount",
    props: Schema.Struct({ className: Schema.optionalKey(Schema.String) }),
    model: Schema.Null,
    message: Schema.Never,
    restore: false
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.div.class(h.props.className ?? "w-full").onMount(Observe({}))
  })
}

export const makeOAuthConsent = (options: OAuthRequestOptions) =>
  requestView(options, "consent")

export const makeOAuthSelectAccount = (options: OAuthRequestOptions) =>
  requestView(options, "accounts")

export function makeOAuthSignUp(options: OAuthRequestOptions) {
  const Observe = requestMount(options, "created")
  const create = hasOAuthPrompt(
    parseOAuthAuthorizationRequest(options.oauthQuery),
    "create"
  )
  return Html.component({
    name: "OAuthSignUp",
    props: signUpProps,
    model: Schema.Struct({ created: Schema.Boolean }),
    message: RoutedSignUpEvent,
    events: RoutedSignUpEvent,
    restore: false
  }).make({
    init: () => ({ created: false }),
    update: ($, event) =>
      create && RoutedSignUpEvent.is("Accepted")(event)
        ? $.evolve({ created: true })
        : $.emit(event),
    view: (h, model) => {
      if (model.created) return h.div.onMount(Observe({}))
      const Registration = h.props.usernameOptions
        ? RoutedUsernameSignUp
        : RoutedEmailSignUp
      return Registration(h, {
        props: h.props,
        onEmit: {
          Accepted: (event) => event,
          SignedIn: (event) => event,
          GuestSignedIn: (event) => event,
          AttemptStarted: (event) => event,
          Unconfirmed: (event) => event
        }
      })
    }
  })
}
