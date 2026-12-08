import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import { useListUserInvitations } from "@better-auth-ui/react/plugins/organization"
import { Card, type CardProps } from "@heroui/react"

import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { UserInvitationRow } from "./user-invitation-row"
import { UserInvitationRowSkeleton } from "./user-invitation-row-skeleton"
import { UserInvitationsEmpty } from "./user-invitations-empty"
import type { JSX } from "react/jsx-runtime"

export type UserInvitationsProps = {
  variant?: CardProps["variant"] | undefined
}

/**
 * Organization invitations for the signed-in user (from
 * {@link useListUserInvitations}). Always renders the section card; uses
 * {@link UserInvitationsEmpty} when there are no pending invitations.
 */
export function UserInvitations({
  variant
}: UserInvitationsProps): JSX.Element {
  const { authClient } = useAuth<OrganizationAuthClient>()
  const { localization: organizationLocalization } =
    useAuthPlugin(organizationPlugin)
  const session = useSession(authClient)
  const emailVerified = session.data?.user.emailVerified === true

  const { data: invitations, isPending } = useListUserInvitations(authClient, {
    enabled: emailVerified
  })

  return (
    <div className="flex flex-col gap-3">
      <h2 className="truncate text-sm font-semibold">
        {organizationLocalization.invitations}
      </h2>

      <Card variant={variant}>
        <Card.Content>
          {session.isPending || (emailVerified && isPending) ? (
            <UserInvitationRowSkeleton />
          ) : !invitations?.length ? (
            <UserInvitationsEmpty verificationRequired={!emailVerified} />
          ) : (
            invitations.map((invitation, index) => (
              <div key={invitation.id}>
                {index > 0 && (
                  <div className="border-b border-dashed -mx-4 my-4" />
                )}

                <UserInvitationRow invitation={invitation} />
              </div>
            ))
          )}
        </Card.Content>
      </Card>
    </div>
  )
}
