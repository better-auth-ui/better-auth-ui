import {
  accountSettingsLayer,
  AuthSettings,
  SignInEmail,
  SignInOutcome,
  SignInUsername,
  SignUpEmail,
  SignUpOutcome
} from "@better-auth-ui/effect-ui"
import { Effect, Layer, Option, Redacted } from "effect"
import { Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"
import { UserProfile } from "../../components/auth/settings/user-profile"
import { SignUp } from "../../components/auth/sign-up"
import {
  readUsernameOptions,
  signInFromSettings,
  usernamePlugin
} from "../../components/auth/username-plugin"
import { renderPreviewCanvas } from "../settings/preview-canvas"
import { availableUsername, makeProfileClient, previewClient } from "./fixture"

const settings = AuthSettings.layer({
  authClient: previewClient,
  plugins: [usernamePlugin({ isUsernameAvailable: true })]
})

const usernameOptions = AuthSettings.pipe(
  Effect.map(readUsernameOptions),
  Effect.map(Option.getOrThrow)
)

function previewBody(host: HTMLElement, hint = "") {
  host.classList.add("grid", "justify-items-center", "gap-3")
  const status = document.createElement("p")
  status.className = "empty:hidden text-center text-sm text-muted-foreground"
  status.setAttribute("role", "status")
  status.textContent = hint
  const body = document.createElement("div")
  body.className = "contents"
  // Preview links keep the installed form's affordances without navigating out of the canvas.
  body.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("a[href]"))
      event.preventDefault()
  })
  host.append(status, body)
  return { status, body }
}

export function renderSignIn() {
  return renderPreviewCanvas((host) =>
    Effect.gen(function* () {
      const view = yield* signInFromSettings
      const { status, body } = previewBody(host)
      const accepted = SignInOutcome.cases.Accepted.make({})
      const accept = (method: string) =>
        Effect.sync(() => {
          status.textContent = `Preview received ${method} sign-in. No session was created.`
          return accepted
        })
      yield* BrowserHost.mountEffect(
        view,
        {
          accountFooter: true,
          recoveryHref: "/auth/forgot-password",
          signUpHref: "/auth/sign-up"
        },
        body
      ).pipe(
        Effect.provide(
          Layer.merge(
            SignInEmail.toLayer(() => accept("email")),
            SignInUsername.toLayer(() => accept("username"))
          )
        )
      )
    }).pipe(Effect.provide(settings))
  )
}

export function renderSignUp() {
  return renderPreviewCanvas((host) =>
    Effect.gen(function* () {
      const options = yield* usernameOptions
      const { status, body } = previewBody(host)
      const fixture = SignUpEmail.toLayer(({ username }) =>
        Effect.sync(() => {
          if (!availableUsername(Redacted.value(username)))
            return SignUpOutcome.cases.Rejected.make({})
          status.textContent =
            "Preview accepted the sample registration. No account was created."
          return SignUpOutcome.cases.Accepted.make({})
        })
      )
      yield* BrowserHost.mountEffect(
        SignUp.pipe(Component.provide(settings)),
        { usernameOptions: options, signInHref: "/auth/sign-in" },
        body
      ).pipe(Effect.provide(fixture))
    }).pipe(Effect.provide(settings))
  )
}

export function renderUserProfile() {
  return renderPreviewCanvas((host) =>
    Effect.gen(function* () {
      const options = yield* usernameOptions
      const { body } = previewBody(
        host,
        "Try grace for a taken username. Profile changes last only in this preview."
      )
      yield* BrowserHost.mountEffect(
        UserProfile.pipe(Component.provide(settings)),
        { profile: { usernameOptions: options } },
        body
      ).pipe(Effect.provide(accountSettingsLayer(makeProfileClient())))
    }).pipe(Effect.provide(settings))
  )
}
