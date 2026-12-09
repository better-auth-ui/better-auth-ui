"use client"
import type { SsoAuthClient } from "@better-auth-ui/core/plugins/sso"
import {
  useAuth,
  useAuthPlugin,
  useCopyToClipboard
} from "@better-auth-ui/react"
import {
  useRequestSsoDomainVerification,
  useVerifySsoDomain
} from "@better-auth-ui/react/plugins/sso"
import { CheckIcon, CopyIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { ssoPlugin } from "@better-auth-ui/core/plugins/sso"
import { cn } from "cn"
import { useAuthForm } from "../auth-form"

export type SsoDomainVerificationProps = {
  className?: string
  defaultProviderId?: string
  defaultToken?: string
  tokenPrefix?: string
}
const getErrorMessage = (error: Error | null) => {
  const details: unknown = error && "error" in error ? error.error : undefined
  const message =
    details && typeof details === "object" && "message" in details
      ? details.message
      : undefined
  return typeof message === "string" ? message : error?.message
}
/** DNS token renewal and verification for an existing SSO provider. */
export function SsoDomainVerification({
  className,
  defaultProviderId = "",
  defaultToken = "",
  tokenPrefix = "better-auth-token"
}: SsoDomainVerificationProps) {
  const { authClient, localization: authLocalization } =
    useAuth<SsoAuthClient>()
  const { localization } = useAuthPlugin(ssoPlugin)
  const [token, setToken] = useState(defaultToken)
  const [verified, setVerified] = useState(false)
  const [copyError, setCopyError] = useState("")
  const requestToken = useRequestSsoDomainVerification(authClient, {
    onSuccess: (data: unknown) => {
      if (
        typeof data === "object" &&
        data !== null &&
        "domainVerificationToken" in data &&
        typeof data.domainVerificationToken === "string"
      ) {
        setToken(data.domainVerificationToken)
      }
    }
  })
  const verify = useVerifySsoDomain(authClient, {
    onSuccess: () => {
      setVerified(true)
    }
  })
  const hostCopy = useCopyToClipboard({
    onError: (error) => {
      console.error("[Better Auth UI] Copy failed", error)
      setCopyError(authLocalization.errors.copyFailed)
    }
  })
  const tokenCopy = useCopyToClipboard({
    onError: (error) => {
      console.error("[Better Auth UI] Copy failed", error)
      setCopyError(authLocalization.errors.copyFailed)
    }
  })
  const error =
    requestToken.submittedAt > verify.submittedAt
      ? requestToken.error
      : verify.error
  const form = useAuthForm({
    defaultValues: { providerId: defaultProviderId },
    onSubmit: async ({ value }) => {
      setCopyError("")
      setVerified(false)
      await verify.mutateAsync({ providerId: value.providerId })
    }
  })
  return (
    <Card className={cn("w-full max-w-xl", className)}>
      <CardHeader>
        <CardTitle>{localization.domainVerification}</CardTitle>
        <CardDescription>
          {localization.domainVerificationDescription}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form.AppForm>
          <form.AuthFormRoot>
            <form.Subscribe selector={(state) => state.values.providerId}>
              {(providerId) => {
                const host = providerId ? `_${tokenPrefix}-${providerId}` : ""
                return (
                  <FieldGroup>
                    <form.AppField name="providerId">
                      {(field) => (
                        <Field>
                          <FieldLabel
                            htmlFor="sso-verification-provider-id"
                            id="sso-verification-provider-id-label"
                          >
                            {localization.providerId}
                          </FieldLabel>
                          <Input
                            id="sso-verification-provider-id"
                            name={field.name}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(event) => {
                              field.handleChange(event.target.value.trim())
                              setToken("")
                              setVerified(false)
                            }}
                            required
                          />
                        </Field>
                      )}
                    </form.AppField>

                    {token ? (
                      <div className="grid gap-3 rounded-lg border p-3">
                        <Field>
                          <FieldLabel
                            htmlFor="sso-dns-host"
                            id="sso-dns-host-label"
                          >
                            {localization.txtRecordHost}
                          </FieldLabel>
                          <InputGroup>
                            <InputGroupInput
                              className="font-mono text-xs"
                              id="sso-dns-host"
                              readOnly
                              value={host}
                            />
                            <InputGroupAddon align="inline-end">
                              <InputGroupButton
                                aria-label={localization.copyDnsHost}
                                size="icon-xs"
                                onPress={() => {
                                  setCopyError("")
                                  void hostCopy.copy(host)
                                }}
                              >
                                {hostCopy.copied ? <CheckIcon /> : <CopyIcon />}
                              </InputGroupButton>
                            </InputGroupAddon>
                          </InputGroup>
                        </Field>
                        <Field>
                          <FieldLabel
                            htmlFor="sso-dns-value"
                            id="sso-dns-value-label"
                          >
                            {localization.txtRecordValue}
                          </FieldLabel>
                          <InputGroup>
                            <InputGroupInput
                              className="font-mono text-xs"
                              id="sso-dns-value"
                              readOnly
                              value={token}
                            />
                            <InputGroupAddon align="inline-end">
                              <InputGroupButton
                                aria-label={localization.copyDnsValue}
                                size="icon-xs"
                                onPress={() => {
                                  setCopyError("")
                                  void tokenCopy.copy(token)
                                }}
                              >
                                {tokenCopy.copied ? (
                                  <CheckIcon />
                                ) : (
                                  <CopyIcon />
                                )}
                              </InputGroupButton>
                            </InputGroupAddon>
                          </InputGroup>
                        </Field>
                      </div>
                    ) : null}

                    {error ? (
                      <FieldError>{getErrorMessage(error)}</FieldError>
                    ) : null}
                    {copyError ? <FieldError>{copyError}</FieldError> : null}
                    {verified ? (
                      <FieldDescription
                        role="status"
                        className="text-foreground"
                      >
                        {localization.domainVerified}
                      </FieldDescription>
                    ) : null}

                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        isDisabled={!providerId || verify.isPending}
                        onPress={() => {
                          setCopyError("")
                          setVerified(false)
                          requestToken.mutate({ providerId })
                        }}
                      >
                        {requestToken.isPending ? (
                          <Spinner data-icon="inline-start" />
                        ) : null}
                        {localization.requestNewToken}
                      </Button>
                      <form.AuthFormSubmitButton
                        isPending={verify.isPending}
                        isDisabled={!providerId || requestToken.isPending}
                      >
                        {localization.verifyDomain}
                      </form.AuthFormSubmitButton>
                    </div>

                    <span className="sr-only" aria-live="polite">
                      {token && !verified
                        ? localization.domainVerificationRequested
                        : ""}
                    </span>
                  </FieldGroup>
                )
              }}
            </form.Subscribe>
          </form.AuthFormRoot>
        </form.AppForm>
      </CardContent>
    </Card>
  )
}
