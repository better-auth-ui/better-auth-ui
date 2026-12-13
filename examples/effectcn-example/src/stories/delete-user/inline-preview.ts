import { AuthSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Fiber, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { DangerZone } from "../../components/auth/security-delete-account/danger-zone"
import {
  deleteUserPlugin,
  DeleteTransport
} from "../../components/auth/delete-user-plugin"

export function startPreview(host: HTMLElement) {
  host.className = "w-full max-w-3xl"
  const settings = AuthSettings.layer({
    authClient: createAuthClient({
      fetchOptions: {
        customFetchImpl: () => Promise.reject(new Error("Preview only"))
      }
    }),
    plugins: [
      deleteUserPlugin({
        localization: {
          deleteUserSuccess: "Preview only. No account was deleted."
        }
      })
    ]
  })
  const preview = Layer.succeed(DeleteTransport, {
    read: () => Promise.resolve(true),
    submit: () => Promise.resolve("deleted" as const)
  })
  const fiber = BrowserHost.mountEffect(DangerZone, {}, host).pipe(
    Effect.provide(Layer.merge(settings, preview)),
    Effect.andThen(Effect.never),
    Effect.scoped,
    Effect.runFork
  )
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
