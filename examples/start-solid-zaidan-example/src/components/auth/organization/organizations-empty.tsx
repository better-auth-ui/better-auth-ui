import type { OrganizationLocalization } from "@better-auth-ui/core/plugins/organization"
import {
  organizationLocalization,
  organizationPlugin
} from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthPlugin } from "@better-auth-ui/solid"
import { Show } from "solid-js"
import { Briefcase } from "lucide-solid"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from "@/components/ui/empty"

export type OrganizationsEmptyProps = {
  onCreatePress: () => void
  canCreate?: boolean
}

type OrganizationPluginConfig = {
  localization?: OrganizationLocalization
}

export function OrganizationsEmpty(props: OrganizationsEmptyProps) {
  const auth = useAuth()
  const config = useAuthPlugin(organizationPlugin)
  const organizationConfig = () =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- reads the config of a plugin registered by id
    auth.plugins.find((plugin) => plugin.id === organizationPlugin.id) as
      | OrganizationPluginConfig
      | undefined

  const localization = () =>
    organizationConfig()?.localization ?? organizationLocalization

  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Briefcase />
        </EmptyMedia>
        <EmptyTitle>{localization().noOrganizations}</EmptyTitle>
        <EmptyDescription>
          {localization().organizationsDescription}
        </EmptyDescription>
      </EmptyHeader>
      <Show when={config.allowOrganizationCreation}>
        <EmptyContent>
          <Button
            size="sm"
            disabled={props.canCreate === false}
            onClick={props.onCreatePress}
          >
            {localization().createOrganization}
          </Button>
        </EmptyContent>
      </Show>
    </Empty>
  )
}
