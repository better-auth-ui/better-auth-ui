import {
  AuthSettings,
  SessionStatus,
  SignInEmail,
  SignOut as SignOutCommand,
  SignUpEmail,
  SignUpEmailDetailed,
  SignUpWithEmail,
  SignUpWithEmailDetailed
} from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Layer, Option } from "effect"
import { expect, it } from "vitest"
import { authViewLayer } from "./components/auth/auth"
import { signOutViewLayer } from "./components/auth/sign-out"

const authClient = createAuthClient()

function inspect<A>(viewLayer: Layer.Layer<A, never, AuthSettings>) {
  const authSettings = AuthSettings.layer({ authClient })
  const layers = viewLayer.pipe(Layer.provideMerge(authSettings))
  return Effect.runPromise(
    Effect.gen(function* () {
      const settings = yield* AuthSettings
      expect(settings.authClient).toBe(authClient)
      return {
        signIn: Option.isSome(yield* Effect.serviceOption(SignInEmail)),
        usernameSignUp: Option.isSome(yield* Effect.serviceOption(SignUpEmail)),
        usernameSignUpDetailed: Option.isSome(
          yield* Effect.serviceOption(SignUpEmailDetailed)
        ),
        emailSignUp: Option.isSome(
          yield* Effect.serviceOption(SignUpWithEmail)
        ),
        emailSignUpDetailed: Option.isSome(
          yield* Effect.serviceOption(SignUpWithEmailDetailed)
        ),
        session: Option.isSome(yield* Effect.serviceOption(SessionStatus)),
        signOut: Option.isSome(yield* Effect.serviceOption(SignOutCommand))
      }
    }).pipe(Effect.provide(layers))
  )
}

it("the Auth view group supplies Sign In and no other commands", async () => {
  expect(await inspect(authViewLayer)).toStrictEqual({
    signIn: true,
    usernameSignUp: false,
    usernameSignUpDetailed: false,
    emailSignUp: false,
    emailSignUpDetailed: false,
    session: false,
    signOut: false
  })
})

it("Sign Out is a separate group that can be added explicitly", async () => {
  expect(await inspect(signOutViewLayer)).toStrictEqual({
    signIn: false,
    usernameSignUp: false,
    usernameSignUpDetailed: false,
    emailSignUp: false,
    emailSignUpDetailed: false,
    session: false,
    signOut: true
  })
  expect(
    await inspect(Layer.mergeAll(authViewLayer, signOutViewLayer))
  ).toStrictEqual({
    signIn: true,
    usernameSignUp: false,
    usernameSignUpDetailed: false,
    emailSignUp: false,
    emailSignUpDetailed: false,
    session: false,
    signOut: true
  })
})
