import type { JSX } from "react/jsx-runtime"
import { cn } from "../lib/cn"
import { formatDateTime } from "../lib/format-date"
import { Box, Txt } from "./styled"

export type DatePickerMode = "date" | "time" | "datetime"

export type DatePickerProps = {
  value?: Date | undefined
  onChange?: ((date: Date) => void) | undefined
  mode?: DatePickerMode | undefined
  placeholder?: string | undefined
  isDisabled?: boolean | undefined
  className?: string | undefined
}

/**
 * Web fallback: `@react-native-community/datetimepicker` is native-only. On web
 * this shows the value in a static field. Use on native for the real picker.
 */
export function DatePicker({
  value,
  placeholder = "Select…",
  isDisabled = false,
  className
}: DatePickerProps): JSX.Element {
  return (
    <Box className={cn("w-full", className)}>
      <Box
        className={cn(
          "h-11 justify-center rounded-lg border border-border px-3",
          isDisabled && "opacity-50"
        )}
      >
        <Txt
          className={cn("text-base", value ? "text-foreground" : "text-muted")}
        >
          {value ? formatDateTime(value) : placeholder}
        </Txt>
      </Box>
    </Box>
  )
}

/** Date-only field (web fallback). */
export function DateField(props: Omit<DatePickerProps, "mode">): JSX.Element {
  return <DatePicker {...props} mode="date" />
}

/** Time-only field (web fallback). */
export function TimeField(props: Omit<DatePickerProps, "mode">): JSX.Element {
  return <DatePicker {...props} mode="time" />
}
