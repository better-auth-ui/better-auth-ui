import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import { ArrowRightArrowLeft } from "@gravity-ui/icons"
import { Dropdown, Label } from "@heroui/react"

import { multiSessionPlugin } from "@better-auth-ui/core/plugins/multi-session"

import { SwitchAccountSubmenuContent } from "./switch-account-submenu-content"
import type { JSX } from "react/jsx-runtime"
import { definedProps } from "../../../lib/defined-props"

export type SwitchAccountSubmenuProps = {
  className?: string | undefined
  hideSubtitle?: boolean
}

/**
 * Render a dropdown submenu for switching between multiple authenticated sessions.
 *
 * This component renders as a submenu trigger that opens the switch account menu.
 * It should be rendered inside a Dropdown.Menu.
 *
 * @param className - Optional additional CSS class names
 * @returns The switch account submenu as a JSX element
 */
export function SwitchAccountSubmenu({
  className,
  hideSubtitle
}: SwitchAccountSubmenuProps): JSX.Element | null {
  const { authClient } = useAuth()
  const { data: session } = useSession(authClient)
  const { localization: multiSessionLocalization } =
    useAuthPlugin(multiSessionPlugin)

  if (!session) {
    return null
  }

  return (
    <Dropdown.SubmenuTrigger>
      <Dropdown.Item
        {...definedProps({ className })}
        textValue={multiSessionLocalization.switchAccount}
      >
        <ArrowRightArrowLeft className="text-muted" />

        <Label>{multiSessionLocalization.switchAccount}</Label>

        <Dropdown.SubmenuIndicator />
      </Dropdown.Item>

      <SwitchAccountSubmenuContent hideSubtitle={hideSubtitle} />
    </Dropdown.SubmenuTrigger>
  )
}
