import { tryGetCurrentAuthEndpointContext } from "@better-auth/core/context"
import type { BetterAuthPlugin } from "better-auth"
import { createAuthMiddleware } from "better-auth/api"
import {
  createFixturePasswordRecoveryLinkWriteGuard,
  linkRecoveryCompletionProviderPath
} from "./fixture-password-recovery-link-write-guard.ts"

export type FixturePasswordRecoveryLinkPolicy = {
  plugin: BetterAuthPlugin
  runScoped: <T>(dispatch: () => Promise<T>) => Promise<T>
}

/** The caller may enter this scope only for admitted fixture confirmation. */
export function createFixturePasswordRecoveryLinkPolicy(): FixturePasswordRecoveryLinkPolicy {
  const guard = createFixturePasswordRecoveryLinkWriteGuard(
    tryGetCurrentAuthEndpointContext
  )
  const plugin = {
    id: "fixture-password-recovery-link-completion",
    init: ({ adapter, options }) => ({
      context: { adapter: guard.wrapAdapter(adapter, options.database) }
    }),
    hooks: {
      before: [
        {
          matcher: ({ path }) => path === linkRecoveryCompletionProviderPath,
          handler: createAuthMiddleware((ctx) => {
            if (!guard.hasActiveScope() || ctx.method !== "POST") {
              return Promise.resolve(undefined)
            }

            // Override only the provider's endpoint-local options, never the
            // instance settings that ordinary and OTP routes also consume.
            return Promise.resolve({
              context: {
                context: {
                  options: {
                    emailAndPassword: { revokeSessionsOnPasswordReset: true }
                  }
                }
              }
            })
          })
        }
      ]
    }
  } satisfies BetterAuthPlugin
  return { plugin, runScoped: guard.runScoped }
}
