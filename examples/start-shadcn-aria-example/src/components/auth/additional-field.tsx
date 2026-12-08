"use client"
import {
  type AdditionalField as AdditionalFieldConfig,
  type AdditionalFieldFormValue,
  type AdditionalFieldOption,
  getFormFieldErrors,
  resolveInputType
} from "@better-auth-ui/core"
import { useAuth, useCopyToClipboard } from "@better-auth-ui/react"
import { format } from "date-fns"
import { CalendarIcon, Check, ChevronDownIcon, Copy } from "lucide-react"
import { type ComponentType, useRef, useState } from "react"
import { toast } from "sonner"
import {
  fromDate,
  getLocalTimeZone,
  toCalendarDate
} from "@internationalized/date"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList
} from "@/components/ui/combobox"
import {
  Field,
  FieldContent,
  FieldError,
  FieldLabel
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput
} from "@/components/ui/input-group"
import { Popover, PopoverTrigger } from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select"
import {
  Label as SliderLabel,
  Slider,
  SliderFill,
  SliderThumb,
  SliderTrack
} from "react-aria-components"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "cn"

export type AdditionalFieldProps = {
  name: string
  field: AdditionalFieldConfig
  value: AdditionalFieldFormValue
  onBlur: () => void
  onChange: (value: AdditionalFieldFormValue) => void
  isInvalid?: boolean | undefined
  errors?: unknown[] | undefined
  isPending?: boolean | undefined
  /** Complete suffix appended to labels for fields that are not required. */
  optionalLabel?: string | undefined
}
/**
 * React Aria buttons drop `aria-invalid`, so invalid select and date triggers
 * set `data-invalid` and use these classes for the error border and ring.
 */
const invalidTriggerClassName =
  "data-invalid:border-destructive data-invalid:ring-3 data-invalid:ring-destructive/20 dark:data-invalid:border-destructive/50 dark:data-invalid:ring-destructive/40"
function valueToString(value: AdditionalFieldFormValue) {
  if (value == null) return ""
  return value instanceof Date ? value.toISOString() : String(value)
}
/** Convert a `defaultValue` into a `Date` for the calendar. */
function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value
  if (typeof value === "string") {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed
  }
  return undefined
}
const pad = (n: number) => n.toString().padStart(2, "0")

/** Format a Date as `HH:mm:ss` for an `<input type="time">`. */
function formatTime(date: Date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}
/**
 * Icon-only copy button used as an `InputGroupAddon`. `getValue` is invoked
 * lazily on click so the button copies the input's *live* value rather than a
 * stale snapshot — important when paired with editable inputs.
 */
function CopyButton({
  getValue,
  isDisabled
}: {
  getValue: () => string | undefined
  isDisabled?: boolean | undefined
}) {
  const { localization } = useAuth()
  const { copied, copy } = useCopyToClipboard({
    onError: (error) => {
      console.error("[Better Auth UI] Copy failed", error)
      toast.error(localization.errors.copyFailed)
    }
  })
  async function handleCopy() {
    const value = getValue()
    if (!value) return
    await copy(value)
  }
  return (
    <InputGroupButton
      aria-label={
        copied
          ? localization.settings.copiedToClipboard
          : localization.settings.copyToClipboard
      }
      aria-description={
        copied
          ? localization.settings.copiedToClipboard
          : localization.settings.copyToClipboard
      }
      onPress={() => void handleCopy()}
      {...(isDisabled !== undefined && { isDisabled })}
    >
      {copied ? <Check /> : <Copy />}
    </InputGroupButton>
  )
}
/** Renders a single additional user field via shadcn primitives. */
export function AdditionalField({
  name,
  field: configuredField,
  value,
  onBlur,
  onChange,
  isInvalid,
  errors,
  isPending,
  optionalLabel
}: AdditionalFieldProps) {
  const field =
    optionalLabel && !configuredField.required
      ? {
          ...configuredField,
          label: (
            <>
              {configuredField.label}
              {optionalLabel}
            </>
          )
        }
      : configuredField
  const inputType = resolveInputType(field)
  const fieldErrors = getFormFieldErrors(errors ?? [])
  // React Aria props reject an explicit undefined, so omit `isDisabled` when unset.
  const isFieldDisabled = isPending || field.readOnly
  if (field.render) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- renderers receive AdditionalFieldProps; the field config type erases their props
    const FieldRenderer = field.render as ComponentType<AdditionalFieldProps>
    return (
      <FieldRenderer
        name={name}
        field={field}
        value={value}
        onBlur={onBlur}
        onChange={onChange}
        isInvalid={isInvalid}
        errors={errors}
        isPending={isPending}
        optionalLabel={optionalLabel}
      />
    )
  }
  if (inputType === "hidden") {
    return (
      <input type="hidden" name={name} value={valueToString(value)} readOnly />
    )
  }
  if (inputType === "textarea") {
    return (
      <Field data-invalid={isInvalid}>
        <FieldLabel id={`${name}-label`} htmlFor={name}>
          {field.label}
        </FieldLabel>

        <Textarea
          id={name}
          name={name}
          value={valueToString(value)}
          onBlur={onBlur}
          onChange={(event) => {
            onChange(event.target.value || null)
          }}
          placeholder={field.placeholder}
          required={field.required}
          readOnly={field.readOnly}
          disabled={isPending}
          aria-invalid={isInvalid}
        />

        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  if (inputType === "number") {
    const maxFractionDigits = field.formatOptions?.maximumFractionDigits
    return (
      <Field data-invalid={isInvalid}>
        <FieldLabel id={`${name}-label`} htmlFor={name}>
          {field.label}
        </FieldLabel>

        <Input
          id={name}
          name={name}
          type="number"
          inputMode={maxFractionDigits ? "decimal" : "numeric"}
          min={field.min}
          max={field.max}
          step={
            field.step ??
            (maxFractionDigits ? 1 / 10 ** maxFractionDigits : undefined)
          }
          value={typeof value === "number" ? value : ""}
          onBlur={onBlur}
          onChange={(event) => {
            onChange(
              event.target.value === "" ? null : event.target.valueAsNumber
            )
          }}
          {...(field.placeholder !== undefined && {
            placeholder: field.placeholder
          })}
          required={field.required}
          readOnly={field.readOnly}
          disabled={isPending}
          aria-invalid={isInvalid}
        />

        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  if (inputType === "slider") {
    return (
      <SliderField
        name={name}
        field={field}
        value={value}
        onBlur={onBlur}
        onChange={onChange}
        isInvalid={isInvalid}
        errors={errors}
        isPending={isPending}
      />
    )
  }
  if (inputType === "switch") {
    return (
      <Field data-invalid={isInvalid} orientation="horizontal">
        <Switch
          id={name}
          name={name}
          isSelected={value === true}
          onBlur={onBlur}
          onChange={onChange}
          {...(isFieldDisabled !== undefined && {
            isDisabled: isFieldDisabled
          })}
          aria-invalid={isInvalid}
        />

        <FieldContent>
          <FieldLabel id={`${name}-label`} htmlFor={name}>
            {field.label}
          </FieldLabel>
        </FieldContent>
        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  if (inputType === "checkbox") {
    return (
      <Field data-invalid={isInvalid} orientation="horizontal">
        <Checkbox
          id={name}
          name={name}
          isSelected={value === true}
          onBlur={onBlur}
          onChange={(checked) => {
            onChange(checked)
          }}
          {...(field.required !== undefined && { isRequired: field.required })}
          {...(isFieldDisabled !== undefined && {
            isDisabled: isFieldDisabled
          })}
          {...(isInvalid !== undefined && { isInvalid })}
        />

        <FieldContent>
          <FieldLabel id={`${name}-label`} htmlFor={name}>
            {field.label}
          </FieldLabel>
        </FieldContent>
        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  if (inputType === "select") {
    return (
      <Field data-invalid={isInvalid}>
        <FieldLabel id={`${name}-label`} htmlFor={name}>
          {field.label}
        </FieldLabel>

        <Select
          name={name}
          value={valueToString(value) || null}
          onChange={(key) => {
            const nextValue = String(key ?? "")
            onChange(nextValue)
          }}
          {...(field.required !== undefined && { isRequired: field.required })}
          {...(isInvalid !== undefined && { isInvalid })}
          {...(isFieldDisabled !== undefined && {
            isDisabled: isFieldDisabled
          })}
          {...(field.placeholder !== undefined && {
            placeholder: field.placeholder
          })}
          aria-labelledby={`${name}-label`}
        >
          <SelectTrigger
            id={name}
            data-invalid={isInvalid || undefined}
            className={cn("w-full", invalidTriggerClassName)}
            onBlur={onBlur}
          >
            <SelectValue />
          </SelectTrigger>

          <SelectContent>
            {field.options?.map((option) => (
              <SelectItem key={option.value} id={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  if (inputType === "combobox") {
    return (
      <Field data-invalid={isInvalid}>
        <FieldLabel id={`${name}-label`} htmlFor={name}>
          {field.label}
        </FieldLabel>

        <Combobox
          defaultItems={field.options ?? []}
          name={name}
          value={valueToString(value) || null}
          onChange={(key) => {
            onChange(key === null ? null : String(key))
          }}
          aria-labelledby={`${name}-label`}
          {...(field.required !== undefined && { isRequired: field.required })}
          {...(isFieldDisabled !== undefined && {
            isDisabled: isFieldDisabled
          })}
        >
          <ComboboxInput
            placeholder={field.placeholder}
            id={name}
            onBlur={onBlur}
            aria-invalid={isInvalid}
          />

          <ComboboxContent>
            <ComboboxList<AdditionalFieldOption>
              renderEmptyState={() => (
                <ComboboxEmpty className="flex">No items found.</ComboboxEmpty>
              )}
            >
              {(option) => (
                <ComboboxItem
                  key={option.value}
                  id={option.value}
                  textValue={
                    typeof option.label === "string"
                      ? option.label
                      : option.value
                  }
                >
                  {option.label}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>

        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  if (inputType === "date" || inputType === "datetime") {
    return (
      <DateInput
        name={name}
        field={field}
        value={value}
        onBlur={onBlur}
        onChange={onChange}
        isInvalid={isInvalid}
        errors={errors}
        isPending={isPending}
      />
    )
  }
  return (
    <InputField
      name={name}
      field={field}
      value={value}
      onBlur={onBlur}
      onChange={onChange}
      isInvalid={isInvalid}
      errors={errors}
      isPending={isPending}
    />
  )
}
function InputField({
  name,
  field,
  value,
  onBlur,
  onChange,
  isInvalid,
  errors,
  isPending
}: AdditionalFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const fieldErrors = getFormFieldErrors(errors ?? [])
  const hasPrefix = field.prefix != null
  const hasSuffix = field.suffix != null || field.copyable
  const isNumeric = field.type === "number"
  const maxFractionDigits = field.formatOptions?.maximumFractionDigits
  const nativeInputType = isNumeric ? "number" : undefined
  const nativeInputMode = isNumeric
    ? maxFractionDigits
      ? "decimal"
      : "numeric"
    : undefined
  const nativeStep = maxFractionDigits ? 1 / 10 ** maxFractionDigits : undefined
  if (hasPrefix || hasSuffix) {
    return (
      <Field data-invalid={isInvalid}>
        <FieldLabel id={`${name}-label`} htmlFor={name}>
          {field.label}
        </FieldLabel>

        <InputGroup>
          {hasPrefix && (
            <InputGroupAddon align="inline-start">
              {field.prefix}
            </InputGroupAddon>
          )}

          <InputGroupInput
            ref={inputRef}
            id={name}
            name={name}
            type={nativeInputType}
            inputMode={nativeInputMode}
            step={nativeStep}
            value={valueToString(value)}
            onBlur={onBlur}
            onChange={(event) => {
              onChange(event.target.value || null)
            }}
            placeholder={field.placeholder}
            required={field.required}
            readOnly={field.readOnly}
            disabled={isPending}
            aria-invalid={isInvalid}
          />

          {field.copyable ? (
            <InputGroupAddon align="inline-end">
              <CopyButton
                getValue={() => inputRef.current?.value}
                isDisabled={isPending}
              />
            </InputGroupAddon>
          ) : (
            field.suffix != null && (
              <InputGroupAddon align="inline-end">
                {field.suffix}
              </InputGroupAddon>
            )
          )}
        </InputGroup>

        <FieldError errors={fieldErrors} />
      </Field>
    )
  }
  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel id={`${name}-label`} htmlFor={name}>
        {field.label}
      </FieldLabel>

      <Input
        id={name}
        name={name}
        type={nativeInputType}
        inputMode={nativeInputMode}
        step={nativeStep}
        value={valueToString(value)}
        onBlur={onBlur}
        onChange={(event) => {
          onChange(event.target.value || null)
        }}
        {...(field.placeholder !== undefined && {
          placeholder: field.placeholder
        })}
        required={field.required}
        readOnly={field.readOnly}
        disabled={isPending}
        aria-invalid={isInvalid}
      />

      <FieldError errors={fieldErrors} />
    </Field>
  )
}
/**
 * Keep the label inside the Aria slider so its thumb has an accessible name.
 * The thumb input includes the selected value in FormData.
 */
function SliderField({
  name,
  field,
  value,
  onBlur,
  onChange,
  isInvalid,
  errors,
  isPending
}: AdditionalFieldProps) {
  const maxFractionDigits = field.formatOptions?.maximumFractionDigits
  const min = field.min ?? 0
  const max = field.max ?? 100
  const step =
    field.step ?? (maxFractionDigits ? 1 / 10 ** maxFractionDigits : 1)
  const numericValue = typeof value === "number" ? value : min
  const fieldErrors = getFormFieldErrors(errors ?? [])
  const isFieldDisabled = isPending || field.readOnly
  const formatter = new Intl.NumberFormat(undefined, field.formatOptions)
  return (
    <Field data-invalid={isInvalid} onBlur={onBlur}>
      <Slider
        value={numericValue}
        onChange={onChange}
        minValue={min}
        maxValue={max}
        step={step}
        {...(isFieldDisabled !== undefined && { isDisabled: isFieldDisabled })}
        className="flex flex-col gap-3 data-disabled:opacity-50"
      >
        <div className="flex items-center justify-between gap-2">
          <SliderLabel render={(props) => <FieldLabel {...props} />}>
            {field.label}
          </SliderLabel>
          <span className="text-sm text-muted-foreground tabular-nums">
            {formatter.format(numericValue)}
          </span>
        </div>
        <SliderTrack className="relative h-1 w-full rounded-full bg-muted">
          <SliderFill className="absolute h-full rounded-full bg-primary" />
          <SliderThumb
            name={name}
            // oxlint-disable-next-line typescript/no-deprecated -- React Aria has no other API that puts aria-invalid on the slider input
            {...(isInvalid !== undefined && { isInvalid })}
            className="top-1/2 size-3 rounded-full border border-ring bg-background ring-ring/50 outline-none data-focus-visible:ring-3 data-dragging:ring-3"
          />
        </SliderTrack>
      </Slider>

      <FieldError errors={fieldErrors} />
    </Field>
  )
}
/**
 * Date / datetime input. Composes `Popover` + `Calendar` for the date and
 * (optionally) `<input type="time">` for the time. Submits the combined ISO
 * value via a hidden `<input>` so it shows up in `FormData`.
 */
function DateInput({
  name,
  field,
  value,
  onBlur,
  onChange,
  isInvalid,
  errors,
  isPending
}: AdditionalFieldProps) {
  const { localization } = useAuth()
  const inputType = resolveInputType(field)
  const isDateTime = inputType === "datetime"
  const fieldErrors = getFormFieldErrors(errors ?? [])
  const isFieldDisabled = isPending || field.readOnly
  const date = toDate(value)
  const [time, setTime] = useState<string>(
    isDateTime && date ? formatTime(date) : ""
  )
  const [open, setOpen] = useState(false)
  // Compose the hidden form value: ISO date for "date", ISO datetime for
  // "datetime" (date + time).
  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel id={`${name}-label`} htmlFor={`${name}-date`}>
        {field.label}
      </FieldLabel>

      <div className="relative flex gap-2">
        <PopoverTrigger isOpen={open} onOpenChange={setOpen}>
          <Button
            type="button"
            id={`${name}-date`}
            data-empty={date ? undefined : ""}
            data-invalid={isInvalid || undefined}
            {...(isInvalid && { "aria-describedby": `${name}-error` })}
            onBlur={onBlur}
            {...(isFieldDisabled !== undefined && {
              isDisabled: isFieldDisabled
            })}
            className={cn(
              "flex-1 justify-between font-normal",
              "data-empty:text-muted-foreground",
              invalidTriggerClassName
            )}
            variant="outline"
          >
            {date ? format(date, "PPP") : <span>{field.placeholder}</span>}

            {isDateTime ? <ChevronDownIcon /> : <CalendarIcon />}
          </Button>

          <Popover
            className="w-auto overflow-hidden p-0"
            placement="bottom start"
          >
            <Calendar
              aria-labelledby={`${name}-label`}
              value={
                date ? toCalendarDate(fromDate(date, getLocalTimeZone())) : null
              }
              captionLayout="dropdown"
              onChange={(selectedDate) => {
                const nextValue = selectedDate.toDate(getLocalTimeZone())
                if (isDateTime && time.trim()) {
                  const [hours = "0", minutes = "0", seconds = "0"] =
                    time.split(":")
                  nextValue.setHours(
                    Number(hours),
                    Number(minutes),
                    Number(seconds),
                    0
                  )
                } else {
                  nextValue.setHours(0, 0, 0, 0)
                }
                onChange(nextValue)
                if (!isDateTime) setOpen(false)
              }}
            />
          </Popover>
        </PopoverTrigger>

        {isDateTime && (
          <Field className="w-32">
            <FieldLabel
              htmlFor={`${name}-time`}
              className="sr-only"
              id={`${name}-time-label`}
            >
              {localization.settings.time}
            </FieldLabel>

            <Input
              type="time"
              id={`${name}-time`}
              step="1"
              value={time}
              onChange={(event) => {
                const nextTime = event.target.value
                setTime(nextTime)
                if (!date) return
                const nextValue = new Date(date)
                const [hours = "0", minutes = "0", seconds = "0"] =
                  nextTime.split(":")
                nextValue.setHours(
                  Number(hours),
                  Number(minutes),
                  Number(seconds),
                  0
                )
                onChange(nextValue)
              }}
              disabled={isFieldDisabled}
              // oxlint-disable-next-line shadcn/no-restyle -- No Tailwind variant targets the native time picker icon, which this field hides.
              className="appearance-none bg-background [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
            />
          </Field>
        )}
      </div>

      <FieldError id={`${name}-error`} errors={fieldErrors} />
    </Field>
  )
}
