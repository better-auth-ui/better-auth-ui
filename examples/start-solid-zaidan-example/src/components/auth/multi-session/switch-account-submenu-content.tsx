import {
  type MultiSessionAuthClient,
  multiSessionPlugin as coreMultiSessionPlugin,
  type MultiSessionLocalization,
  multiSessionLocalization
} from "@better-auth-ui/core/plugins/multi-session"
import { AuthLink, useAuth, useSession } from "@better-auth-ui/solid"
import { useListDeviceSessions } from "@better-auth-ui/solid/plugins/multi-session"
import { Check, CirclePlus } from "lucide-solid"
import { For, Show } from "solid-js"
import { UserView } from "@/components/auth/user/user-view"
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSubContent
} from "@/components/ui/dropdown-menu"
import { SwitchAccountSubmenuItem } from "./switch-account-submenu-item"

export function SwitchAccountSubmenuContent() {
  const auth = useAuth<MultiSessionAuthClient>()
  const session = useSession(auth.authClient)
  const multiSessionPluginConfig = () =>
    auth.plugins.find((plugin) => plugin.id === coreMultiSessionPlugin.id)
  const multiSessionLabels = (): MultiSessionLocalization => ({
    ...multiSessionLocalization,
    ...(multiSessionPluginConfig()?.localization as
      | Partial<MultiSessionLocalization>
      | undefined)
  })
  const deviceSessions = useListDeviceSessions(auth.authClient)
  const otherDeviceSessions = () => {
    const sessions = deviceSessions.data ?? []

    return sessions.filter(
      (deviceSession) => deviceSession.session.id !== session.data?.session.id
    )
  }

  return (
    <DropdownMenuSubContent class="min-w-48 max-w-[48svw] md:min-w-56">
      <DropdownMenuItem>
        <UserView
          isPending={deviceSessions.isPending}
          user={session.data?.user}
        />
        <Show when={!deviceSessions.isPending}>
          <Check class="ml-auto size-4" />
        </Show>
      </DropdownMenuItem>

      <For each={otherDeviceSessions()}>
        {(deviceSession) => (
          <SwitchAccountSubmenuItem deviceSession={deviceSession} />
        )}
      </For>

      <DropdownMenuSeparator />

      <DropdownMenuItem
        as={AuthLink}
        class="gap-1.5 rounded-md px-1.5 py-1 text-sm focus:bg-accent focus:text-accent-foreground"
        href={`${auth.basePaths.auth}/${auth.viewPaths.auth.signIn}`}
        onKeyDown={(event: KeyboardEvent & { currentTarget: HTMLElement }) => {
          // Links activate natively on Enter only; menu items also use Space.
          if (event.key !== " ") return

          event.preventDefault()
          event.currentTarget.click()
        }}
      >
        <CirclePlus class="size-4 text-muted-foreground" />
        {multiSessionLabels().addAccount}
      </DropdownMenuItem>
    </DropdownMenuSubContent>
  )
}
