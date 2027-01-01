import { Effect, Option, Schema } from "effect"
import {
  LifecycleActionResult,
  LifecycleCapability,
  LifecycleCapabilityResult,
  LifecycleReceipt,
  organizationLifecycleCommandsLayer,
  type OrganizationLifecycleAction
} from "./lifecycle-commands"

const endpoint = "/api/auth/organization-settings/lifecycle"
const validOrganizationId = /^[\w-]{1,128}$/u
const strict = { onExcessProperty: "error" } as const
const decodeCapability = Schema.decodeUnknownOption(LifecycleCapability, strict)
const decodeReceipt = Schema.decodeUnknownOption(LifecycleReceipt, strict)

const request = (
  organizationId: string,
  action?: OrganizationLifecycleAction
) =>
  Effect.tryPromise({
    try: async (signal): Promise<unknown> => {
      if (!validOrganizationId.test(organizationId)) return null
      const path = `${endpoint}/${encodeURIComponent(organizationId)}`
      const response = await fetch(
        action === undefined ? path : `${path}/${action}`,
        {
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          signal,
          ...(action === undefined
            ? { method: "GET" }
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}"
              })
        }
      )
      return response.ok ? response.json() : null
    },
    catch: () => null
  }).pipe(Effect.catch(() => Effect.succeed(null)))

export const organizationLifecycleLayer = () =>
  organizationLifecycleCommandsLayer({
    read: ({ organizationId }) =>
      request(organizationId).pipe(
        Effect.map((input) => {
          const maybeCapability = decodeCapability(input)
          if (
            Option.isNone(maybeCapability) ||
            maybeCapability.value.organizationId !== organizationId
          )
            return LifecycleCapabilityResult.Unavailable()
          return LifecycleCapabilityResult.Loaded({
            capability: maybeCapability.value
          })
        })
      ),
    runAction: ({ action, organizationId }) =>
      request(organizationId, action).pipe(
        Effect.map((input) => {
          const maybeReceipt = decodeReceipt(input)
          if (
            Option.isNone(maybeReceipt) ||
            maybeReceipt.value.organizationId !== organizationId ||
            maybeReceipt.value.action !== action
          )
            return LifecycleActionResult.Unavailable()
          return LifecycleActionResult.Confirmed({
            receipt: maybeReceipt.value
          })
        })
      )
  })
