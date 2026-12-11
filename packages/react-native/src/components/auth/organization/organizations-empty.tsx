import { useAuthPlugin } from "@better-auth-ui/react"

import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { Button } from "../../../primitives/button"
import { EmptyState } from "../../../primitives/tabs"
import { Briefcase } from "../../../primitives/ui-icons"
import type { JSX } from "react/jsx-runtime"

export type OrganizationsEmptyProps = {
  onCreatePress: () => void
  isDisabled?: boolean | undefined
}

/**
 * Empty state for the organizations list. Mirrors the heroui
 * `OrganizationsEmpty`, adapted for React Native: the icon chip +
 * title/description + create button are composed via the `EmptyState`
 * primitive instead of raw `div`/`p`/`span` markup, and the gravity-ui
 * `Briefcase` icon becomes RN's `react-native-svg` `Briefcase`.
 */
export function OrganizationsEmpty({
  onCreatePress,
  isDisabled
}: OrganizationsEmptyProps): JSX.Element {
  const { localization: organizationLocalization } =
    useAuthPlugin(organizationPlugin)

  return (
    <EmptyState
      icon={<Briefcase width={18} height={18} />}
      title={organizationLocalization.noOrganizations}
      description={organizationLocalization.organizationsDescription}
      action={
        <Button isDisabled={isDisabled} size="sm" onPress={onCreatePress}>
          {organizationLocalization.createOrganization}
        </Button>
      }
    />
  )
}
