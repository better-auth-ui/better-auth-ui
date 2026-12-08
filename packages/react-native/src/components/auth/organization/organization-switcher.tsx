import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import {
  useActiveOrganization,
  useListOrganizations
} from "@better-auth-ui/react/plugins/organization"
import type { Organization } from "better-auth/client"
import { type JSX, type ReactNode, useState } from "react"

import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { cn } from "../../../lib/cn"
import { useThemeColors } from "../../../lib/theme-colors"
import { useAuthNavigation } from "../../../navigation/navigation-context"
import { Button, type ButtonProps } from "../../../primitives/button"
import { Menu } from "../../../primitives/menu"
import { Box, Btn, Txt } from "../../../primitives/styled"
import {
  ChevronsExpandVertical,
  CirclePlus,
  Gear
} from "../../../primitives/ui-icons"
import { UserView } from "../user/user-view"
import { CreateOrganizationDialog } from "./create-organization-dialog"
import { OrganizationView } from "./organization-view"

/** Props for the {@link OrganizationSwitcher} component. */
export type OrganizationSwitcherProps = {
  className?: string | undefined
  variant?: ButtonProps["variant"] | undefined
  /** Avatar size for the trigger / rows. */
  size?: "sm" | "md" | "lg" | undefined
  trigger?: ReactNode | undefined
  hideCreate?: boolean | undefined
  hidePersonal?: boolean | undefined
  hideSettings?: boolean | undefined
  hideSlug?: boolean | undefined
  setActive?: ((organization: Organization | null) => void) | undefined
}

/**
 * Renders an organizations menu with a trigger button, header summary, and a
 * list of organizations to switch to. Mirrors the heroui `OrganizationSwitcher`,
 * adapted for React Native: the `Dropdown` popover becomes the shared `Menu`
 * bottom-sheet primitive (same pattern as `UserButton`'s menu), and the
 * "Manage" affordance and organization switching go through
 * `useAuthNavigation().push(...)` instead of raw
 * URL navigation.
 */
export function OrganizationSwitcher({
  className,
  hideCreate,
  hidePersonal,
  hideSettings,
  hideSlug = true,
  setActive,
  variant = "ghost",
  size = "md",
  trigger,
  ...props
}: OrganizationSwitcherProps & Omit<ButtonProps, "size">): JSX.Element {
  const { authClient, localization } = useAuth<OrganizationAuthClient>()
  const { data: session, isPending: sessionPending } = useSession(authClient)
  const {
    localization: organizationLocalization,
    allowOrganizationCreation,
    organizationLimit
  } = useAuthPlugin(organizationPlugin)

  const navigation = useAuthNavigation()
  const colors = useThemeColors()

  const { data: activeOrganization, isPending: activeOrganizationPending } =
    useActiveOrganization(authClient)

  const { data: organizations, isPending: organizationsPending } =
    useListOrganizations(authClient)

  const isPending =
    sessionPending ||
    (!!session && (organizationsPending || activeOrganizationPending))

  const [createOpen, setCreateOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  function handleSetActive(organization: Organization | null) {
    if (setActive) {
      setActive(organization)
    } else if (organization) {
      navigation.push({
        section: "organization",
        view: "settings",
        slug: organization.slug
      })
    } else {
      navigation.push({ section: "settings", view: "account" })
    }
  }

  function manageActiveOrganization() {
    setMenuOpen(false)
    if (activeOrganization) {
      navigation.push({
        section: "organization",
        view: "settings",
        slug: activeOrganization.slug
      })
    } else {
      navigation.push({ section: "organization", view: "settings" })
    }
  }

  function managePersonalAccount() {
    setMenuOpen(false)
    navigation.push({ section: "settings", view: "account" })
  }

  const otherOrganizations = organizations?.filter(
    (organization) => organization.id !== activeOrganization?.id
  )

  return (
    <>
      {trigger ? (
        <Btn
          onPress={() => {
            setMenuOpen(true)
          }}
        >
          {trigger}
        </Btn>
      ) : (
        <Button
          variant={variant}
          className={cn("h-auto flex-row items-center px-2 py-2", className)}
          isDisabled={!session || isPending}
          aria-label={organizationLocalization.organization}
          {...props}
          onPress={(event) => {
            props.onPress?.(event)
            setMenuOpen(true)
          }}
        >
          {isPending ? (
            <OrganizationView
              size={size}
              isPending
              hideRole
              hideSlug={hideSlug}
            />
          ) : activeOrganization ? (
            <OrganizationView size={size} hideRole hideSlug={hideSlug} />
          ) : session && !hidePersonal ? (
            <UserView size={size} hideSubtitle={hideSlug} />
          ) : (
            <OrganizationView
              size={size}
              hideRole
              hideSlug={hideSlug}
              organization={{ name: organizationLocalization.organization }}
            />
          )}

          <ChevronsExpandVertical
            width={12}
            height={12}
            color={colors.muted}
            className="ml-auto shrink-0"
          />
        </Button>
      )}

      <Menu isOpen={menuOpen} onOpenChange={setMenuOpen}>
        {activeOrganization ? (
          <Box className="flex-row items-center justify-between gap-4 px-2 pt-1 pb-2">
            <OrganizationView
              hideRole
              hideSlug={hideSlug}
              organization={activeOrganization}
            />

            {!hideSettings && (
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 gap-2"
                onPress={manageActiveOrganization}
              >
                <Gear width={16} height={16} color={colors.muted} />
                {organizationLocalization.manage}
              </Button>
            )}
          </Box>
        ) : !isPending && session?.user && !hidePersonal ? (
          <Box className="flex-row items-center justify-between gap-4 px-2 pt-1 pb-2">
            <UserView hideSubtitle={hideSlug} />

            {!hideSettings && (
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 gap-2"
                onPress={managePersonalAccount}
              >
                <Gear width={16} height={16} color={colors.muted} />
                {localization.settings.settings}
              </Button>
            )}
          </Box>
        ) : null}

        {!!activeOrganization && !hidePersonal && (
          <Menu.Item
            onPress={() => {
              handleSetActive(null)
            }}
          >
            <UserView hideSubtitle={hideSlug} />
          </Menu.Item>
        )}

        {otherOrganizations?.map((organization) => (
          <Menu.Item
            key={organization.id}
            onPress={() => {
              handleSetActive(organization)
            }}
          >
            <OrganizationView
              hideRole
              hideSlug={hideSlug}
              organization={organization}
            />
          </Menu.Item>
        ))}

        {!hideCreate && allowOrganizationCreation && (
          <Menu.Item
            icon={<CirclePlus width={18} height={18} color={colors.muted} />}
            isDisabled={
              organizationLimit !== undefined &&
              (organizations?.length ?? 0) >= organizationLimit
            }
            onPress={() => {
              setCreateOpen(true)
            }}
          >
            <Txt className="text-sm text-foreground">
              {organizationLocalization.createOrganization}
            </Txt>
          </Menu.Item>
        )}
      </Menu>

      <CreateOrganizationDialog
        isOpen={createOpen}
        onOpenChange={setCreateOpen}
      />
    </>
  )
}
