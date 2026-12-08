import {
  type AdditionalField as AdditionalFieldConfig,
  type AdditionalFieldFormValue,
  DEFAULT_ADDITIONAL_FIELD_VALIDATION_DEBOUNCE_MS,
  getFormFieldErrorMessage,
  getFormFieldErrors,
  normalizeAuthFormServerError,
  validateAdditionalFieldRequired,
  validateAdditionalFieldValue
} from "@better-auth-ui/core"
import {
  Button,
  Description,
  ErrorMessage,
  FieldError,
  Form,
  Input,
  Label,
  Spinner,
  TextField
} from "@heroui/react"
import {
  type AnyFormApi,
  createFormHook,
  createFormHookContexts
} from "@tanstack/react-form"
import {
  type ComponentProps,
  type SyntheticEvent,
  type ReactNode,
  useEffect,
  useRef
} from "react"
import { AdditionalField, type AdditionalFieldProps } from "./additional-field"
import { definedProps } from "../../lib/defined-props"

const { fieldContext, formContext, useFieldContext, useFormContext } =
  createFormHookContexts()

const DEFAULT_AUTH_FORM_SERVER_ERROR = "Unable to submit this form. Try again."

export function focusFirstInvalidAuthFormControl(form: HTMLFormElement): void {
  requestAnimationFrame(() => {
    form
      .querySelector<HTMLElement>(
        '[aria-invalid="true"]:not([disabled]), :invalid:not([disabled])'
      )
      ?.focus()
  })
}

function AuthFormFieldError() {
  const field = useFieldContext<unknown>()
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid
  const message = isInvalid
    ? getFormFieldErrorMessage(field.state.meta.errors)
    : undefined

  return message ? <FieldError>{message}</FieldError> : null
}

function AuthFormServerError() {
  const form = useFormContext()

  return (
    <form.Subscribe selector={(state): unknown => state.errorMap.onServer}>
      {(error) => {
        const formError =
          error && typeof error === "object" && "form" in error
            ? error.form
            : error
        const message = getFormFieldErrorMessage(formError ? [formError] : [])
        return message ? <ErrorMessage>{message}</ErrorMessage> : null
      }}
    </form.Subscribe>
  )
}

export function setAuthFormServerError(
  form: AnyFormApi,
  error: unknown,
  fallbackMessage: string
): void {
  const normalized = normalizeAuthFormServerError(error, fallbackMessage)
  form.setErrorMap({
    onServer: {
      fields: normalized.fields ?? {},
      form: normalized.form
    }
  })
}

export function clearAuthFormServerError(form: AnyFormApi): void {
  form.setErrorMap({ onServer: { fields: {} } })
}

export function clearAuthFormFieldServerError(
  form: AnyFormApi,
  fieldName: string
): void {
  form.setErrorMap({ onServer: undefined })
  if (!fieldName) return

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- AnyFormApi has untyped field names
  const fieldMeta = form.getFieldMeta(fieldName as never)
  if (!fieldMeta?.errorMap.onServer) return

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- AnyFormApi has untyped field names
  form.setFieldMeta(fieldName as never, (current = fieldMeta) => {
    const { onServer: _onServer, ...errorSourceMap } = current.errorSourceMap

    return {
      ...current,
      errorMap: { ...current.errorMap, onServer: undefined },
      errorSourceMap
    }
  })
}

export async function submitAuthForm(
  form: AnyFormApi,
  serverErrorMessage = DEFAULT_AUTH_FORM_SERVER_ERROR
): Promise<boolean> {
  clearAuthFormServerError(form)
  try {
    await form.handleSubmit()
    return form.state.isValid
  } catch (error) {
    if (!form.state.errorMap.onServer) {
      setAuthFormServerError(form, error, serverErrorMessage)
    }
    return false
  }
}

type AuthFormRootProps = Omit<ComponentProps<typeof Form>, "onSubmit"> & {
  onBeforeSubmit?: () => void
  serverErrorMessage?: string
}

function AuthFormRoot({
  children,
  onBeforeSubmit,
  serverErrorMessage = DEFAULT_AUTH_FORM_SERVER_ERROR,
  ...props
}: AuthFormRootProps) {
  const form = useFormContext()
  const formElementRef = useRef<HTMLFormElement>(null)
  const submittingRef = useRef(false)

  useEffect(() => {
    const formElement = formElementRef.current
    if (!formElement) return undefined

    const clearServerError = (event: Event) => {
      const target = event.target
      const fieldName =
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement
          ? target.name
          : ""
      clearAuthFormFieldServerError(form, fieldName)
    }
    formElement.addEventListener("input", clearServerError)
    return () => {
      formElement.removeEventListener("input", clearServerError)
    }
  }, [form])

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submittingRef.current || form.state.isSubmitting) return

    const formElement = event.currentTarget
    onBeforeSubmit?.()
    submittingRef.current = true
    try {
      const isValid = await submitAuthForm(form, serverErrorMessage)
      if (!isValid) focusFirstInvalidAuthFormControl(formElement)
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <Form
      {...props}
      ref={formElementRef}
      validationBehavior="aria"
      onInvalid={(event) => {
        focusFirstInvalidAuthFormControl(event.currentTarget)
      }}
      onSubmit={(event) => void submit(event)}
    >
      {children}
    </Form>
  )
}

type AuthFormTextFieldProps = Omit<
  ComponentProps<typeof TextField>,
  "children" | "name" | "onBlur" | "onChange" | "value"
> & {
  description?: ReactNode
  inputProps?: Omit<ComponentProps<typeof Input>, "name">
  label: ReactNode
}

function AuthFormTextField({
  description,
  inputProps,
  label,
  ...props
}: AuthFormTextFieldProps) {
  const field = useFieldContext<string>()
  const form = useFormContext()
  const isInvalid = isAuthFormFieldInvalid(field.state.meta)

  return (
    <TextField
      {...props}
      {...definedProps({ isInvalid: isInvalid || undefined })}
      name={field.name}
      onBlur={field.handleBlur}
      onChange={(value) => {
        clearAuthFormFieldServerError(form, field.name)
        field.handleChange(value)
      }}
      validationBehavior="aria"
      value={field.state.value}
    >
      <Label>{label}</Label>
      <Input
        {...inputProps}
        aria-busy={field.state.meta.isValidating || undefined}
      />
      {description ? <Description>{description}</Description> : null}
      <AuthFormFieldError />
    </TextField>
  )
}

function AuthFormSubmitButton({
  children,
  isDisabled,
  isPending,
  // The button always sets its own aria-disabled, as the explicit prop did.
  "aria-disabled": _ariaDisabled,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & { children?: ReactNode }) {
  const form = useFormContext()

  return (
    <form.Subscribe
      selector={(state) => [state.isSubmitting, state.isValidating] as const}
    >
      {([isSubmitting, isValidating]) => (
        <Button
          {...props}
          isPending={isPending || isSubmitting}
          {...((isDisabled || isPending || isSubmitting || isValidating) && {
            "aria-disabled": true
          })}
          isDisabled={isDisabled || isPending || isSubmitting || isValidating}
          type="submit"
        >
          {isPending || isSubmitting ? (
            <Spinner color="current" size="sm" />
          ) : null}
          {children}
        </Button>
      )}
    </form.Subscribe>
  )
}

type AuthFormAdditionalFieldProps = Omit<
  AdditionalFieldProps,
  "errors" | "isInvalid" | "name" | "onBlur" | "onChange" | "value"
>

function AuthFormAdditionalField(props: AuthFormAdditionalFieldProps) {
  const field = useFieldContext<AdditionalFieldFormValue>()
  const form = useFormContext()
  const isInvalid = isAuthFormFieldInvalid(field.state.meta)

  return (
    <AdditionalField
      {...props}
      errors={
        isInvalid ? getFormFieldErrors(field.state.meta.errors) : undefined
      }
      isInvalid={isInvalid}
      name={field.name}
      onBlur={field.handleBlur}
      onChange={(value) => {
        clearAuthFormFieldServerError(form, field.name)
        field.handleChange(value)
      }}
      value={field.state.value}
    />
  )
}

export const {
  useAppForm: useAuthForm,
  withFieldGroup: withAuthFieldGroup,
  withForm: withAuthForm
} = createFormHook({
  fieldComponents: {
    AuthFormAdditionalField,
    AuthFormFieldError,
    AuthFormTextField
  },
  fieldContext,
  formComponents: {
    AuthFormRoot,
    AuthFormServerError,
    AuthFormSubmitButton
  },
  formContext
})

export function isAuthFormFieldInvalid({
  isTouched,
  isValid
}: {
  isTouched: boolean
  isValid: boolean
}): boolean {
  return isTouched && !isValid
}

export function getAuthAdditionalFieldValidators(
  field: AdditionalFieldConfig,
  requiredMessage: string
) {
  return {
    onChange: ({
      value
    }: {
      value: AdditionalFieldFormValue
    }): string | undefined =>
      validateAdditionalFieldRequired(field, value, requiredMessage),
    ...(field.validate && {
      onChangeAsync: ({ value }: { value: AdditionalFieldFormValue }) =>
        validateAdditionalFieldValue(field, value),
      onChangeAsyncDebounceMs:
        field.validateDebounceMs ??
        DEFAULT_ADDITIONAL_FIELD_VALIDATION_DEBOUNCE_MS
    })
  }
}
