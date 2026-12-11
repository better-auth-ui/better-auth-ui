import { getOrganizationCardKey, useAuth } from "@better-auth-ui/react"

import type { SettingsViewProps } from "../../../lib/auth-plugin"
import { cn } from "../../../lib/cn"
import { Box } from "../../../primitives/styled"
import { OrganizationDangerZone } from "./organization-danger-zone"
import { OrganizationProfile } from "./organization-profile"
import type { JSX } from "react/jsx-runtime"

export type OrganizationSettingsProps = SettingsViewProps & {
  organizationId?: string | undefined
  organizationSlug?: string | undefined
}

/**
 * Organization settings UI: profile card, plugin-contributed cards
 * (`organizationCards`), then danger zone. Mirrors the heroui
 * `OrganizationSettings`, adapted for React Native: the outer `div` becomes a
 * `View` and `variant` is forwarded to each card.
 *
 * @param className - Optional additional class names for the outer container.
 * @param variant - Card variant forwarded to each card.
 * @returns The organization settings UI as a JSX element.
 */
export function OrganizationSettings({
  className,
  organizationId,
  organizationSlug,
  variant
}: OrganizationSettingsProps): JSX.Element {
  const { plugins } = useAuth()

  return (
    <Box className={cn("flex-col gap-4", className)}>
      <OrganizationProfile variant={variant} />

      {organizationId && organizationSlug
        ? plugins.flatMap((plugin) =>
            plugin.organizationCards?.map((Card) => (
              <Card
                key={getOrganizationCardKey(plugin.id, Card)}
                variant={variant}
                organizationId={organizationId}
                organizationSlug={organizationSlug}
              />
            ))
          )
        : null}

      <OrganizationDangerZone variant={variant} />
    </Box>
  )
}
