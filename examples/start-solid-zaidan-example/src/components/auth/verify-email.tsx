import {
  getAuthCallbackURL,
  recordVerificationEmailSent,
  remainingVerificationCooldown
} from "@better-auth-ui/core"
import {
  AuthLink,
  useAuth,
  useSendVerificationEmail
} from "@better-auth-ui/solid"
import { createSignal, onMount } from "solid-js"
import { isServer } from "solid-js/web"
import { toast } from "solid-sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "cn"
import { OpenEmailButton } from "./open-email-button"

import {
  RESEND_COOLDOWN_SECONDS,
  useResendCooldown
} from "@/lib/auth/use-resend-cooldown"

export type VerifyEmailProps = {
  class?: string
}

/**
 * Verify-email view. The target email is read from `sessionStorage` (set when
 * sign-up or sign-in redirects here); if none is stored the user is redirected
 * back to sign-in. Offers a button to open the user's email provider plus a
 * resend button rate-limited by a cooldown timer.
 */
export function VerifyEmail(props: VerifyEmailProps) {
  const auth = useAuth()

  const [email, setEmail] = createSignal(
    (!isServer && sessionStorage.getItem("better-auth-ui.verify-email")) || ""
  )
  const { cooldown, isCoolingDown, startCooldown } = useResendCooldown()

  const sendVerificationEmail = useSendVerificationEmail(
    auth.authClient,
    () => ({
      onSuccess: (_data, { email: sentTo }) => {
        toast.success(auth.localization.auth.verificationEmailSent)
        recordVerificationEmailSent(sentTo, sessionStorage)
        startCooldown()
      }
    })
  )

  onMount(() => {
    const storedEmail = sessionStorage.getItem("better-auth-ui.verify-email")

    if (!storedEmail) {
      auth.navigate({
        to: `${auth.basePaths.auth}/${auth.viewPaths.auth.signIn}`
      })
      return
    }

    setEmail(storedEmail)

    startCooldown(
      remainingVerificationCooldown(
        storedEmail,
        sessionStorage,
        RESEND_COOLDOWN_SECONDS
      )
    )
  })

  const resend = () => {
    sendVerificationEmail.mutate({
      callbackURL: getAuthCallbackURL(auth.baseURL, auth.redirectTo),
      email: email()
    })
  }

  return (
    <Card class={cn("w-full max-w-sm", props.class)}>
      <CardHeader>
        <CardTitle class="text-xl font-semibold">
          {auth.localization.auth.verifyEmail}
        </CardTitle>
      </CardHeader>

      <CardContent>
        <div class="flex flex-col gap-4">
          <p class="text-sm text-muted-foreground">
            {auth.localization.auth.checkYourEmail}
          </p>

          <div class="flex flex-col gap-3">
            <OpenEmailButton email={email()} />

            <Button
              disabled={
                !email() || isCoolingDown() || sendVerificationEmail.isPending
              }
              onClick={resend}
              type="button"
              variant="outline"
            >
              {isCoolingDown()
                ? auth.localization.auth.resendIn.replace(
                    "{{seconds}}",
                    String(cooldown())
                  )
                : auth.localization.auth.resend}
            </Button>
          </div>
        </div>

        <div class="mt-4 flex w-full flex-col items-center gap-3">
          <p class="text-center text-sm text-muted-foreground">
            {auth.localization.auth.alreadyVerifiedYourEmail}{" "}
            <AuthLink
              class="underline underline-offset-4"
              href={`${auth.basePaths.auth}/${auth.viewPaths.auth.signIn}`}
            >
              {auth.localization.auth.signIn}
            </AuthLink>
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
