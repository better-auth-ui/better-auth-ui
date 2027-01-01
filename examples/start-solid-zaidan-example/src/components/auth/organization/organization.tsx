import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthPlugin } from "@better-auth-ui/solid"
import {
  useActiveOrganization,
  useHasPermission
} from "@better-auth-ui/solid/plugins/organization"
import {
  ShieldCheck as RolesIcon,
  Settings as SettingsIcon,
  UsersRound as TeamsIcon,
  Users as UsersIcon
} from "lucide-solid"
import { createMemo, For, Show } from "solid-js"
import { Dynamic } from "solid-js/web"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { createOrganizationPath } from "./organization-path"
import { OrganizationPeople } from "./organization-people"
import { OrganizationRoles } from "./organization-roles"
import { OrganizationSettings } from "./organization-settings"
import { OrganizationTeams } from "./organization-teams"

export type OrganizationProps = {
  path: string
  slug?: string
}

export function Organization(props: OrganizationProps) {
  const auth = useAuth<OrganizationAuthClient>()
  const config = useAuthPlugin(organizationPlugin)
  const activeOrganization = useActiveOrganization(auth.authClient)
  const extensionTabs = () =>
    auth.plugins.flatMap((plugin) => plugin.organizationTabs ?? [])
  const rolesEnabled = () => config.dynamicAccessControl?.enabled === true
  const canReadRoles = useHasPermission(auth.authClient, () => ({
    organizationId: activeOrganization.data?.id,
    permissions: { ac: ["read"] },
    enabled: rolesEnabled() && Boolean(activeOrganization.data?.id)
  }))
  const currentPath = createMemo(() => {
    if (!rolesEnabled() && props.path === config.viewPaths.organization.roles) {
      throw new Error(
        "[Better Auth UI] The roles view requires dynamic access control."
      )
    }

    return props.path
  })
  const selectedPath = createMemo(() =>
    currentPath() === config.viewPaths.organization.roles &&
    !canReadRoles.isPending &&
    !canReadRoles.data?.success
      ? config.viewPaths.organization.settings
      : currentPath()
  )

  const handlePathChange = (path: string) => {
    if (!props.slug) return

    auth.navigate({
      to: createOrganizationPath({
        basePath: auth.basePaths.organization,
        slugPrefix: config.slugPrefix,
        slug: props.slug,
        path
      })
    })
  }

  return (
    <Tabs
      value={selectedPath()}
      onChange={handlePathChange}
      class="w-full gap-4 md:gap-6"
    >
      <TabsList
        class="max-w-full min-h-fit flex-wrap gap-y-1"
        aria-label="Organization sections"
      >
        <TabsTrigger
          class="h-auto min-h-7 flex-auto gap-1 whitespace-normal"
          value={config.viewPaths.organization.settings}
        >
          <SettingsIcon class="text-muted-foreground" />
          Settings
        </TabsTrigger>
        <Show when={config.teams}>
          <TabsTrigger
            class="h-auto min-h-7 flex-auto gap-1 whitespace-normal"
            value={config.viewPaths.organization.teams}
          >
            <TeamsIcon class="text-muted-foreground" />
            {config.localization.teams}
          </TabsTrigger>
        </Show>
        <Show when={rolesEnabled()}>
          <TabsTrigger
            class="h-auto min-h-7 flex-auto gap-1 whitespace-normal"
            disabled={canReadRoles.isPending || !canReadRoles.data?.success}
            value={config.viewPaths.organization.roles}
          >
            <RolesIcon class="text-muted-foreground" />
            {config.localization.roles}
          </TabsTrigger>
        </Show>
        <For each={extensionTabs()}>
          {(tab) => (
            <TabsTrigger
              class="h-auto min-h-7 flex-auto gap-1 whitespace-normal"
              value={tab.path}
            >
              <Dynamic component={tab.label} />
            </TabsTrigger>
          )}
        </For>
        <TabsTrigger
          class="h-auto min-h-7 flex-auto gap-1 whitespace-normal"
          value={config.viewPaths.organization.people}
        >
          <UsersIcon class="text-muted-foreground" />
          People
        </TabsTrigger>
      </TabsList>

      <Show
        when={activeOrganization.data}
        fallback={
          <div class="flex flex-col gap-4">
            <Skeleton class="h-10 w-full" />
            <Skeleton class="h-32 w-full" />
          </div>
        }
      >
        {(currentOrganization) => (
          <>
            <TabsContent
              value={config.viewPaths.organization.settings}
              tabIndex={-1}
            >
              <OrganizationSettings
                organizationId={currentOrganization().id}
                organizationSlug={currentOrganization().slug}
              />
            </TabsContent>

            <TabsContent
              value={config.viewPaths.organization.people}
              tabIndex={-1}
            >
              <OrganizationPeople organizationId={currentOrganization().id} />
            </TabsContent>
            <Show when={config.teams}>
              <TabsContent
                value={config.viewPaths.organization.teams}
                tabIndex={-1}
              >
                <OrganizationTeams />
              </TabsContent>
            </Show>
            <Show when={rolesEnabled()}>
              <TabsContent
                value={config.viewPaths.organization.roles}
                tabIndex={-1}
              >
                <Show when={canReadRoles.data?.success}>
                  <OrganizationRoles
                    organizationId={currentOrganization().id}
                  />
                </Show>
              </TabsContent>
            </Show>
            <For each={extensionTabs()}>
              {(tab) => (
                <TabsContent value={tab.path} tabIndex={-1}>
                  <Dynamic
                    component={tab.component}
                    organizationId={currentOrganization().id}
                    organizationSlug={currentOrganization().slug}
                  />
                </TabsContent>
              )}
            </For>
          </>
        )}
      </Show>
    </Tabs>
  )
}
