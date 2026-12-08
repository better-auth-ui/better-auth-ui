import {
  type AdminAuthClient,
  isImpersonatingSession,
  adminPlugin
} from "@better-auth-ui/core/plugins/admin"
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import { useStopImpersonating } from "@better-auth-ui/react/plugins/admin"
import { ArrowRotateLeft } from "@gravity-ui/icons"
import { Dropdown, Label, Spinner } from "@heroui/react"
import type { JSX } from "react/jsx-runtime"
import { definedProps } from "../../../lib/defined-props"

export type StopImpersonatingProps = {
  className?: string | undefined
}

/**
 * Restore the administrator's session when the current session is
 * impersonating another user.
 */
export function StopImpersonating({
  className
}: StopImpersonatingProps): JSX.Element | null {
  const { authClient } = useAuth<AdminAuthClient>()
  const { localization } = useAuthPlugin(adminPlugin)
  const { data: session } = useSession(authClient)
  const stopImpersonating = useStopImpersonating(authClient)

  if (!isImpersonatingSession(session)) {
    return null
  }

  return (
    <Dropdown.Item
      {...definedProps({ className })}
      isDisabled={stopImpersonating.isPending}
      onPress={() => {
        stopImpersonating.mutate(undefined)
      }}
      textValue={localization.stopImpersonating}
    >
      {stopImpersonating.isPending ? (
        <Spinner color="current" size="sm" />
      ) : (
        <ArrowRotateLeft className="text-muted" />
      )}

      <Label>{localization.stopImpersonating}</Label>
    </Dropdown.Item>
  )
}
