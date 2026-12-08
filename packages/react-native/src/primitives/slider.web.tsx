import type { JSX } from "react/jsx-runtime"
import { cn } from "../lib/cn"
import { Box } from "./styled"

export type SliderProps = {
  value: number
  onChange?: ((value: number) => void) | undefined
  minimumValue?: number | undefined
  maximumValue?: number | undefined
  step?: number | undefined
  isDisabled?: boolean | undefined
  className?: string | undefined
}

/**
 * Web fallback: `@react-native-community/slider` has no web implementation, so
 * on web (react-native-web) this renders a static track. Use on native for a
 * real, interactive slider.
 */
export function Slider({ className }: SliderProps): JSX.Element {
  return (
    <Box
      className={cn("h-2 w-full rounded-full bg-surface-secondary", className)}
    />
  )
}
