"use client"
import type { User } from "better-auth"
import type {
  DeviceAuthorizationAuthClient,
  DeviceAuthorizationLocalization
} from "@better-auth-ui/core/plugins/device-authorization"
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react"
import {
  useApproveDevice,
  useDenyDevice,
  useVerifyDeviceCode
} from "@better-auth-ui/react/plugins/device-authorization"
import { useSelector } from "@tanstack/react-form"
import { REGEXP_ONLY_DIGITS_AND_CHARS } from "input-otp"
import { CircleCheckIcon, CircleXIcon } from "lucide-react"
import {
  type ReactNode,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState
} from "react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle
} from "@/components/ui/card"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel
} from "@/components/ui/field"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot
} from "@/components/ui/input-otp"
import { Spinner } from "@/components/ui/spinner"
import { deviceAuthorizationPlugin } from "@better-auth-ui/core/plugins/device-authorization"
import { UserAvatar } from "../user/user-avatar"
import { cn } from "cn"
import { useAuthForm } from "../auth-form"

type DeviceAuthorizationStep = "code" | "approval" | "approved" | "denied"
type DeviceAuthorizationState = {
  step: DeviceAuthorizationStep
  codeError: string
}
type DeviceAuthorizationAction =
  | {
      type: "codeChanged"
    }
  | {
      type: "verificationFailed"
      message: string
    }
  | {
      type: "verificationSucceeded"
      status: string
    }
  | {
      type: "approved"
    }
  | {
      type: "denied"
    }
const initialDeviceAuthorizationState: DeviceAuthorizationState = {
  step: "code",
  codeError: ""
}
function deviceAuthorizationReducer(
  state: DeviceAuthorizationState,
  action: DeviceAuthorizationAction
): DeviceAuthorizationState {
  switch (action.type) {
    case "codeChanged": {
      return state.codeError ? { ...state, codeError: "" } : state
    }
    case "verificationFailed": {
      return { step: "code", codeError: action.message }
    }
    case "verificationSucceeded": {
      if (action.status === "approved") {
        return { step: "approved", codeError: "" }
      }
      if (action.status === "denied") {
        return { step: "denied", codeError: "" }
      }
      return { step: "approval", codeError: "" }
    }
    case "approved": {
      return { step: "approved", codeError: "" }
    }
    case "denied": {
      return { step: "denied", codeError: "" }
    }
    default: {
      return action satisfies never
    }
  }
}
function normalizeDeviceCode(value: string) {
  return value.replaceAll("-", "").trim().toUpperCase()
}
function createDeviceCodeSlots(length: number) {
  return Array.from({ length }, (_, slotIndex) => ({
    id: `device-code-character-${String(slotIndex + 1)}`,
    index: slotIndex
  }))
}
export type DeviceAuthorizationProps = {
  className?: string
}
/**
 * Render Better Auth's browser-side device authorization ceremony.
 *
 * The view accepts a user code, sends unauthenticated users through sign-in
 * with a return URL, verifies and claims the code for the current session,
 * and lets the user approve or deny the device.
 *
 * @param className - Additional CSS classes applied to the card.
 */
export function DeviceAuthorization({ className }: DeviceAuthorizationProps) {
  const { authClient, basePaths, navigate, redirectTo, viewPaths } =
    useAuth<DeviceAuthorizationAuthClient>()
  const {
    localization,
    userCodeLength,
    viewPaths: deviceAuthorizationViewPaths
  } = useAuthPlugin(deviceAuthorizationPlugin)
  const deviceAuthClient = authClient
  const { data: session, isPending: isSessionPending } =
    useSession(deviceAuthClient)
  const [userCode, setUserCode] = useState("")
  const [state, dispatch] = useReducer(
    deviceAuthorizationReducer,
    initialDeviceAuthorizationState
  )
  const submittedCodeRef = useRef<string | null>(null)
  const [authorizedCode, setAuthorizedCode] = useState("")
  const handleAuthorizationError = () => {
    dispatch({
      type: "verificationFailed",
      message: localization.invalidDeviceCode
    })
  }
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("user_code")
    if (!code) return
    setUserCode(
      normalizeDeviceCode(code)
        .replaceAll(/[^A-Z0-9]/gu, "")
        .slice(0, userCodeLength)
    )
  }, [userCodeLength])
  const { mutateAsync: verifyDeviceCode, isPending: isVerifying } =
    useVerifyDeviceCode(deviceAuthClient, {
      onError: handleAuthorizationError,
      onSuccess: ({ status }, params) => {
        setAuthorizedCode(params.query.user_code)
        dispatch({ type: "verificationSucceeded", status })
      }
    })
  const { mutate: approveDevice, isPending: isApproving } = useApproveDevice(
    deviceAuthClient,
    {
      onError: handleAuthorizationError,
      onSuccess: () => {
        dispatch({ type: "approved" })
      }
    }
  )
  const { mutate: denyDevice, isPending: isDenying } = useDenyDevice(
    deviceAuthClient,
    {
      onError: handleAuthorizationError,
      onSuccess: () => {
        dispatch({ type: "denied" })
      }
    }
  )
  const submitCode = useCallback(
    async (completedCode: string) => {
      const normalizedCode = normalizeDeviceCode(completedCode)
      if (
        isSessionPending ||
        isVerifying ||
        normalizedCode.length !== userCodeLength ||
        normalizedCode === submittedCodeRef.current
      ) {
        return
      }
      submittedCodeRef.current = normalizedCode
      if (!session) {
        const verificationPath = `${basePaths.auth}/${deviceAuthorizationViewPaths.auth.deviceAuthorization}?user_code=${encodeURIComponent(normalizedCode)}`
        const signInPath = `${basePaths.auth}/${viewPaths.auth.signIn}?redirectTo=${encodeURIComponent(verificationPath)}`
        navigate({ to: signInPath })
        return
      }
      await verifyDeviceCode({
        query: { user_code: normalizedCode }
      })
    },
    [
      basePaths.auth,
      deviceAuthorizationViewPaths.auth.deviceAuthorization,
      isSessionPending,
      isVerifying,
      navigate,
      session,
      userCodeLength,
      verifyDeviceCode,
      viewPaths.auth.signIn
    ]
  )
  const handleSubmit = useCallback(
    async (code: string) => {
      const normalizedCode = normalizeDeviceCode(code)
      if (normalizedCode.length !== userCodeLength) {
        dispatch({
          type: "verificationFailed",
          message: localization.invalidDeviceCode
        })
        return
      }
      await submitCode(normalizedCode)
    },
    [localization.invalidDeviceCode, submitCode, userCodeLength]
  )
  const cardClassName = cn("w-full max-w-sm", className)
  if (state.step === "approval" && session) {
    return (
      <DeviceApproval
        className={className ?? ""}
        localization={localization}
        userCode={authorizedCode}
        user={session.user}
        isApproving={isApproving}
        isDenying={isDenying}
        onApprove={() => {
          approveDevice({ userCode: authorizedCode })
        }}
        onDeny={() => {
          denyDevice({ userCode: authorizedCode })
        }}
      />
    )
  }
  if (state.step === "approved" || state.step === "denied") {
    return (
      <DeviceAuthorizationResult
        className={cardClassName}
        localization={localization}
        status={state.step}
        action={
          <Button
            className="w-full"
            onPress={() => {
              navigate({ to: redirectTo })
            }}
          >
            {localization.returnToApplication}
          </Button>
        }
      />
    )
  }
  return (
    <DeviceCodeForm
      className={cardClassName}
      codeError={state.codeError}
      isSessionPending={isSessionPending}
      isVerifying={isVerifying}
      localization={localization}
      initialUserCode={userCode}
      userCodeLength={userCodeLength}
      onCodeChange={() => {
        dispatch({ type: "codeChanged" })
      }}
      onSubmitCode={handleSubmit}
    />
  )
}
type DeviceCodeFormProps = {
  className: string
  codeError: string
  isSessionPending: boolean
  isVerifying: boolean
  localization: DeviceAuthorizationLocalization
  initialUserCode: string
  userCodeLength: number
  onCodeChange: (value: string) => void
  onSubmitCode: (code: string) => Promise<void>
}
function DeviceCodeForm({
  className,
  codeError,
  isSessionPending,
  isVerifying,
  localization,
  initialUserCode,
  userCodeLength,
  onCodeChange,
  onSubmitCode
}: DeviceCodeFormProps) {
  const slots = createDeviceCodeSlots(userCodeLength)
  const groupBreak = Math.ceil(userCodeLength / 2)
  const firstGroup = slots.slice(0, groupBreak)
  const secondGroup = slots.slice(groupBreak)
  const errorId = "device-code-error"
  const form = useAuthForm({
    defaultValues: { userCode: initialUserCode },
    onSubmit: async ({ value }) => {
      await onSubmitCode(value.userCode)
    }
  })
  const userCodeComplete = useSelector(
    form.store,
    (state) => state.values.userCode.length === userCodeLength
  )
  useEffect(() => {
    form.setFieldValue("userCode", initialUserCode)
    if (initialUserCode.length === userCodeLength) {
      void onSubmitCode(initialUserCode).catch(() => undefined)
    }
  }, [form.setFieldValue, initialUserCode, onSubmitCode, userCodeLength])
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-xl">
          {localization.deviceAuthorization}
        </CardTitle>
        <CardDescription>
          {localization.deviceAuthorizationDescription}
        </CardDescription>
      </CardHeader>

      <CardContent>
        <form.AppForm>
          <form.AuthFormRoot aria-label={localization.deviceAuthorization}>
            <FieldGroup>
              <form.AppField name="userCode">
                {(field) => (
                  <Field data-invalid={Boolean(codeError)}>
                    <FieldLabel htmlFor="device-code" id="device-code-label">
                      {localization.deviceCode}
                    </FieldLabel>

                    <InputOTP
                      id="device-code"
                      aria-describedby={codeError ? errorId : undefined}
                      aria-invalid={Boolean(codeError)}
                      autoComplete="one-time-code"
                      containerClassName="w-full justify-center"
                      disabled={isVerifying}
                      inputMode="text"
                      maxLength={userCodeLength}
                      name={field.name}
                      pasteTransformer={normalizeDeviceCode}
                      pattern={REGEXP_ONLY_DIGITS_AND_CHARS}
                      value={field.state.value}
                      onChange={(value) => {
                        const nextCode = normalizeDeviceCode(value)
                          .replaceAll(/[^A-Z0-9]/gu, "")
                          .slice(0, userCodeLength)
                        field.handleChange(nextCode)
                        onCodeChange(nextCode)
                        if (nextCode.length === userCodeLength)
                          void onSubmitCode(nextCode).catch(() => undefined)
                      }}
                    >
                      <InputOTPGroup>
                        {firstGroup.map((slot) => (
                          <InputOTPSlot key={slot.id} index={slot.index} />
                        ))}
                      </InputOTPGroup>

                      {secondGroup.length > 0 ? (
                        <>
                          <InputOTPSeparator />
                          <InputOTPGroup>
                            {secondGroup.map((slot) => (
                              <InputOTPSlot key={slot.id} index={slot.index} />
                            ))}
                          </InputOTPGroup>
                        </>
                      ) : null}
                    </InputOTP>

                    <FieldError id={errorId}>{codeError}</FieldError>
                  </Field>
                )}
              </form.AppField>

              <form.AuthFormSubmitButton
                isPending={isVerifying}
                className="w-full"
                isDisabled={
                  !userCodeComplete || isSessionPending || isVerifying
                }
                type="submit"
              >
                {localization.continue}
              </form.AuthFormSubmitButton>
            </FieldGroup>
          </form.AuthFormRoot>
        </form.AppForm>
      </CardContent>
    </Card>
  )
}
type DeviceApprovalProps = {
  className: string
  isApproving: boolean
  isDenying: boolean
  localization: DeviceAuthorizationLocalization
  user: User
  userCode: string
  onApprove: () => void
  onDeny: () => void
}
function DeviceApproval({
  className,
  isApproving,
  isDenying,
  localization,
  user,
  userCode,
  onApprove,
  onDeny
}: DeviceApprovalProps) {
  const isPending = isApproving || isDenying
  return (
    <Card
      className={cn("w-full max-w-lg gap-0 overflow-hidden p-0", className)}
    >
      <CardHeader className="grid justify-items-center gap-5 p-6 text-center">
        <UserAvatar className="size-16" user={user} />
        <div className="grid gap-1">
          <CardTitle className="text-xl font-semibold">
            {localization.approveDevice}
          </CardTitle>
          <CardDescription>
            {localization.approveDeviceDescription}
          </CardDescription>
        </div>
        <div className="grid max-w-full gap-1 text-sm text-muted-foreground">
          <span>{localization.signedInAs}</span>
          <span className="break-all font-medium text-foreground">
            {user.name || user.email}
          </span>
          {user.name ? <span className="break-all">{user.email}</span> : null}
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-6 sm:px-6">
        <div className="grid justify-items-center gap-2 rounded-lg bg-muted/50 p-5">
          <p className="text-sm text-muted-foreground">
            {localization.deviceCode}
          </p>
          <p className="font-mono text-2xl font-semibold tracking-widest">
            {userCode}
          </p>
        </div>
      </CardContent>
      <CardFooter className="grid grid-cols-2 gap-3 p-4 sm:p-6">
        <Button
          className="h-11 w-full"
          isDisabled={isPending}
          variant="secondary"
          onPress={onDeny}
        >
          {isDenying ? <Spinner /> : null}
          {localization.deny}
        </Button>
        <Button
          className="h-11 w-full"
          isDisabled={isPending}
          onPress={onApprove}
        >
          {isApproving ? <Spinner /> : null}
          {localization.approve}
        </Button>
      </CardFooter>
    </Card>
  )
}
type DeviceAuthorizationResultProps = {
  action: ReactNode
  className: string
  localization: DeviceAuthorizationLocalization
  status: "approved" | "denied"
}
function DeviceAuthorizationResult({
  action,
  className,
  localization,
  status
}: DeviceAuthorizationResultProps) {
  const approved = status === "approved"
  const Icon = approved ? CircleCheckIcon : CircleXIcon
  return (
    <Card className={className}>
      <CardHeader className="justify-items-center text-center">
        <Icon
          aria-hidden="true"
          className={cn(
            "mb-1 size-10",
            approved ? "text-primary" : "text-destructive"
          )}
        />
        <CardTitle className="text-xl">
          {approved ? localization.deviceApproved : localization.deviceDenied}
        </CardTitle>
        <CardDescription>
          {approved
            ? localization.deviceApprovedDescription
            : localization.deviceDeniedDescription}
        </CardDescription>
      </CardHeader>

      <CardFooter>{action}</CardFooter>
    </Card>
  )
}
