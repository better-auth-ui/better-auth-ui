import CorvuOtpField from "@corvu/otp-field"
import { createMemo, For, type JSX, Show } from "solid-js"

import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp"
import { cn } from "cn"

export type OtpInputProps = {
  "aria-describedby"?: string
  "aria-invalid"?: boolean
  "aria-label"?: string
  autofocus?: boolean
  children: JSX.Element
  disabled?: boolean
  id: string
  inputmode: "numeric" | "text"
  maxLength: number
  name?: string
  /** Regex the hidden input accepts. */
  pattern: string
  value: string
  onValueChange: (value: string) => void
  onComplete?: (value: string) => void
}

/**
 * One-time-code root and hidden input, composed from the corvu primitives.
 *
 * The Zaidan `InputOTP` wrapper binds the value to the input's `change`
 * event, which fires on blur, so slots go stale after a reset
 * (carere/zaidan#536). It also drops the accessibility and autofill
 * attributes. Composing the primitives here keeps the value controlled by
 * the root on every keystroke while the slots still use Zaidan's
 * `InputOTPGroup` and `InputOTPSlot`.
 */
export function OtpInput(props: OtpInputProps) {
  return (
    <CorvuOtpField
      data-slot="input-otp"
      class="z-input-otp flex w-full items-center justify-center has-disabled:opacity-50"
      maxLength={props.maxLength}
      spellcheck={false}
      value={props.value}
      onValueChange={props.onValueChange}
      onComplete={props.onComplete}
    >
      <CorvuOtpField.Input
        aria-describedby={props["aria-describedby"]}
        aria-invalid={props["aria-invalid"]}
        aria-label={props["aria-label"]}
        autocomplete="one-time-code"
        autofocus={props.autofocus}
        class="z-input-otp-input disabled:cursor-not-allowed"
        data-slot="input-otp-input"
        disabled={props.disabled}
        id={props.id}
        inputMode={props.inputmode}
        name={props.name}
        pattern={props.pattern}
        spellcheck={false}
      />
      {props.children}
    </CorvuOtpField>
  )
}

export type OtpFieldProps = {
  /** Visible label rendered above the input. */
  label: string
  /** Number of digits — keep in sync with the server's code length. */
  length: number
  value: string
  onInput: (value: string) => void
  onComplete?: (value: string) => void
  autofocus?: boolean
  class?: string
  disabled?: boolean
  errorMessage?: string
  id?: string
  name?: string
}

/** Strip everything the numeric field can't hold — pasted codes often carry spaces or dashes. */
function normalizeCode(value: string) {
  return value.replaceAll(/\D/gu, "")
}

function createOtpSlots(length: number) {
  return Array.from({ length }, (_, slotIndex) => ({
    id: `otp-slot-${String(slotIndex + 1)}`,
    index: slotIndex
  }))
}

/**
 * Labelled one-time-code input.
 *
 * Shared by every code-based flow (email OTP, two-factor challenge,
 * two-factor enrollment) so spacing, pasting, and error wiring behave the
 * same everywhere.
 */
export function OtpField(props: OtpFieldProps) {
  const inputId = () => props.id ?? "otp-code"
  const errorId = () => `${inputId()}-error`
  const slots = createMemo(() => createOtpSlots(props.length))

  return (
    <Field class={cn(props.class)} data-invalid={Boolean(props.errorMessage)}>
      <FieldLabel for={inputId()}>{props.label}</FieldLabel>

      <OtpInput
        maxLength={props.length}
        aria-describedby={props.errorMessage ? errorId() : undefined}
        aria-invalid={Boolean(props.errorMessage)}
        aria-label={props.label}
        autofocus={props.autofocus}
        disabled={props.disabled}
        id={inputId()}
        inputmode="numeric"
        name={props.name}
        pattern={String.raw`^\d*$`}
        value={props.value}
        onValueChange={(next) => {
          props.onInput(normalizeCode(next))
        }}
        onComplete={(completedCode) =>
          props.onComplete?.(normalizeCode(completedCode))
        }
      >
        <InputOTPGroup>
          <For each={slots()}>
            {(slot) => <InputOTPSlot index={slot.index} />}
          </For>
        </InputOTPGroup>
      </OtpInput>

      <Show when={props.errorMessage}>
        {(message) => <FieldError id={errorId()}>{message()}</FieldError>}
      </Show>
    </Field>
  )
}
