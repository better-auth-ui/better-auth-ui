"use client"

import {
  groupOAuthConsents,
  type OAuthProviderAuthClient,
  oauthProviderPlugin
} from "@better-auth-ui/core/plugins/oauth-provider"
import { useAuth, useAuthPlugin } from "@better-auth-ui/react"
import { useListOAuthConsents } from "@better-auth-ui/react/plugins/oauth-provider"
import { Card, type CardProps, cn } from "@heroui/react"

import { AuthorizedApplication } from "./authorized-application"
import { AuthorizedApplicationSkeleton } from "./authorized-application-skeleton"
import { AuthorizedApplicationsEmpty } from "./authorized-applications-empty"
import type { JSX } from "react/jsx-runtime"

export type AuthorizedApplicationsProps = {
  className?: string | undefined
  variant?: CardProps["variant"] | undefined
}

/**
 * Security card listing the OAuth applications this account has authorized.
 *
 * It manages consent records, not sign-in sessions and not live access
 * tokens. Better Auth can store more than one consent per client, so records
 * are grouped by client ID and rendered as a single application.
 */
export function AuthorizedApplications({
  className,
  variant
}: AuthorizedApplicationsProps): JSX.Element {
  const { authClient } = useAuth<OAuthProviderAuthClient>()
  const { localization } = useAuthPlugin(oauthProviderPlugin)

  const { data: consents, isPending } = useListOAuthConsents(authClient)

  const applications = groupOAuthConsents(consents)

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <h2 className="truncate text-sm font-semibold">
        {localization.connectedApplications}
      </h2>

      <Card variant={variant}>
        <Card.Content>
          {isPending ? (
            <AuthorizedApplicationSkeleton />
          ) : applications.length === 0 ? (
            <AuthorizedApplicationsEmpty />
          ) : (
            applications.map((application, index) => (
              <div key={application.clientId}>
                {index > 0 && (
                  <div className="-mx-4 my-4 border-b border-dashed" />
                )}

                <AuthorizedApplication application={application} />
              </div>
            ))
          )}
        </Card.Content>
      </Card>
    </div>
  )
}
