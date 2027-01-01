import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { Admin } from "./components/auth/admin/admin"
import {
  ReadAdminPage,
  ReadAdminInspector,
  SubmitAdminAction
} from "./components/auth/admin/commands"
import { Inspector, Page } from "./components/auth/admin/runtime"

// The example route exists even when the provider is not installed, as in shadcn.
// No Better Auth client is constructed for this unregistered host.
const unregistered = Layer.mergeAll(
  ReadAdminPage.toLayer(() =>
    Effect.succeed(Page.Denied({ canCreate: false, canSetRole: false }))
  ),
  ReadAdminInspector.toLayer(() => Effect.succeed(Inspector.Denied())),
  SubmitAdminAction.toLayer(() => Effect.succeed(false))
)

export function mountDefaultAdminUsers(root: HTMLElement) {
  return Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        yield* BrowserHost.mountEffect(Admin, { view: "users" }, root)
        yield* Effect.never
      }).pipe(Effect.provide(unregistered))
    )
  )
}
