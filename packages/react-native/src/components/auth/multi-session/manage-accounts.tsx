import type { MultiSessionAuthClient } from "@better-auth-ui/core/plugins/multi-session"
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import { useListDeviceSessions } from "@better-auth-ui/react/plugins/multi-session"
import { multiSessionPlugin } from "@better-auth-ui/core/plugins/multi-session"
import { cn } from "../../../lib/cn"
import { Card, type CardVariant } from "../../../primitives/card"
import { Box, Txt } from "../../../primitives/styled"
import { ManageAccount } from "./manage-account"
import type { JSX } from "react/jsx-runtime"

export type ManageAccountsProps = {
  className?: string | undefined
  variant?: CardVariant | undefined
}

/**
 * Render a card that lists and manages all device sessions for the current user.
 *
 * Shows each session with user information and actions to switch to or revoke a session.
 * When device session data is loading, a pending placeholder row is displayed.
 *
 * @returns A JSX element containing the accounts management card
 */
export function ManageAccounts({
  className,
  variant
}: ManageAccountsProps): JSX.Element {
  const { authClient } = useAuth<MultiSessionAuthClient>()
  const { localization: multiSessionLocalization } =
    useAuthPlugin(multiSessionPlugin)
  const { data: session } = useSession(authClient)

  const { data: deviceSessions, isPending } = useListDeviceSessions(authClient)

  const otherSessions = deviceSessions?.filter(
    (deviceSession) => deviceSession.session.id !== session?.session.id
  )

  const allRows = [
    {
      key: session?.session.id ?? "current",
      deviceSession: !isPending ? session : null,
      isPending
    },
    ...(otherSessions?.map((deviceSession) => ({
      key: deviceSession.session.id,
      deviceSession,
      isPending: false
    })) ?? [])
  ]

  return (
    <Box>
      <Txt className="mb-3 text-sm font-semibold text-foreground">
        {multiSessionLocalization.manageAccounts}
      </Txt>

      <Card className={cn(className)} variant={variant}>
        <Card.Content className="gap-0">
          {allRows.map((row, index) => (
            <Box key={row.key}>
              {index > 0 && (
                <Box className="-mx-4 my-4 border-b border-dashed border-border" />
              )}

              <ManageAccount
                deviceSession={row.deviceSession}
                isPending={row.isPending}
              />
            </Box>
          ))}
        </Card.Content>
      </Card>
    </Box>
  )
}
