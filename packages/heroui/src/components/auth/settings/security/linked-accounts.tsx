import { getProviderId } from "@better-auth-ui/core"
import { useAuth, useListAccounts } from "@better-auth-ui/react"
import { Card, type CardProps, cn, Skeleton } from "@heroui/react"
import { LinkedAccount } from "./linked-account"
import type { JSX } from "react/jsx-runtime"
import { definedProps } from "../../../../lib/defined-props"

export type LinkedAccountsProps = {
  className?: string | undefined
  variant?: CardProps["variant"] | undefined
}

/**
 * Render a card showing linked social accounts and available social providers to link.
 *
 * Linked accounts (excluding the "credential" provider) are shown with an unlink control;
 * available providers are shown with a link control. Button states and labels reflect
 * ongoing link/unlink activity and use localization for provider-specific text.
 *
 * @returns A JSX element containing the linked accounts card
 */
export function LinkedAccounts({
  className,
  variant,
  ...props
}: LinkedAccountsProps & Omit<CardProps, "children">): JSX.Element {
  const {
    authClient,
    allowUnlinkingAllAccounts,
    localization,
    multipleAccountsPerProvider,
    socialProviders
  } = useAuth()

  const { data: accounts, isPending } = useListAccounts(authClient)

  const linkedAccounts = accounts?.filter(
    (account) => account.providerId !== "credential"
  )
  const canUnlink =
    allowUnlinkingAllAccounts === true || (accounts?.length ?? 0) > 1

  const linkedProviderIds = new Set(linkedAccounts?.map((a) => a.providerId))

  const availableProviders =
    multipleAccountsPerProvider === false
      ? socialProviders?.filter(
          (provider) => !linkedProviderIds.has(getProviderId(provider))
        )
      : socialProviders

  const allRows = [
    ...(linkedAccounts?.map((account) => ({
      key: account.id,
      account,
      provider:
        socialProviders?.find(
          (provider) => getProviderId(provider) === account.providerId
        ) ?? account.providerId
    })) ?? []),
    ...(availableProviders?.map((provider) => ({
      key: getProviderId(provider),
      account: undefined,
      provider
    })) ?? [])
  ]

  return (
    <div>
      <h2 className={cn("text-sm font-semibold mb-3")}>
        {localization.settings.linkedAccounts}
      </h2>

      <Card
        {...definedProps({ className: cn(className) })}
        variant={variant}
        {...props}
      >
        <Card.Content className="gap-0">
          {isPending
            ? socialProviders?.map((provider, index) => (
                <div key={getProviderId(provider)}>
                  {index > 0 && (
                    <div className="border-b border-dashed -mx-4 my-4" />
                  )}
                  <AccountRowSkeleton />
                </div>
              ))
            : allRows.map((row, index) => (
                <div key={row.key}>
                  {index > 0 && (
                    <div className="border-b border-dashed -mx-4 my-4" />
                  )}

                  <LinkedAccount
                    account={row.account}
                    canUnlink={canUnlink}
                    provider={row.provider}
                  />
                </div>
              ))}
        </Card.Content>
      </Card>
    </div>
  )
}

function AccountRowSkeleton() {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 rounded-xl" />

        <div className="flex flex-col gap-1">
          <Skeleton className="h-4 w-20 rounded-lg" />
          <Skeleton className="h-3 w-32 rounded-lg" />
        </div>
      </div>
    </div>
  )
}
