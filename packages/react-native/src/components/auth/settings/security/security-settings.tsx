import { getOrganizationCardKey, useAuth } from "@better-auth-ui/react"
import { cn } from "../../../../lib/cn"
import type { CardVariant } from "../../../../primitives/card"
import { Box } from "../../../../primitives/styled"
import { ActiveSessions } from "./active-sessions"
import { ChangePassword } from "./change-password"
import { LinkedAccounts } from "./linked-accounts"
import type { JSX } from "react/jsx-runtime"

export type SecuritySettingsProps = {
  className?: string | undefined
  variant?: CardVariant | undefined
}

/**
 * Renders the security settings layout including password management, linked accounts, and active sessions.
 *
 * ChangePassword is rendered when password authentication is enabled; LinkedAccounts is rendered when social providers are present.
 * Each registered auth plugin may contribute `securityCards` (for example delete-user, passkeys).
 *
 * @param className - Optional additional CSS class names for the outer container.
 * @param variant - Card variant forwarded to each security settings card.
 * @returns The security settings container as a JSX element.
 */
export function SecuritySettings({
  className,
  variant
}: SecuritySettingsProps): JSX.Element {
  const { emailAndPassword, plugins, socialProviders } = useAuth()

  return (
    <Box className={cn("w-full flex-col gap-4", className)}>
      {emailAndPassword.enabled && <ChangePassword variant={variant} />}
      {!!socialProviders?.length && <LinkedAccounts variant={variant} />}
      <ActiveSessions variant={variant} />
      {plugins.flatMap((plugin) =>
        plugin.securityCards?.map((Card) => (
          <Card
            key={getOrganizationCardKey(plugin.id, Card)}
            variant={variant}
          />
        ))
      )}
    </Box>
  )
}
