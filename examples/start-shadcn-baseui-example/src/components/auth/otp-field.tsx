"use client"

import { REGEXP_ONLY_DIGITS } from "input-otp"
import { useId } from "react"

import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot
} from "@/components/ui/input-otp"
import { cn } from "cn"

export type OtpFieldProps = {
  /** Visible label rendered above the slots. */
  label: string
  /** Number of slots — keep in sync with the server's code length. */
  length: number
  value: string
  onChange: (value: string) => void
  onComplete?: (value: string) => void
  autoFocus?: boolean | undefined
  className?: string | undefined
  errorMessage?: string | undefined
  disabled?: boolean | undefined
  name?: string | undefined
}

/** Strip everything the numeric slots can't hold — pasted codes often carry spaces or dashes. */
function normalizeCode(value: string) {
  return value.replaceAll(/\D/gu, "")
}

/**
 * Labelled one-time-code input.
 *
 * Shared by every code-based flow (email OTP, two-factor challenge,
 * two-factor enrollment) so slot sizing, pasting, and error wiring behave the
 * same everywhere.
 *
 * @param label - Visible label, also used as the accessible name.
 * @param length - Number of code characters.
 * @param errorMessage - Rendered below the slots when set.
 */
export function OtpField({
  autoFocus,
  className,
  disabled,
  errorMessage,
  label,
  length,
  name,
  onChange,
  onComplete,
  value
}: OtpFieldProps) {
  const inputId = useId()

  return (
    <Field className={cn(className)} data-invalid={!!errorMessage}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>

      <InputOTP
        aria-invalid={!!errorMessage}
        aria-label={label}
        autoComplete="one-time-code"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- forwards an explicit autoFocus prop from the caller; the built-in views do not set it
        autoFocus={autoFocus}
        containerClassName="w-full justify-center"
        disabled={disabled}
        id={inputId}
        inputMode="numeric"
        maxLength={length}
        name={name}
        pasteTransformer={normalizeCode}
        pattern={REGEXP_ONLY_DIGITS}
        value={value}
        onChange={(next) => {
          onChange(normalizeCode(next))
        }}
        onComplete={(completedCode: string) =>
          onComplete?.(normalizeCode(completedCode))
        }
      >
        <InputOTPGroup>
          {Array.from({ length }, (_, slotIndex) => (
            <InputOTPSlot
              index={slotIndex}
              key={`otp-slot-${String(slotIndex + 1)}`}
            />
          ))}
        </InputOTPGroup>
      </InputOTP>

      <FieldError>{errorMessage}</FieldError>
    </Field>
  )
}
