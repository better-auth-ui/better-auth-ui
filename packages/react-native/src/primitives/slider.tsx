import { type ComponentType, type JSX, useMemo } from "react"
import { cn } from "../lib/cn"
import { useThemeColors } from "../lib/theme-colors"
import { NumberField } from "./inputs-extra"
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

type NativeSliderProps = {
  value: number
  onValueChange?: ((value: number) => void) | undefined
  minimumValue?: number | undefined
  maximumValue?: number | undefined
  step?: number | undefined
  disabled?: boolean | undefined
  minimumTrackTintColor?: string | undefined
  maximumTrackTintColor?: string | undefined
  thumbTintColor?: string | undefined
}

/**
 * Resolve the optional native peer lazily, at render time — never at module
 * eval. The package barrel pulls this module in (additional-field → `<Auth/>`),
 * so a top-level `import "@react-native-community/slider"` would bind to a
 * native view at eval time and crash the whole app on import wherever that
 * native module isn't linked (e.g. Expo Go), even on screens with no slider.
 * The `require` sits in a try/catch so Metro treats it as an optional
 * dependency: if it's absent (or its native side is missing) we fall back to an editable numeric control.
 */
function resolveNativeSlider(): ComponentType<NativeSliderProps> | null {
  try {
    // oxlint-disable-next-line typescript/no-var-requires, typescript/no-unsafe-member-access, typescript/no-unsafe-return -- Metro needs a sync require() in try/catch for the optional native peer, which is untyped; the props type lists the props this file passes
    return require("@react-native-community/slider").default
  } catch {
    return null
  }
}

/**
 * A themed wrapper over `@react-native-community/slider` (an optional peer).
 * Used by additional-field `slider` inputs.
 */
export function Slider({
  value,
  onChange,
  minimumValue = 0,
  maximumValue = 100,
  step = 1,
  isDisabled = false,
  className
}: SliderProps): JSX.Element {
  const colors = useThemeColors()
  const RNSlider = useMemo(resolveNativeSlider, [])

  if (!RNSlider) {
    return (
      <NumberField
        value={value}
        onChange={(next) => {
          if (Number.isFinite(next)) onChange?.(next)
        }}
        minValue={minimumValue}
        maxValue={maximumValue}
        step={step}
        isDisabled={isDisabled}
        className={className}
      />
    )
  }

  return (
    <Box className={cn("w-full", className)}>
      <RNSlider
        value={value}
        onValueChange={onChange}
        minimumValue={minimumValue}
        maximumValue={maximumValue}
        step={step}
        disabled={isDisabled}
        minimumTrackTintColor={colors.accent}
        maximumTrackTintColor={colors.surfaceSecondary}
        thumbTintColor={colors.accent}
      />
    </Box>
  )
}
