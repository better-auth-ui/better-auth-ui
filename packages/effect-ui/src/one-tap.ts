import { createAuthPlugin, type AuthPluginBase } from "@better-auth-ui/core"
import type {
  OneTapAuthClient,
  PromptOneTapParams
} from "@better-auth-ui/core/plugins/one-tap"
import {
  isTwoFactorRedirect,
  parseTwoFactorMethods,
  type TwoFactorMethod
} from "@better-auth-ui/core/plugins/two-factor"
import { Array, type Option } from "effect"
import type { AuthSettings } from "./auth-layer"

export type OneTapView = "signIn" | "signUp"

type ActionOptions = Omit<
  PromptOneTapParams<OneTapAuthClient>,
  "button" | "callbackURL" | "context" | "fetchOptions"
>

export type OneTapPluginOptions = ActionOptions & {
  readonly views?: readonly OneTapView[]
}

export type OneTapOptions = {
  readonly promptViews: readonly OneTapView[]
  readonly actionOptions: ActionOptions
}

const configured = Symbol("oneTap")

export const oneTapPlugin = createAuthPlugin(
  "oneTap",
  ({ views = ["signIn"], ...actionOptions }: OneTapPluginOptions = {}) => ({
    [configured]: true,
    promptViews: views,
    actionOptions
  })
)

export function readOneTapOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
): Option.Option<OneTapOptions> {
  return Array.findFirst(
    settings.plugins,
    (plugin): plugin is AuthPluginBase & OneTapOptions =>
      plugin.id === oneTapPlugin.id && configured in plugin
  )
}

export type OneTapClient = {
  oneTap: (
    options: ActionOptions & {
      context: "signup" | "signin"
      fetchOptions: {
        signal: AbortSignal
        throw: true
        onSuccess: (context: { data: unknown }) => Promise<void>
        onError?: (context: { error: unknown }) => void
      }
    }
  ) => Promise<void>
}

/** Invoke once per mount. Better Auth can deliver fetch success after the prompt promise settles. */
export async function promptOneTap(
  client: OneTapClient,
  {
    options,
    view,
    signal,
    onError,
    onSuccess,
    onTwoFactor
  }: {
    readonly options: OneTapOptions
    readonly view: OneTapView
    readonly signal: AbortSignal
    readonly onSuccess: () => void | Promise<void>
    readonly onError?: (error: unknown) => void
    readonly onTwoFactor?: (methods: TwoFactorMethod[]) => void | Promise<void>
  }
): Promise<void> {
  if (signal.aborted || !options.promptViews.includes(view)) {
    return
  }

  const { onPromptNotification, ...actionOptions } = options.actionOptions
  let errorDelivered = false
  function deliverError(error: unknown) {
    if (signal.aborted || errorDelivered || !onError) return
    errorDelivered = true
    onError(error)
  }

  try {
    await client.oneTap({
      ...actionOptions,
      ...(onPromptNotification && {
        onPromptNotification: (notification: unknown) => {
          if (!signal.aborted) {
            onPromptNotification(notification)
          }
        }
      }),
      context: view === "signUp" ? "signup" : "signin",
      fetchOptions: {
        signal,
        throw: true,
        ...(onError && {
          onError: ({ error }) => {
            deliverError(error)
          }
        }),
        onSuccess: async ({ data }) => {
          if (signal.aborted) {
            return
          }
          if (onTwoFactor && isTwoFactorRedirect(data)) {
            await onTwoFactor(parseTwoFactorMethods(data.twoFactorMethods))
          } else {
            await onSuccess()
          }
        }
      }
    })
  } catch (error) {
    if (!onError) throw error
    deliverError(error)
  }
}
