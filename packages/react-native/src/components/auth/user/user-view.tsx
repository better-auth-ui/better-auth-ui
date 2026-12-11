import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username"
import { useAuth, useSession } from "@better-auth-ui/react"
import type { User } from "better-auth"
import { cn } from "../../../lib/cn"
import type { AvatarSize } from "../../../primitives/avatar"
import { Skeleton } from "../../../primitives/skeleton"
import { Box, Txt } from "../../../primitives/styled"
import { UserAvatar } from "./user-avatar"
import type { JSX } from "react/jsx-runtime"

export type UserViewProps = {
  className?: string | undefined
  isPending?: boolean | undefined
  size?: AvatarSize | undefined
  /**
   * When true, the subtitle line (email when name/username is shown) is hidden.
   * @default false
   */
  hideSubtitle?: boolean | undefined
  /** @remarks `User` */
  user?:
    | (Partial<User> & {
        username?: string | null | undefined
        displayUsername?: string | null | undefined
      })
    | undefined
}

/**
 * Render a compact user item with an avatar, a primary label (display username, name, or email), and an optional subtitle (email).
 *
 * @param isPending - If true and no `user` prop is provided, renders a loading skeleton instead of user details
 * @param size - Avatar size variant; defaults to `"md"`
 * @param hideSubtitle - When true, omits the muted subtitle row under the primary label
 * @param user - Optional user to display; when omitted the current session user is used if available
 * @returns A React element containing the user's avatar and text labels
 */
export function UserView({
  className,
  isPending,
  size = "md",
  hideSubtitle = false,
  user
}: UserViewProps): JSX.Element {
  const { authClient } = useAuth<UsernameAuthClient>()
  const { data: session, isPending: sessionPending } = useSession(authClient, {
    enabled: !user && !isPending
  })

  const resolvedUser = user ?? session?.user

  if ((isPending || sessionPending) && !user) {
    return (
      <Box className={cn("flex-row items-center gap-2", className)}>
        <UserAvatar
          isPending
          size={size === "lg" ? "md" : "sm"}
          className={size === "sm" ? "size-5" : undefined}
        />

        <Box className="gap-1">
          <Skeleton className="h-3.5 w-24 rounded-lg" />

          {!hideSubtitle ? <Skeleton className="h-3 w-32 rounded-lg" /> : null}
        </Box>
      </Box>
    )
  }

  return (
    <Box className={cn("flex-row items-center gap-2", className)}>
      <UserAvatar
        user={resolvedUser}
        size={size === "lg" ? "md" : "sm"}
        className={size === "sm" ? "size-5" : undefined}
      />

      <Box>
        <Txt className="text-sm font-medium leading-tight">
          {resolvedUser?.displayUsername ||
            resolvedUser?.name ||
            resolvedUser?.email}
        </Txt>

        {!hideSubtitle &&
        (resolvedUser?.displayUsername || resolvedUser?.name) ? (
          <Txt className="text-xs leading-tight text-muted">
            {resolvedUser.email}
          </Txt>
        ) : null}
      </Box>
    </Box>
  )
}
