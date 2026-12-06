import { useAuth, useSession } from "@better-auth-ui/solid"
import {
  ChevronsUpDown,
  LogIn,
  LogOut,
  Settings,
  User,
  UserRoundPlus
} from "lucide-solid"
import type { Component, JSX } from "solid-js"
import {
  createMemo,
  createSignal,
  For,
  mergeProps,
  onMount,
  Show
} from "solid-js"
import { Dynamic } from "solid-js/web"
import { UserAvatar } from "@/components/auth/user/user-avatar"
import { UserView } from "@/components/auth/user/user-view"
import { buttonVariants } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "cn"

export type UserButtonLinkVisibility =
  | "authenticated"
  | "unauthenticated"
  | "always"

export type UserButtonLink = {
  href: string
  icon?: JSX.Element
  label: JSX.Element
  variant?: "default" | "destructive"
  visibility?: UserButtonLinkVisibility
}

const isUserButtonLink = (
  link: UserButtonLink | JSX.Element
): link is UserButtonLink =>
  typeof link === "object" && link !== null && "href" in link && "label" in link

const resolveUserLabel = (
  username?: string | null,
  name?: string | null,
  email?: string | null
) => username || name || email || "Account"

const resolveUserSecondaryLabel = (
  username?: string | null,
  name?: string | null,
  email?: string | null
) => (username || name ? email : undefined)

const resolveUserInitials = (
  username?: string | null,
  name?: string | null,
  email?: string | null
) => resolveUserLabel(username, name, email).slice(0, 2).toUpperCase()

type UserMenuItemPlugin = {
  id: string
  userMenuItems?: Component<{ class?: string }>[]
}

export type UserButtonProps = {
  class?: string
  align?: "center" | "end" | "start"
  hideSettings?: boolean
  links?: (UserButtonLink | JSX.Element)[]
  sideOffset?: number
  size?: "default" | "icon"
  variant?:
    | "default"
    | "destructive"
    | "ghost"
    | "link"
    | "outline"
    | "secondary"
}

function UserButtonPendingView() {
  return (
    <div class="flex items-center gap-2 text-left">
      <Skeleton class="size-8 rounded-full" />
      <div class="grid flex-1 gap-1 text-left text-sm">
        <Skeleton class="h-4 w-24" />
        <Skeleton class="h-3 w-32" />
      </div>
    </div>
  )
}

function renderUserLink(
  link: UserButtonLink | JSX.Element,
  navigate: (options: { to: string }) => void
) {
  if (!isUserButtonLink(link)) return link

  return (
    <DropdownMenuItem
      class="z-dropdown-menu-item-auth hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-expanded:bg-accent data-expanded:text-accent-foreground"
      variant={link.variant}
      onSelect={() => {
        navigate({ to: link.href })
      }}
    >
      {link.icon}
      {link.label}
    </DropdownMenuItem>
  )
}

function MountedUserButton(rawProps: UserButtonProps = {}) {
  const props = mergeProps(
    {
      align: "center" as const,
      size: "default" as const,
      variant: "ghost" as const
    },
    rawProps
  )
  const auth = useAuth()
  const session = useSession(auth.authClient, () => ({
    enabled: !import.meta.env.SSR
  }))
  const [isUserButtonHydrated, setIsUserButtonHydrated] = createSignal(false)
  const settingsLabel = () => auth.localization.settings.settings
  const navigate = (options: { to: string }) => {
    auth.navigate(options)
  }
  const size = () => props.size
  const contentClass = () =>
    cn(
      "min-w-40 md:min-w-56 max-w-[48svw] rounded-lg bg-popover p-1 text-popover-foreground shadow-md",
      props.align === "end" && "origin-top-right"
    )
  const triggerClass = () =>
    cn(
      buttonVariants({
        size: size() === "icon" ? "icon" : "lg",
        variant: props.variant
      }),
      size() === "icon"
        ? "z-button-user-icon-trigger p-0"
        : "h-auto rounded-full px-3.5 py-3 font-normal justify-between gap-3 hover:bg-white/10 hover:text-foreground aria-expanded:bg-white/10 aria-expanded:text-foreground",
      props.class
    )

  const userLinks = createMemo(() =>
    props.links?.filter((link) => {
      if (!isUserButtonLink(link)) return true

      const visibility = link.visibility ?? "always"
      if (visibility === "authenticated" && !session.data) return false
      if (visibility === "unauthenticated" && session.data) return false

      return true
    })
  )
  const pluginUserMenuItems = createMemo(() =>
    (auth.plugins as UserMenuItemPlugin[]).flatMap((plugin) =>
      (plugin.userMenuItems ?? []).map((UserMenuItem, index) => ({
        UserMenuItem,
        id: `${plugin.id}-${index.toString()}`
      }))
    )
  )

  onMount(() => {
    setIsUserButtonHydrated(true)
  })

  const signInPath = auth.viewPaths.auth.signIn
  const signUpPath = auth.viewPaths.auth.signUp
  const signOutPath = auth.viewPaths.auth.signOut
  const settingsPath = auth.viewPaths.settings.account

  const userLabel = () =>
    resolveUserLabel(
      undefined,
      session.data?.user.name,
      session.data?.user.email
    )

  const userSecondaryLabel = () =>
    resolveUserSecondaryLabel(
      undefined,
      session.data?.user.name,
      session.data?.user.email
    )

  const userInitials = () =>
    resolveUserInitials(
      undefined,
      session.data?.user.name,
      session.data?.user.email
    )

  return (
    <Show
      when={isUserButtonHydrated()}
      fallback={
        <div aria-hidden="true" class={triggerClass()}>
          <Show
            when={size() === "icon"}
            fallback={
              <>
                <UserButtonPendingView />
                <ChevronsUpDown class="size-4 text-muted-foreground" />
              </>
            }
          >
            <Skeleton class="size-8 rounded-full" />
          </Show>
        </div>
      }
    >
      <DropdownMenu gutter={props.sideOffset ?? 4} modal={false}>
        <DropdownMenuTrigger class={triggerClass()}>
          <Show
            when={size() === "icon"}
            fallback={
              <>
                <div class="flex min-w-0 items-center gap-3 text-left">
                  <Show
                    when={!session.isPending}
                    fallback={<UserButtonPendingView />}
                  >
                    <UserView
                      image={session.data?.user.image}
                      initials={session.data ? userInitials() : undefined}
                      label={userLabel()}
                      secondaryLabel={userSecondaryLabel()}
                    />
                  </Show>
                </div>

                <ChevronsUpDown class="size-4 text-muted-foreground" />
              </>
            }
          >
            <Show
              when={!session.isPending}
              fallback={<Skeleton class="size-8 rounded-full" />}
            >
              <UserAvatar
                fallback={<User class="size-4" />}
                image={session.data?.user.image}
                initials={session.data ? userInitials() : undefined}
                label={userLabel()}
              />
            </Show>
          </Show>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          class={contentClass()}
          style={{
            "min-width": "min(14rem, 48svw)",
            "max-width": "48svw",
            width: "max-content"
          }}
        >
          <Show when={session.data}>
            <DropdownMenuGroup>
              <DropdownMenuLabel
                as="div"
                class="px-2 py-1.5 text-sm font-normal text-foreground"
              >
                <div class="flex items-center gap-3">
                  <UserAvatar
                    class="size-10 rounded-full bg-muted text-muted-foreground"
                    image={session.data?.user.image}
                    initials={userInitials()}
                    label={userLabel()}
                  />

                  <div class="grid min-w-0 flex-1 gap-0.5">
                    <span class="truncate font-medium text-foreground">
                      {userLabel()}
                    </span>
                    <Show when={session.data?.user.email}>
                      <span class="truncate text-xs text-muted-foreground">
                        {session.data?.user.email}
                      </span>
                    </Show>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>

            <Separator class="my-1" />
          </Show>

          <Show
            when={!session.isPending}
            fallback={
              <DropdownMenuItem class="z-dropdown-menu-item-auth">
                <UserButtonPendingView />
              </DropdownMenuItem>
            }
          >
            <Show
              when={session.data}
              fallback={
                <>
                  <For each={userLinks()}>
                    {(link) => renderUserLink(link, navigate)}
                  </For>

                  <DropdownMenuItem
                    class="z-dropdown-menu-item-auth hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-expanded:bg-accent data-expanded:text-accent-foreground"
                    onSelect={() => {
                      auth.navigate({
                        to: `${auth.basePaths.auth}/${signInPath}`
                      })
                    }}
                  >
                    <LogIn class="size-4 text-muted-foreground" />
                    {auth.localization.auth.signIn}
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    class="z-dropdown-menu-item-auth hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-expanded:bg-accent data-expanded:text-accent-foreground"
                    onSelect={() => {
                      auth.navigate({
                        to: `${auth.basePaths.auth}/${signUpPath}`
                      })
                    }}
                  >
                    <UserRoundPlus class="size-4 text-muted-foreground" />
                    {auth.localization.auth.signUp}
                  </DropdownMenuItem>
                </>
              }
            >
              <For each={userLinks()}>
                {(link) => renderUserLink(link, navigate)}
              </For>

              <Show when={!props.hideSettings}>
                <DropdownMenuItem
                  class="z-dropdown-menu-item-auth hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-expanded:bg-accent data-expanded:text-accent-foreground"
                  onSelect={() => {
                    auth.navigate({
                      to: `${auth.basePaths.settings}/${settingsPath}`
                    })
                  }}
                >
                  <Settings class="size-4 text-muted-foreground" />
                  {settingsLabel()}
                </DropdownMenuItem>
              </Show>

              <For each={pluginUserMenuItems()}>
                {(item) => (
                  <Dynamic
                    class="z-dropdown-menu-item-auth hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-expanded:bg-accent data-expanded:text-accent-foreground"
                    component={item.UserMenuItem}
                  />
                )}
              </For>

              <DropdownMenuSeparator class="my-1 bg-border" />

              <DropdownMenuItem
                class="z-dropdown-menu-item-auth hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-expanded:bg-accent data-expanded:text-accent-foreground"
                onSelect={() => {
                  auth.navigate({ to: `${auth.basePaths.auth}/${signOutPath}` })
                }}
              >
                <LogOut class="size-4 text-muted-foreground" />
                {auth.localization.auth.signOut}
              </DropdownMenuItem>
            </Show>
          </Show>
        </DropdownMenuContent>
      </DropdownMenu>
    </Show>
  )
}

function UserButtonHydrationFallback(rawProps: UserButtonProps = {}) {
  const props = mergeProps(
    {
      align: "center" as const,
      size: "default" as const,
      variant: "ghost" as const
    },
    rawProps
  )
  const size = () => props.size
  const triggerClass = () =>
    cn(
      buttonVariants({
        size: size() === "icon" ? "icon" : "lg",
        variant: props.variant
      }),
      size() === "icon"
        ? "z-button-user-icon-trigger py-2.5"
        : "h-auto rounded-full px-3.5 py-3 font-normal justify-between gap-3 hover:bg-white/10 hover:text-foreground aria-expanded:bg-white/10 aria-expanded:text-foreground",
      props.class
    )

  return (
    <div aria-hidden="true" class={triggerClass()}>
      <Show
        when={size() === "icon"}
        fallback={
          <>
            <UserButtonPendingView />
            <ChevronsUpDown class="size-4 text-muted-foreground" />
          </>
        }
      >
        <Skeleton class="size-8 rounded-full" />
      </Show>
    </div>
  )
}

export function UserButton(props: UserButtonProps = {}) {
  const [isMounted, setIsMounted] = createSignal(false)

  onMount(() => {
    setIsMounted(true)
  })

  const content = createMemo(() =>
    isMounted() ? (
      <MountedUserButton {...props} />
    ) : (
      <UserButtonHydrationFallback {...props} />
    )
  )

  return <>{content()}</>
}
