import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import { ShieldCheck } from "@gravity-ui/icons"
import { Button, Card, type CardProps, cn, Skeleton } from "@heroui/react"
import { useState, type JSX } from "react"

import { twoFactorPlugin } from "@better-auth-ui/core/plugins/two-factor"
import { DisableTwoFactorDialog } from "./disable-two-factor-dialog"
import { EnableTwoFactorDialog } from "./enable-two-factor-dialog"
import { RegenerateBackupCodesDialog } from "./regenerate-backup-codes-dialog"

export type TwoFactorSettingsProps = {
  className?: string | undefined
  variant?: CardProps["variant"] | undefined
}

/**
 * Security-settings card for enrolling in and managing two-factor auth.
 *
 * Reads `user.twoFactorEnabled` from the session — the field the Better Auth
 * two-factor plugin adds — so the card reflects enrollment without an extra
 * request.
 *
 * @param className - Additional CSS classes applied to the card.
 * @param variant - Card variant.
 */
export function TwoFactorSettings({
  className,
  variant,
  ...props
}: TwoFactorSettingsProps & Omit<CardProps, "children">): JSX.Element {
  const { authClient } = useAuth()
  const {
    backupCodes: backupCodesEnabled,
    localization: twoFactorLocalization
  } = useAuthPlugin(twoFactorPlugin)

  const { data: session, isPending } = useSession(authClient)
  const user = session?.user
  const isEnabled = Boolean(
    user && "twoFactorEnabled" in user && user.twoFactorEnabled
  )

  const [enableOpen, setEnableOpen] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const [regenerateOpen, setRegenerateOpen] = useState(false)

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-sm font-semibold truncate">
          {twoFactorLocalization.twoFactor}
        </h2>

        <Button
          className="shrink-0"
          size="sm"
          variant={isEnabled ? "danger" : "primary"}
          isDisabled={isPending}
          onPress={() => {
            if (isEnabled) {
              setDisableOpen(true)
            } else {
              setEnableOpen(true)
            }
          }}
        >
          {isEnabled
            ? twoFactorLocalization.disableTwoFactor
            : twoFactorLocalization.enableTwoFactor}
        </Button>
      </div>

      <Card variant={variant} {...props}>
        <Card.Content className="gap-4">
          {!isPending && !isEnabled ? (
            <div className="flex flex-col items-center justify-center gap-4">
              <div className="flex size-10 items-center justify-center rounded-xl bg-surface-secondary">
                <ShieldCheck className="size-4.5" />
              </div>

              <div className="flex flex-col items-center justify-center gap-1 text-center">
                <p className="text-sm font-semibold">
                  {twoFactorLocalization.twoFactorDisabled}
                </p>

                <p className="text-muted text-xs">
                  {twoFactorLocalization.twoFactorDescription}
                </p>
              </div>

              <Button
                size="sm"
                onPress={() => {
                  setEnableOpen(true)
                }}
              >
                {twoFactorLocalization.enableTwoFactor}
              </Button>
            </div>
          ) : (
            <>
              {isPending ? (
                <Skeleton className="h-5 w-48 rounded-lg" />
              ) : (
                <p className="text-sm font-medium">
                  {twoFactorLocalization.twoFactorEnabled}
                </p>
              )}

              <p className="text-muted text-sm">
                {twoFactorLocalization.twoFactorDescription}
              </p>

              {isEnabled && backupCodesEnabled && (
                <Button
                  className="self-start"
                  size="sm"
                  variant="tertiary"
                  onPress={() => {
                    setRegenerateOpen(true)
                  }}
                >
                  {twoFactorLocalization.regenerateBackupCodes}
                </Button>
              )}
            </>
          )}
        </Card.Content>
      </Card>

      <EnableTwoFactorDialog isOpen={enableOpen} onOpenChange={setEnableOpen} />
      <DisableTwoFactorDialog
        isOpen={disableOpen}
        onOpenChange={setDisableOpen}
      />
      <RegenerateBackupCodesDialog
        isOpen={regenerateOpen}
        onOpenChange={setRegenerateOpen}
      />
    </div>
  )
}
