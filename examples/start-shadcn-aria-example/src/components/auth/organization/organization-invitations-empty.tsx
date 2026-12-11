"use client"
import { useAuthPlugin } from "@better-auth-ui/react"
import { Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle
} from "@/components/ui/empty"
import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"

export type OrganizationInvitationsEmptyProps = {
  isInvitePending?: boolean | undefined
  onInvitePress?: (() => void) | undefined
}
/**
 * Empty state for `OrganizationInvitations`.
 */
export function OrganizationInvitationsEmpty({
  isInvitePending,
  onInvitePress
}: OrganizationInvitationsEmptyProps) {
  const { localization: organizationLocalization } =
    useAuthPlugin(organizationPlugin)
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Send />
        </EmptyMedia>
        <EmptyTitle>{organizationLocalization.noInvitations}</EmptyTitle>
        <EmptyDescription>
          {organizationLocalization.organizationInvitationsEmptyDescription}
        </EmptyDescription>
      </EmptyHeader>
      {(isInvitePending || onInvitePress) && (
        <EmptyContent>
          <Button
            {...(isInvitePending !== undefined && {
              isDisabled: isInvitePending
            })}
            size="sm"
            {...(onInvitePress !== undefined && { onPress: onInvitePress })}
          >
            {organizationLocalization.inviteMember}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}
