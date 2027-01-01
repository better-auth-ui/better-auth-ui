import {
  AuthSettings,
  promptOneTap,
  readOneTapOptions,
  SessionStatus,
  sessionStatusLayer,
  twoFactorPlugin,
  type OneTapClient,
  type OneTapView
} from "@better-auth-ui/effect-ui"
import { getAuthErrorMessage } from "@better-auth-ui/core"
import { oneTapMutationKeys } from "@better-auth-ui/core/plugins/one-tap"
import type { TwoFactorMethod } from "@better-auth-ui/core/plugins/two-factor"
import { Context, Effect, Option, Redacted, Stream } from "effect"
import { Subscription } from "effect/ui"

/** Optional navigation for views whose public event contract has no challenge event. */
export class OneTapChallengeContinuation extends Context.Service<
  OneTapChallengeContinuation,
  (methods: TwoFactorMethod[]) => void
>()("effectcn/OneTapChallengeContinuation") {}

function supportsOneTap(client: object): client is OneTapClient {
  return typeof Reflect.get(client, "oneTap") === "function"
}

export function oneTapSubscription<Message>({
  view,
  signedIn,
  rejected,
  challenge,
  settings
}: {
  readonly view: OneTapView
  readonly rejected: (notice: { message: Redacted.Redacted }) => Message
  readonly signedIn: Message
  readonly challenge?: (methods: TwoFactorMethod[]) => Message
  readonly settings?: AuthSettings["Service"] | undefined
}) {
  const listen = Effect.gen(function* () {
    const auth =
      settings ??
      Option.getOrUndefined(yield* Effect.serviceOption(AuthSettings))
    if (!auth) return Option.none<Message>()
    const options = Option.getOrUndefined(readOneTapOptions(auth))
    if (
      !options?.promptViews.includes(view) ||
      !supportsOneTap(auth.authClient)
    )
      return Option.none<Message>()
    const client = auth.authClient
    const continuation = Option.getOrUndefined(
      yield* Effect.serviceOption(OneTapChallengeContinuation)
    )
    const hasChallengeRoute = auth.plugins.some(
      (plugin) =>
        plugin.id === twoFactorPlugin.id &&
        plugin.viewPaths?.auth?.["twoFactor"]
    )
    const controller = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (current) =>
        Effect.sync(() => {
          current.abort()
        })
    )
    return yield* Effect.callback<Option.Option<Message>>((resume) => {
      void promptOneTap(client, {
        options,
        view,
        signal: controller.signal,
        onError: (error) => {
          const message = getAuthErrorMessage(
            error,
            auth.localization,
            oneTapMutationKeys.prompt
          )
          resume(
            Effect.succeed(
              message
                ? Option.some(rejected({ message: Redacted.make(message) }))
                : Option.none()
            )
          )
        },
        onSuccess: () => {
          resume(
            SessionStatus.make().effect.pipe(
              Effect.provide(sessionStatusLayer(client)),
              Effect.map((status) =>
                status === "signedIn" ? Option.some(signedIn) : Option.none()
              )
            )
          )
        },
        ...(hasChallengeRoute &&
          (challenge || continuation) && {
            onTwoFactor: (methods) => {
              resume(
                Effect.sync(() => {
                  if (challenge) return Option.some(challenge(methods))
                  continuation?.(methods)
                  return Option.none<Message>()
                })
              )
            }
          })
      })
    })
  })
  return Subscription.make(
    "one-tap",
    Stream.fromEffect(Effect.scoped(listen)).pipe(
      Stream.filter(Option.isSome),
      Stream.map((value) => value.value)
    )
  )
}
