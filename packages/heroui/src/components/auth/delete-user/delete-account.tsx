import {
  authQueryKeys,
  isReauthenticationRequiredError,
  validateStringLength
} from "@better-auth-ui/core"
import {
  useAuth,
  useAuthPlugin,
  useDeleteUser,
  useListAccounts
} from "@better-auth-ui/react"
import { Eye, EyeSlash, TriangleExclamation } from "@gravity-ui/icons"
import {
  AlertDialog,
  Button,
  Card,
  type CardProps,
  InputGroup,
  Label,
  TextField,
  toast
} from "@heroui/react"
import { useQueryClient } from "@tanstack/react-query"
import { useState, type JSX } from "react"

import { deleteUserPlugin } from "@better-auth-ui/core/plugins/delete-user"
import {
  clearAuthFormServerError,
  isAuthFormFieldInvalid,
  useAuthForm
} from "../auth-form"
import { ReauthenticationAction } from "../reauthentication"
import { definedProps } from "../../../lib/defined-props"

export type DeleteAccountProps = {
  className?: string | undefined
  variant?: CardProps["variant"] | undefined
}

/**
 * Danger-zone card to delete the authenticated account, with a confirmation dialog and toasts.
 */
export function DeleteAccount({
  className,
  variant,
  ...props
}: DeleteAccountProps & Omit<CardProps, "children">): JSX.Element {
  const { authClient, basePaths, localization, navigate, viewPaths } = useAuth()

  const {
    localization: deleteUserLocalization,
    sendDeleteAccountVerification
  } = useAuthPlugin(deleteUserPlugin)

  const { data: accounts } = useListAccounts(authClient)

  const queryClient = useQueryClient()

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)

  const hasCredentialAccount = accounts?.some(
    (account) => account.providerId === "credential"
  )
  const needsPassword = !sendDeleteAccountVerification && hasCredentialAccount

  const deleteUser = useDeleteUser(authClient, {
    meta: { errorPresentation: "inline" }
  })
  const needsReauthentication = isReauthenticationRequiredError(
    deleteUser.error
  )

  const handleDialogOpenChange = (open: boolean) => {
    if (!open && deleteUser.isPending) return
    setConfirmOpen(open)
    deleteUser.reset()
    form.setFieldValue("password", "")
    clearAuthFormServerError(form)
    setIsPasswordVisible(false)
  }

  const form = useAuthForm({
    defaultValues: { password: "" },
    onSubmit: async ({ value }) => {
      const params = {
        ...(needsPassword ? { password: value.password } : {})
      }

      await deleteUser.mutateAsync(params, {
        onSuccess: () => {
          setConfirmOpen(false)
          form.setFieldValue("password", "")
          setIsPasswordVisible(false)

          if (sendDeleteAccountVerification) {
            toast.success(deleteUserLocalization.deleteUserVerificationSent)
          } else {
            toast.success(deleteUserLocalization.deleteUserSuccess)
            queryClient.removeQueries({ queryKey: authQueryKeys.all })
            navigate({
              to: `${basePaths.auth}/${viewPaths.auth.signIn}`,
              replace: true
            })
          }
        }
      })
    }
  })

  return (
    <Card {...definedProps({ className })} variant={variant} {...props}>
      <Card.Content className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium leading-tight">
            {deleteUserLocalization.deleteAccount}
          </p>

          <p className="text-muted text-xs mt-0.5">
            {deleteUserLocalization.deleteAccountDescription}
          </p>
        </div>

        <AlertDialog>
          <Button
            isDisabled={!accounts}
            size="sm"
            variant="danger-soft"
            onPress={() => {
              setConfirmOpen(true)
            }}
          >
            {deleteUserLocalization.deleteAccount}
          </Button>

          <AlertDialog.Backdrop
            isOpen={confirmOpen}
            onOpenChange={handleDialogOpenChange}
          >
            <AlertDialog.Container>
              <AlertDialog.Dialog>
                {needsReauthentication ? (
                  <>
                    <AlertDialog.CloseTrigger />
                    <AlertDialog.Header>
                      <AlertDialog.Heading>
                        {localization.settings.reauthenticationTitle}
                      </AlertDialog.Heading>
                    </AlertDialog.Header>
                    <AlertDialog.Body>
                      <ReauthenticationAction showTitle={false} />
                    </AlertDialog.Body>
                  </>
                ) : (
                  <form.AppForm>
                    <form.AuthFormRoot
                      serverErrorMessage={localization.errors.generic}
                    >
                      <AlertDialog.CloseTrigger />

                      <AlertDialog.Header>
                        <AlertDialog.Icon status="danger">
                          <TriangleExclamation />
                        </AlertDialog.Icon>

                        <AlertDialog.Heading>
                          {deleteUserLocalization.deleteAccount}
                        </AlertDialog.Heading>
                      </AlertDialog.Header>

                      <AlertDialog.Body className="overflow-visible">
                        <p className="text-muted text-sm">
                          {deleteUserLocalization.deleteAccountDescription}
                        </p>

                        {needsPassword && (
                          <form.AppField
                            name="password"
                            validators={{
                              onChange: ({ value }) =>
                                validateStringLength(value, {
                                  requiredMessage:
                                    localization.auth.fieldRequired
                                })
                            }}
                          >
                            {(field) => (
                              <TextField
                                className="mt-4"
                                isInvalid={isAuthFormFieldInvalid(
                                  field.state.meta
                                )}
                                name={field.name}
                                isDisabled={deleteUser.isPending}
                                value={field.state.value}
                                onBlur={field.handleBlur}
                                onChange={field.handleChange}
                              >
                                <Label>{localization.auth.password}</Label>

                                <InputGroup variant="secondary">
                                  <InputGroup.Input
                                    autoComplete="current-password"
                                    placeholder={
                                      localization.auth.passwordPlaceholder
                                    }
                                    required
                                    type={
                                      isPasswordVisible ? "text" : "password"
                                    }
                                  />

                                  <InputGroup.Suffix className="px-0">
                                    <Button
                                      isIconOnly
                                      aria-label={
                                        isPasswordVisible
                                          ? localization.auth.hidePassword
                                          : localization.auth.showPassword
                                      }
                                      isDisabled={deleteUser.isPending}
                                      onPress={() => {
                                        setIsPasswordVisible(!isPasswordVisible)
                                      }}
                                      size="sm"
                                      variant="ghost"
                                    >
                                      {isPasswordVisible ? (
                                        <EyeSlash />
                                      ) : (
                                        <Eye />
                                      )}
                                    </Button>
                                  </InputGroup.Suffix>
                                </InputGroup>

                                <field.AuthFormFieldError />
                              </TextField>
                            )}
                          </form.AppField>
                        )}
                        <form.AuthFormServerError />
                      </AlertDialog.Body>

                      <AlertDialog.Footer>
                        <Button
                          slot="close"
                          variant="tertiary"
                          isDisabled={deleteUser.isPending}
                        >
                          {localization.settings.cancel}
                        </Button>

                        <form.AuthFormSubmitButton
                          isPending={deleteUser.isPending}
                          variant="danger"
                          isDisabled={deleteUser.isPending}
                        >
                          {deleteUserLocalization.deleteAccount}
                        </form.AuthFormSubmitButton>
                      </AlertDialog.Footer>
                    </form.AuthFormRoot>
                  </form.AppForm>
                )}
              </AlertDialog.Dialog>
            </AlertDialog.Container>
          </AlertDialog.Backdrop>
        </AlertDialog>
      </Card.Content>
    </Card>
  )
}
