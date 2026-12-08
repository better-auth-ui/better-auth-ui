import {
  getAuthCallbackURL,
  recordVerificationEmailSent,
  remainingVerificationCooldown
} from "@better-auth-ui/core"
import { useAuth, useSendVerificationEmail } from "@better-auth-ui/react"
import {
  Button,
  Card,
  type CardProps,
  cn,
  Description,
  Link,
  Spinner,
  toast,
  useIsHydrated
} from "@heroui/react"
import { useEffect, useState, type JSX } from "react"

import { OpenEmailButton } from "./open-email-button"

import {
  RESEND_COOLDOWN_SECONDS,
  useResendCooldown
} from "../../lib/auth/use-resend-cooldown"

export type VerifyEmailProps = {
  className?: string
  variant?: CardProps["variant"]
}

/**
 * Render a card prompting the user to verify their email, with a resend button
 * that is rate-limited by a cooldown timer.
 *
 * The target email is read from `sessionStorage` (set when sign-up or sign-in
 * redirects here); the OpenEmail/Resend controls are only shown when an email
 * is stored. The resend button is disabled while a cooldown is active and shows
 * the remaining seconds.
 *
 * @param className - Additional CSS classes applied to the outer card container
 * @param variant - Variant to apply to the card
 * @returns The verify-email card React element
 */
export function VerifyEmail({
  className,
  variant
}: VerifyEmailProps): JSX.Element {
  const {
    authClient,
    basePaths,
    baseURL,
    localization,
    redirectTo,
    viewPaths
  } = useAuth()

  const isHydrated = useIsHydrated()
  const [email, setEmail] = useState(
    (isHydrated && sessionStorage.getItem("better-auth-ui.verify-email")) || ""
  )
  const { cooldown, isCoolingDown, startCooldown } = useResendCooldown()

  useEffect(() => {
    const pendingEmail =
      sessionStorage.getItem("better-auth-ui.verify-email") ?? ""
    setEmail(pendingEmail)
    startCooldown(
      remainingVerificationCooldown(
        pendingEmail,
        sessionStorage,
        RESEND_COOLDOWN_SECONDS
      )
    )
  }, [startCooldown])

  const { mutate: sendVerificationEmail, isPending } = useSendVerificationEmail(
    authClient,
    {
      onSuccess: (_data, { email: sentTo }) => {
        toast.success(localization.auth.verificationEmailSent)
        recordVerificationEmailSent(sentTo, sessionStorage)
        startCooldown()
      }
    }
  )

  return (
    <Card
      className={cn("w-full max-w-sm gap-4 md:p-6", className)}
      variant={variant}
    >
      <Card.Header>
        <Card.Title className="text-xl font-semibold mb-1">
          {localization.auth.verifyEmail}
        </Card.Title>
      </Card.Header>

      <Card.Content className="gap-4">
        <Description className="text-sm">
          {localization.auth.checkYourEmail}
        </Description>

        {email && (
          <div className="flex flex-col gap-3">
            <OpenEmailButton email={email} />

            <Button
              className="w-full"
              variant="tertiary"
              isDisabled={!email || isCoolingDown || isPending}
              isPending={isPending}
              onPress={() => {
                sendVerificationEmail({
                  email,
                  callbackURL: getAuthCallbackURL(baseURL, redirectTo)
                })
              }}
            >
              {isPending && <Spinner color="current" size="sm" />}

              {isCoolingDown
                ? localization.auth.resendIn.replace(
                    "{{seconds}}",
                    String(cooldown)
                  )
                : localization.auth.resend}
            </Button>
          </div>
        )}
      </Card.Content>

      <Card.Footer className="flex-col gap-3">
        <Description className="text-sm">
          {localization.auth.alreadyVerifiedYourEmail}{" "}
          <Link
            href={`${basePaths.auth}/${viewPaths.auth.signIn}`}
            className="text-accent no-underline hover:underline decoration-accent-hover"
          >
            {localization.auth.signIn}
          </Link>
        </Description>
      </Card.Footer>
    </Card>
  )
}
