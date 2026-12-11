import { Children, type JSX, type ReactNode } from "react"
import {
  ActivityIndicator,
  type GestureResponderEvent,
  type PressableProps
} from "react-native"
import {
  type ButtonSize,
  type ButtonVariant,
  buttonTextVariants,
  buttonVariants,
  VARIANT_FOREGROUND
} from "../lib/button-variants"
import { cn } from "../lib/cn"
import { useThemeColors } from "../lib/theme-colors"
import { useForm } from "./form"
import { Btn, Txt } from "./styled"

export type ButtonProps = {
  variant?: ButtonVariant | undefined
  size?: ButtonSize | undefined
  isPending?: boolean | undefined
  isDisabled?: boolean | undefined
  isIconOnly?: boolean | undefined
  /** Accepted for parity with the web API; RN drives form submit manually. */
  type?: "button" | "submit" | undefined
  className?: string | undefined
  textClassName?: string | undefined
  "aria-label"?: string | undefined
  children?: ReactNode | undefined
} & Omit<PressableProps, "children" | "disabled" | "style">

/**
 * Pressable button. Mirrors the heroui `Button` surface:
 * `variant`, `size`, `isPending`, `isIconOnly`, `isDisabled`, `onPress`,
 * `aria-label`. When pending it renders its own leading indicator (so ports
 * don't need the inline `<Spinner/>` child). String children are auto-wrapped
 * in a styled `Text` (RN cannot render bare strings).
 */
export function Button({
  variant = "tertiary",
  size = "default",
  isPending = false,
  isDisabled = false,
  isIconOnly = false,
  type,
  className,
  textClassName,
  onPress,
  children,
  "aria-label": ariaLabel,
  ...props
}: ButtonProps): JSX.Element {
  const form = useForm()
  const pending = isPending || (type === "submit" && !!form?.isSubmitting)
  const disabled = isDisabled || pending
  const colors = useThemeColors()

  // A `type="submit"` button with no explicit handler drives the enclosing
  // Form, which validates its fields and runs onSubmit, as a native
  // native form submit.
  const handlePress = (event: GestureResponderEvent) => {
    if (onPress) {
      onPress(event)
      return
    }
    if (type === "submit") void form?.submit()
  }

  return (
    <Btn
      accessibilityRole="button"
      accessibilityLabel={ariaLabel}
      accessibilityState={{ disabled, busy: pending }}
      disabled={disabled}
      onPress={handlePress}
      className={cn(
        buttonVariants({ variant, size, isIconOnly, disabled }),
        className
      )}
      {...props}
    >
      {pending && (
        <ActivityIndicator
          size="small"
          color={colors[VARIANT_FOREGROUND[variant]]}
        />
      )}

      {Children.map(children, (child) =>
        typeof child === "string" || typeof child === "number" ? (
          <Txt
            className={cn(buttonTextVariants({ variant, size }), textClassName)}
          >
            {child}
          </Txt>
        ) : (
          child
        )
      )}
    </Btn>
  )
}
