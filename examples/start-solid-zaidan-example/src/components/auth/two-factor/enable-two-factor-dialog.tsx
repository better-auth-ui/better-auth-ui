import { createQrCodeSvgData } from "@better-auth-ui/core"
import {
  enableTwoFactorOptions,
  type TwoFactorAuthClient,
  type TwoFactorMethod,
  verifyTotpOptions,
  twoFactorPlugin
} from "@better-auth-ui/core/plugins/two-factor"
import {
  createCopyToClipboard,
  useAuth,
  useAuthPlugin
} from "@better-auth-ui/solid"
import { createMutation } from "@tanstack/solid-query"
import { Check, Copy, Mail, ShieldCheck, Smartphone } from "lucide-solid"
import { createSignal, Show } from "solid-js"
import { toast } from "solid-sonner"
import { OtpField } from "@/components/auth/otp-field"
import { BackupCodes } from "@/components/auth/two-factor/backup-codes"
import { Button } from "@/components/ui/button"
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from "@/components/ui/input-group"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useTwoFactorPasswordRequirement } from "@/lib/auth/use-two-factor-password"
import { createAuthForm, submitAuthForm } from "../auth-form"

type EnrollmentStep = "password" | "verify" | "backupCodes"

/**
 * Two-factor enrollment with authenticator-app and delivered-code methods.
 *
 * TOTP continues through QR verification and backup-code capture. OTP becomes
 * active as soon as Better Auth accepts the enrollment request.
 */
export function EnableTwoFactorDialog(props: {
  onOpenChange: (open: boolean) => void
}) {
  const auth = useAuth<TwoFactorAuthClient>()
  const {
    codeLength,
    enrollmentMethods,
    localization: twoFactorLocalization
  } = useAuthPlugin(twoFactorPlugin)
  const { isPending: isResolvingPasswordRequirement, requiresPassword } =
    useTwoFactorPasswordRequirement()

  const [step, setStep] = createSignal<EnrollmentStep>("password")
  const [method, setMethod] = createSignal<TwoFactorMethod>(
    enrollmentMethods[0] ?? "totp"
  )
  const [totpUri, setTotpUri] = createSignal("")
  const [backupCodes, setBackupCodes] = createSignal<string[]>([])
  const { copied: setupKeyCopied, copy: copySetupKey } = createCopyToClipboard({
    onError: () => {
      toast.error(twoFactorLocalization.setupKeyCopyFailed)
    }
  })

  const qrCode = () => (totpUri() ? createQrCodeSvgData(totpUri()) : null)

  // Manual entry fallback for authenticator apps that can't scan. The URI is
  // an `otpauth://` URL, so the secret is just a query parameter.
  const setupKey = () => {
    if (!totpUri()) return null

    try {
      return new URL(totpUri()).searchParams.get("secret")
    } catch {
      return null
    }
  }

  const twoFactorClient = () => auth.authClient

  const enableTwoFactor = createMutation(() => ({
    ...enableTwoFactorOptions(twoFactorClient()),
    onSuccess: (data) => {
      if (data.method === "otp") {
        toast.success(twoFactorLocalization.twoFactorEnabled)
        props.onOpenChange(false)
        return
      }

      setTotpUri(data.totpURI)
      setBackupCodes(data.backupCodes)
      setStep("verify")
    }
  }))

  const verifyTotp = createMutation(() => ({
    ...verifyTotpOptions(twoFactorClient()),
    onError: () => {
      form.setFieldValue("code", "")
    },
    onSuccess: () => {
      toast.success(twoFactorLocalization.twoFactorEnabled)
      if (backupCodes().length > 0) setStep("backupCodes")
      else props.onOpenChange(false)
    }
  }))

  const isPending = () =>
    enableTwoFactor.isPending ||
    verifyTotp.isPending ||
    isResolvingPasswordRequirement()

  const verifyCode = async (completedCode: string) => {
    if (
      isPending() ||
      step() !== "verify" ||
      completedCode.length !== codeLength
    ) {
      return
    }

    form.setFieldValue("code", completedCode)
    await submitAuthForm(form, auth.localization.auth.callbackFailedTitle)
  }

  const form = createAuthForm(() => ({
    defaultValues: { code: "", password: "" },
    onSubmit: async ({ value }) => {
      if (step() === "backupCodes") {
        props.onOpenChange(false)
        return
      }
      if (step() === "verify") {
        await verifyTotp.mutateAsync({ code: value.code })
        return
      }
      await enableTwoFactor.mutateAsync(
        requiresPassword()
          ? { method: method(), password: value.password }
          : { method: method() }
      )
    }
  }))
  const code = form.useSelector((state) => state.values.code)

  const submitLabel = () => {
    if (step() === "backupCodes") return twoFactorLocalization.done
    if (step() === "verify") return twoFactorLocalization.verify

    return twoFactorLocalization.enableTwoFactor
  }

  const description = () => {
    if (step() === "verify") return twoFactorLocalization.scanQrCode
    if (step() === "password" && requiresPassword())
      return twoFactorLocalization.passwordConfirmation

    return twoFactorLocalization.twoFactorDescription
  }

  return (
    <DialogContent>
      <form.AppForm>
        <form.AuthFormRoot
          class="flex flex-col gap-6"
          serverErrorMessage={auth.localization.auth.callbackFailedTitle}
        >
          <DialogHeader>
            <div class="flex size-10 items-center justify-center rounded-md bg-muted">
              <ShieldCheck class="size-4.5" />
            </div>

            <DialogTitle>{twoFactorLocalization.twoFactor}</DialogTitle>
            <DialogDescription>{description()}</DialogDescription>
          </DialogHeader>

          <Show when={step() === "password"}>
            <div class="flex flex-col gap-4">
              <Show when={enrollmentMethods.length > 1}>
                <Tabs
                  value={method()}
                  onChange={(value) => {
                    const nextMethod = enrollmentMethods.find(
                      (enrollmentMethod) => enrollmentMethod === value
                    )
                    if (nextMethod) {
                      setMethod(nextMethod)
                    }
                  }}
                >
                  <TabsList
                    aria-label={twoFactorLocalization.chooseEnrollmentMethod}
                    class="w-full"
                  >
                    <Show when={enrollmentMethods.includes("totp")}>
                      <TabsTrigger value="totp">
                        <Smartphone
                          aria-hidden="true"
                          class="text-muted-foreground"
                        />
                        {twoFactorLocalization.authenticatorApp}
                      </TabsTrigger>
                    </Show>
                    <Show when={enrollmentMethods.includes("otp")}>
                      <TabsTrigger value="otp">
                        <Mail
                          aria-hidden="true"
                          class="text-muted-foreground"
                        />
                        {twoFactorLocalization.deliveredCode}
                      </TabsTrigger>
                    </Show>
                  </TabsList>
                </Tabs>
              </Show>

              <p class="text-muted-foreground text-sm">
                {method() === "totp"
                  ? twoFactorLocalization.authenticatorAppDescription
                  : twoFactorLocalization.deliveredCodeDescription}
              </p>

              <Show when={requiresPassword()}>
                <form.AppField
                  name="password"
                  validators={{
                    onChange: ({ value }) =>
                      value ? undefined : auth.localization.auth.fieldRequired
                  }}
                >
                  {(field) => (
                    <field.AuthFormTextField
                      autocomplete="current-password"
                      autofocus
                      disabled={isPending()}
                      id="enable-two-factor-password"
                      label={auth.localization.auth.password}
                      placeholder={auth.localization.auth.passwordPlaceholder}
                      type="password"
                    />
                  )}
                </form.AppField>
              </Show>
            </div>
          </Show>

          <Show when={step() === "verify"}>
            <div class="flex flex-col items-center gap-4">
              <Show when={qrCode()}>
                {(data) => (
                  <svg
                    aria-hidden="true"
                    class="size-44 rounded-md border"
                    viewBox={`0 0 ${data().size} ${data().size}`}
                  >
                    {/* oxlint-disable shadcn/no-raw-colors -- QR codes need black modules on a white field to scan in any theme. */}
                    <path
                      d={`M0 0h${data().size}v${data().size}H0z`}
                      fill="white"
                    />
                    <path
                      d={data().path}
                      fill="black"
                      shape-rendering="crispEdges"
                    />
                    {/* oxlint-enable shadcn/no-raw-colors */}
                  </svg>
                )}
              </Show>

              <Show when={setupKey()}>
                {(key) => (
                  <Field class="w-full gap-1">
                    <FieldLabel
                      class="text-muted-foreground text-xs"
                      for="two-factor-setup-key"
                    >
                      {twoFactorLocalization.setupKey}
                    </FieldLabel>

                    <InputGroup>
                      <InputGroupInput
                        class="font-mono text-xs"
                        id="two-factor-setup-key"
                        readonly
                        value={key()}
                      />

                      <InputGroupAddon align="inline-end">
                        <InputGroupButton
                          aria-label={
                            setupKeyCopied()
                              ? twoFactorLocalization.setupKeyCopied
                              : auth.localization.settings.copyToClipboard
                          }
                          onClick={() => void copySetupKey(key())}
                          size="icon-xs"
                          type="button"
                        >
                          <Show fallback={<Copy />} when={setupKeyCopied()}>
                            <Check />
                          </Show>
                        </InputGroupButton>
                      </InputGroupAddon>
                    </InputGroup>
                  </Field>
                )}
              </Show>

              <OtpField
                autofocus
                class="w-full"
                disabled={isPending()}
                id="enable-two-factor-code"
                label={twoFactorLocalization.authenticatorCode}
                length={codeLength}
                name="code"
                onInput={(value) => {
                  form.setFieldValue("code", value)
                }}
                onComplete={(value) => void verifyCode(value)}
                value={code()}
              />
            </div>
          </Show>

          <Show when={step() === "backupCodes"}>
            <BackupCodes codes={backupCodes()} />
          </Show>

          <DialogFooter>
            <Show when={step() !== "backupCodes"}>
              <DialogClose
                as={Button}
                disabled={isPending()}
                type="button"
                variant="outline"
              >
                {auth.localization.settings.cancel}
              </DialogClose>
            </Show>

            <form.AuthFormSubmitButton
              disabled={
                isPending() ||
                (step() === "verify" && code().length !== codeLength)
              }
            >
              {submitLabel()}
            </form.AuthFormSubmitButton>
          </DialogFooter>
          <form.AuthFormServerError />
        </form.AuthFormRoot>
      </form.AppForm>
    </DialogContent>
  )
}
