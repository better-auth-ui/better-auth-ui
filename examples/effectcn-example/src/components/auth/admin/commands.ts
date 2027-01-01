import {
  adminPlugin,
  type AdminAuthClient
} from "@better-auth-ui/core/plugins/admin"
import { createAuthClient } from "better-auth/client"
import { adminClient } from "better-auth/client/plugins"
import { Effect, Layer, Redacted, Schema } from "effect"
import { Command } from "effect/ui"
import {
  Table,
  Page,
  Inspector,
  readPage,
  readInspector,
  type Config
} from "./runtime"
import { Action, Entries, submitAction } from "./actions"

export class ReadAdminPage extends Command.Service<ReadAdminPage>()(
  "admin/ReadPage",
  { args: { page: Schema.Int, table: Schema.Redacted(Table) }, success: Page }
) {}
export class ReadAdminInspector extends Command.Service<ReadAdminInspector>()(
  "admin/ReadInspector",
  { args: { id: Schema.String }, success: Inspector }
) {}
export class SubmitAdminAction extends Command.Service<SubmitAdminAction>()(
  "admin/SubmitAction",
  {
    args: {
      id: Schema.String,
      action: Action,
      entries: Schema.Redacted(Entries)
    },
    success: Schema.Boolean
  }
) {}
const browserClient = () =>
  createAuthClient({
    baseURL: window.location.origin,
    plugins: [adminClient()],
    fetchOptions: {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store"
    }
  })
function guarded<A>(
  run: (signal: AbortSignal) => Promise<A>,
  fallback: () => A
) {
  return Effect.tryPromise({ try: run, catch: () => undefined }).pipe(
    Effect.orElseSucceed(fallback)
  )
}

export function adminUsersLayer(
  config: Config = adminPlugin(),
  client: () => AdminAuthClient = browserClient,
  navigate: (path: string) => void = (path) => {
    window.location.assign(path)
  }
) {
  return Layer.mergeAll(
    ReadAdminPage.toLayer(({ page, table }) =>
      guarded(
        (signal) =>
          readPage(client(), {
            config,
            page,
            table: Redacted.value(table),
            signal
          }),
        Page.Failed
      )
    ),
    ReadAdminInspector.toLayer(({ id }) =>
      guarded(
        (signal) => readInspector(client(), { config, id, signal }),
        Inspector.Failed
      )
    ),
    SubmitAdminAction.toLayer(({ id, action, entries }) =>
      guarded(
        async (signal) => {
          const ok = await submitAction(client(), {
            config,
            id,
            action,
            entries: Redacted.value(entries),
            signal
          })
          if (ok && action === "impersonate" && config.impersonationRedirectTo)
            navigate(config.impersonationRedirectTo)
          return ok
        },
        () => false
      )
    )
  )
}
