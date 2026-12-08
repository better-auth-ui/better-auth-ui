import type { MultiSessionAuthClient } from "@better-auth-ui/core/plugins/multi-session"
import { useAuth } from "@better-auth-ui/react"
import { useSetActiveSession } from "@better-auth-ui/react/plugins/multi-session"
import type { Session, User } from "better-auth"
import { Menu } from "../../../primitives/menu"
import { Spinner } from "../../../primitives/spinner"
import { Box } from "../../../primitives/styled"
import { UserView } from "../user/user-view"
import type { JSX } from "react/jsx-runtime"

type DeviceSession = {
  session: Session
  user: User
}

export type SwitchAccountSubmenuItemProps = {
  deviceSession: DeviceSession
  hideSubtitle?: boolean | undefined
}

/**
 * Render a menu item for switching to a different authenticated session.
 *
 * @param deviceSession - The device session to display and switch to when pressed
 * @returns The switch account menu item as a JSX element
 */
export function SwitchAccountSubmenuItem({
  deviceSession,
  hideSubtitle
}: SwitchAccountSubmenuItemProps): JSX.Element {
  const { authClient } = useAuth<MultiSessionAuthClient>()
  const { mutate: setActiveSession, isPending } =
    useSetActiveSession(authClient)

  return (
    <Menu.Item
      className="px-2"
      isDisabled={isPending}
      onPress={() => {
        setActiveSession({ sessionToken: deviceSession.session.token })
      }}
    >
      <Box className="flex-1 flex-row items-center">
        <UserView user={deviceSession.user} hideSubtitle={hideSubtitle} />

        {isPending && <Spinner size="sm" color="current" className="ml-auto" />}
      </Box>
    </Menu.Item>
  )
}
