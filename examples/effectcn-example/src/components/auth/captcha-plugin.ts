import {
  AuthSettings,
  type CaptchaBinding,
  captchaSignInEmailLayer,
  signInEmailLayer
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Option, Redacted } from "effect"
import { Component, Mount } from "effect/ui"
import { SignIn, signInWithCaptcha } from "./sign-in"

export type CaptchaRenderProps = {
  readonly element: HTMLDivElement
  readonly setToken: (token: string) => void
  readonly clearToken: () => void
  readonly setReset: (reset: (() => void) | null) => void
}

export type CaptchaPluginOptions = {
  readonly render: (props: CaptchaRenderProps) => () => void
}

export function captchaPlugin({ render }: CaptchaPluginOptions) {
  return { id: "captcha", render }
}

function isCaptcha(plugin: {
  readonly id: string
}): plugin is ReturnType<typeof captchaPlugin> {
  return (
    plugin.id === "captcha" &&
    "render" in plugin &&
    typeof plugin.render === "function"
  )
}

export const captchaBindingFromSettings: Effect.Effect<
  CaptchaBinding | undefined,
  never,
  AuthSettings
> = Effect.map(AuthSettings, ({ plugins }) => {
  const maybePlugin = Array.findFirst(plugins, isCaptcha)
  if (Option.isNone(maybePlugin)) return undefined

  const { render } = maybePlugin.value
  type Challenge = {
    response: string | undefined
    reset: (() => void) | null
    submitting: boolean
  }
  let current: Challenge | undefined
  const widget = Mount.make("Captcha", {}, (element: HTMLDivElement) =>
    Effect.gen(function* () {
      if (current) throw new Error("Create one CAPTCHA binding per form")

      const challenge: Challenge = {
        response: undefined,
        reset: null,
        submitting: false
      }
      current = challenge
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          current = undefined
          challenge.response = undefined
          challenge.reset = null
        })
      )

      const dispose = render({
        element,
        setToken(token) {
          if (current === challenge && !challenge.submitting)
            challenge.response = token.trim() || undefined
        },
        clearToken() {
          challenge.response = undefined
        },
        setReset(handler) {
          if (current === challenge) challenge.reset = handler
        }
      })

      yield* Effect.addFinalizer(() => Effect.sync(dispose))

      return yield* Effect.never
    }).pipe(Effect.scoped, Effect.as(Component.noop))
  )

  const take = () => {
    const challenge = current
    if (!challenge?.response) return undefined
    const response = Redacted.make(challenge.response)
    challenge.response = undefined
    challenge.submitting = true
    return {
      response,
      reset() {
        challenge.submitting = false
        challenge.reset?.()
      }
    }
  }
  return { widget, take }
})

export const captchaSignInFromSettings = Effect.gen(function* () {
  const { authClient } = yield* AuthSettings
  const binding = yield* captchaBindingFromSettings
  if (!binding) return { SignIn, layer: signInEmailLayer(authClient) }

  const { widget, take } = binding
  const layer = captchaSignInEmailLayer(authClient, take)

  return { SignIn: signInWithCaptcha(widget()), layer, widget }
})
