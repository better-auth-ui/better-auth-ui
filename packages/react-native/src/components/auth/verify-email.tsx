import {
  getAuthCallbackURL,
  recordVerificationEmailSent,
  remainingVerificationCooldown
} from "@better-auth-ui/core"
import { useAuthNavigation } from "../../navigation/navigation-context"
import {
  AuthPrompts,
  useAuth,
  useSendVerificationEmail
} from "@better-auth-ui/react"
import { useEffect, useState, type JSX } from "react"
import { cn } from "../../lib/cn"
import {
  getPendingEmail,
  verificationEmailStorage
} from "../../lib/pending-email"
import { Button } from "../../primitives/button"
import { Card, type CardVariant } from "../../primitives/card"
import { Description } from "../../primitives/description"
import { Link } from "../../primitives/link"
import { Box } from "../../primitives/styled"
import { toast } from "../../primitives/toast"
import { OpenEmailButton } from "./open-email-button"

import {
  RESEND_COOLDOWN_SECONDS,
  useResendCooldown
} from "../../lib/auth/use-resend-cooldown"

export type VerifyEmailProps = {
  className?: string
  variant?: CardVariant
}

/**
 * Render a card prompting the user to verify their email, with a resend button
 * that is rate-limited by a cooldown timer.
 *
 * The target email is read from the in-memory pending-email store (set when
 * sign-up or sign-in redirects here); the OpenEmail/Resend controls are only
 * shown when an email is stored. The resend button is disabled while a
 * cooldown is active and shows the remaining seconds.
 *
 * @param className - Additional CSS classes applied to the outer card container
 * @param variant - Variant to apply to the card
 * @returns The verify-email card React element
 */
export function VerifyEmail({
  className,
  variant
}: VerifyEmailProps): JSX.Element {
  const { authClient, baseURL, localization, redirectTo } = useAuth()

  const navigation = useAuthNavigation()
  const [email, setEmail] = useState(
    () => getPendingEmail() ?? navigation.getParam("email") ?? ""
  )
  const { cooldown, isCoolingDown, startCooldown } = useResendCooldown()

  useEffect(() => {
    const pendingEmail = getPendingEmail() ?? navigation.getParam("email") ?? ""
    setEmail(pendingEmail)
    startCooldown(
      remainingVerificationCooldown(
        pendingEmail,
        verificationEmailStorage,
        RESEND_COOLDOWN_SECONDS
      )
    )
  }, [navigation, startCooldown])

  const { mutate: sendVerificationEmail, isPending } = useSendVerificationEmail(
    authClient,
    {
      onSuccess: (_data, { email: sentTo }) => {
        toast.success(localization.auth.verificationEmailSent)
        recordVerificationEmailSent(sentTo, verificationEmailStorage)
        startCooldown()
      }
    }
  )

  return (
    <Card className={cn("w-full max-w-sm gap-4", className)} variant={variant}>
      <AuthPrompts view="verifyEmail" />
      <Card.Header>
        <Card.Title className="mb-1">
          {localization.auth.verifyEmail}
        </Card.Title>
      </Card.Header>

      <Card.Content className="gap-4">
        <Description className="text-sm">
          {localization.auth.checkYourEmail}
        </Description>

        {!!email && (
          <Box className="flex-col gap-3">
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
              {isCoolingDown
                ? localization.auth.resendIn.replace(
                    "{{seconds}}",
                    String(cooldown)
                  )
                : localization.auth.resend}
            </Button>
          </Box>
        )}
      </Card.Content>

      <Card.Footer className="flex-col gap-3">
        <Description className="text-sm">
          {localization.auth.alreadyVerifiedYourEmail}{" "}
          <Link view="signIn" className="text-sm">
            {localization.auth.signIn}
          </Link>
        </Description>
      </Card.Footer>
    </Card>
  )
}
