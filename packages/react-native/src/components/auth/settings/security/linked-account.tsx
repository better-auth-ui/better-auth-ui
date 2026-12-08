import {
  getAuthCallbackURL,
  type AuthSocialProvider,
  getProviderId,
  getProviderName
} from "@better-auth-ui/core"
import {
  useAccountInfo,
  useAuth,
  useLinkSocial,
  useUnlinkAccount
} from "@better-auth-ui/react"
import type { Account } from "better-auth"
import { cn } from "../../../../lib/cn"
import { providerIcons } from "../../../../lib/provider-icons"
import { useThemeColors } from "../../../../lib/theme-colors"
import { Button } from "../../../../primitives/button"
import { Skeleton } from "../../../../primitives/skeleton"
import { Box, Txt } from "../../../../primitives/styled"
import { toast } from "../../../../primitives/toast"
import {
  LinkIcon as Link,
  LinkSlash,
  PlugConnection
} from "../../../../primitives/ui-icons"
import type { JSX } from "react/jsx-runtime"

export type LinkedAccountProps = {
  account?: Account | undefined
  canUnlink?: boolean | undefined
  provider: AuthSocialProvider | (string & Record<never, never>)
}

/**
 * Render a single linked social account row with provider info and link/unlink control.
 *
 * Fetches additional account information from the provider using the accountInfo API
 * and displays the provider name, account details, and a link/unlink button. Mirrors the
 * heroui `LinkedAccount`, adapted for React Native: the `callbackURL` for linking a new
 * provider is built from `baseURL`/`redirectTo` (no `window.location`) matching the
 * convention already used by `ProviderButton`.
 *
 * @param account - The account object containing id, accountId, and providerId
 * @param provider - The provider id
 * @returns A JSX element containing the linked account row
 */
function readAccountString(data: unknown, key: "login" | "username") {
  if (typeof data !== "object" || data === null || !(key in data))
    return undefined
  const value: unknown = Reflect.get(data, key)
  return typeof value === "string" ? value : undefined
}

export function LinkedAccount({
  account,
  canUnlink = true,
  provider
}: LinkedAccountProps): JSX.Element {
  const { authClient, baseURL, localization, redirectTo } = useAuth()
  const colors = useThemeColors()

  const { data: accountInfo, isPending: isLoadingInfo } = useAccountInfo(
    authClient,
    { query: { accountId: account?.id ?? "" } }
  )

  const { mutate: linkSocial, isPending: isLinking } = useLinkSocial(authClient)

  const { mutate: unlinkAccount, isPending: isUnlinking } = useUnlinkAccount(
    authClient,
    {
      onSuccess: () => {
        toast.success(localization.settings.accountUnlinked)
      }
    }
  )

  const providerId = getProviderId(provider)
  const ProviderIcon = providerIcons[providerId]
  const providerName = getProviderName(provider)

  const accountData = accountInfo?.data
  const accountLogin = readAccountString(accountData, "login")
  const accountUsername = readAccountString(accountData, "username")

  const displayName =
    accountLogin ||
    accountUsername ||
    accountInfo?.user.email ||
    accountInfo?.user.name ||
    account?.accountId

  return (
    <Box className="flex-row items-center gap-3">
      <Box
        className={cn(
          "size-10 shrink-0 items-center justify-center rounded-xl bg-surface-secondary"
        )}
      >
        {ProviderIcon ? (
          <ProviderIcon width={18} height={18} color={colors.foreground} />
        ) : (
          <PlugConnection width={18} height={18} color={colors.foreground} />
        )}
      </Box>

      <Box className="flex-col min-w-0 shrink grow">
        <Txt className="text-sm font-medium leading-tight text-foreground">
          {providerName}
        </Txt>

        {account && isLoadingInfo ? (
          <Skeleton className="h-3 w-24 my-0.5 rounded-lg" />
        ) : (
          <Txt className="text-xs text-muted" numberOfLines={1}>
            {account
              ? displayName
              : localization.settings.linkProvider.replace(
                  "{{provider}}",
                  providerName
                )}
          </Txt>
        )}
      </Box>

      {account ? (
        <Button
          className="ml-auto shrink-0"
          variant="outline"
          size="sm"
          onPress={() => {
            unlinkAccount({ accountId: account.id })
          }}
          isPending={isUnlinking}
          isDisabled={!canUnlink}
          aria-label={localization.settings.unlinkProvider.replace(
            "{{provider}}",
            providerName
          )}
        >
          <LinkSlash width={16} height={16} color={colors.foreground} />
          {localization.settings.unlinkProvider
            .replace("{{provider}}", "")
            .trim()}
        </Button>
      ) : (
        <Button
          className="ml-auto shrink-0"
          variant="outline"
          size="sm"
          onPress={() => {
            linkSocial({
              provider: providerId,
              callbackURL: getAuthCallbackURL(baseURL, redirectTo)
            })
          }}
          isPending={isLinking}
          aria-label={localization.settings.linkProvider.replace(
            "{{provider}}",
            providerName
          )}
        >
          <Link width={16} height={16} color={colors.foreground} />
          {localization.settings.link}
        </Button>
      )}
    </Box>
  )
}
