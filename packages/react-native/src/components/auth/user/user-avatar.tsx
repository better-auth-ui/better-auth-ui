import type { UsernameAuthClient } from "@better-auth-ui/core/plugins/username"
import { useAuth, useSession } from "@better-auth-ui/react"
import type { User } from "better-auth"
import type { JSX, ReactNode } from "react"
import { cn } from "../../../lib/cn"
import { Avatar, type AvatarSize } from "../../../primitives/avatar"
import { Skeleton } from "../../../primitives/skeleton"
import { Person } from "../../../primitives/ui-icons"

export type UserAvatarProps = {
  className?: string | undefined
  fallback?: ReactNode | undefined
  isPending?: boolean | undefined
  /** @remarks `User` */
  user?:
    | (Partial<User> & {
        username?: string | null | undefined
        displayUsername?: string | null | undefined
      })
    | undefined
  size?: AvatarSize | undefined
}

/**
 * Render a user avatar that shows the user's image, initials, or a custom fallback; displays a circular skeleton while the session (or explicit pending flag) is pending.
 *
 * @param className - Additional classes applied to the outer avatar container
 * @param fallback - Custom fallback content to render when no image or initials are available
 * @param isPending - When true, force rendering of the loading skeleton (unless an explicit `user` prop is provided)
 * @param user - Optional user object to display; when omitted the current session user is used if available
 * @param size - Visual size of the avatar; one of `"sm"`, `"md"`, or `"lg"` (default: `"sm"`)
 * @returns A React element that displays the user's avatar image, initials, or the provided fallback; renders a circular skeleton while loading
 */
export function UserAvatar({
  className,
  fallback,
  isPending,
  user,
  size = "sm"
}: UserAvatarProps): JSX.Element {
  const { authClient } = useAuth<UsernameAuthClient>()
  const { data: session, isPending: sessionPending } = useSession(authClient, {
    enabled: !user && !isPending
  })

  if ((isPending || sessionPending) && !user) {
    return (
      <Skeleton
        className={cn(
          "rounded-full",
          size === "sm" ? "size-8" : size === "md" ? "size-10" : "size-12",
          className
        )}
      />
    )
  }

  const resolvedUser = user ?? session?.user

  const initials = (
    resolvedUser?.username ||
    resolvedUser?.name ||
    resolvedUser?.email
  )
    ?.slice(0, 2)
    .toUpperCase()

  return (
    <Avatar size={size} className={cn("rounded-full", className)}>
      <Avatar.Image
        alt={
          resolvedUser?.displayUsername ||
          resolvedUser?.name ||
          resolvedUser?.email
        }
        src={resolvedUser?.image ?? undefined}
      />

      <Avatar.Fallback delayMs={resolvedUser?.image ? 600 : undefined}>
        {fallback || initials || (
          <Person width={18} height={18} color="#525252" />
        )}
      </Avatar.Fallback>
    </Avatar>
  )
}
