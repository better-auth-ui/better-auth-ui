import {
  SignInEmail,
  SignInOutcome,
  SignInPasskey,
  SignInUsername
} from "@better-auth-ui/effect-ui"
import { Array, Effect, Fiber, Layer } from "effect"
import { Command, Component } from "effect/ui"
import { BrowserHost } from "effect/ui/html"
import { PasskeyButtonRuntime as PasskeyButton } from "../../components/auth/passkey/button-runtime"
import {
  List,
  Operation,
  type Row,
  type Result
} from "../../components/auth/security-passkeys/client"
import { makePasskeys } from "../../components/auth/security-passkeys/passkeys"
import { challengeSignIn } from "../../components/auth/sign-in-with-username"

const reject = () =>
  Effect.succeed(SignInOutcome.cases.Rejected.make({ reason: "credentials" }))

export function mountSignIn(host: HTMLElement) {
  host.className =
    "grid w-full justify-items-center [&_[data-slot=field-description]:has(a)]:leading-[1.75] [&_[data-slot=passkey-button]]:bg-clip-padding [&_[data-slot=passkey-button]]:px-2.5 [&_[data-slot=passkey-button]]:text-sm [&_[data-slot=passkey-button]]:leading-5 [&_[data-slot=passkey-button]]:shadow-none"
  const form = challengeSignIn({
    passkey: {
      autoFill: true,
      label: "Continue with Passkey",
      error:
        "Preview only. No device prompt was opened and no session was created.",
      Button: Component.provide(
        PasskeyButton,
        SignInPasskey.toLayer(() => Effect.succeed("Unavailable"))
      )
    }
  })
  return BrowserHost.mountEffect(form, { previewLayout: true }, host).pipe(
    Effect.provide(
      Layer.merge(SignInEmail.toLayer(reject), SignInUsername.toLayer(reject))
    )
  )
}

export function mountPasskeys(host: HTMLElement) {
  host.className = "w-full max-w-3xl"
  let rows: readonly (typeof Row.Type)[] = [
    {
      id: "sample",
      name: "Passkey",
      createdAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()
    }
  ]
  const list = Command.make("ListPreviewPasskeys", {}, () =>
    Effect.sync((): typeof List.Type => List.Loaded({ rows }))
  )
  const manage = Command.make(
    "ManagePreviewPasskey",
    { args: { operation: Operation } },
    ({ operation }) =>
      Effect.sync((): typeof Result.Type => {
        if (Operation.is("Rename")(operation)) {
          rows = Array.map(rows, (row) =>
            row.id === operation.id ? { ...row, name: operation.name } : row
          )
          return "confirmed"
        }
        if (Operation.is("Delete")(operation)) {
          rows = Array.filter(rows, (row) => row.id !== operation.id)
          return "confirmed"
        }
        return "failed"
      })
  )
  const card = makePasskeys({
    list,
    manage,
    failureMessage:
      "Preview only. No device prompt was opened or passkey registered."
  })
  return BrowserHost.mountEffect(card, {}, host)
}

export function startPreview(host: HTMLElement, kind: "sign-in" | "passkeys") {
  const application =
    kind === "sign-in"
      ? Effect.asVoid(mountSignIn(host))
      : Effect.asVoid(mountPasskeys(host))
  const fiber = Effect.runFork(
    application.pipe(Effect.andThen(Effect.never), Effect.scoped)
  )
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
