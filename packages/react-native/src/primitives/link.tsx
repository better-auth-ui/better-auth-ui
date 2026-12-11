import type { AuthView } from "@better-auth-ui/core"
import type { JSX, ReactNode } from "react"
import { Linking } from "react-native"
import { cn } from "../lib/cn"
import { useAuthNavigation } from "../navigation/navigation-context"
import type { ViewTarget } from "../navigation/types"
import { Txt } from "./styled"

export type LinkProps = {
  /** Internal auth view to navigate to (shorthand for `{ section: "auth", view }`). */
  view?: AuthView | undefined
  /** Section-qualified target (settings / organization). Takes precedence over `view`. */
  target?: ViewTarget | undefined
  /** External URL — opened in the system browser. */
  href?: string | undefined
  params?: Record<string, string> | undefined
  replace?: boolean | undefined
  isDisabled?: boolean | undefined
  className?: string | undefined
  /** Escape hatch for custom press handling. */
  onPress?: (() => void) | undefined
  children?: ReactNode | undefined
}

/**
 * Inline text link. Renders as a pressable `Text` so it composes inside a
 * `Description` (RN can't nest a `Pressable`/`View` inside `Text`). Internal
 * `view` links go through the navigation adapter; external `href` links open
 * in the system browser. For button-styled links use `Button` instead.
 */
export function Link({
  view,
  target,
  href,
  params,
  replace,
  isDisabled,
  className,
  onPress,
  children
}: LinkProps): JSX.Element {
  const navigation = useAuthNavigation()
  const navigateOptions = {
    ...(params !== undefined && { params }),
    ...(replace !== undefined && { replace })
  }

  const handlePress = () => {
    if (isDisabled) return
    if (onPress) {
      onPress()
      return
    }
    if (target) {
      navigation.push(target, navigateOptions)
      return
    }
    if (view) {
      navigation.push(view, navigateOptions)
      return
    }
    if (href && /^https?:\/\//u.test(href)) {
      void Linking.openURL(href)
    }
  }

  return (
    <Txt
      accessibilityRole="link"
      onPress={handlePress}
      className={cn(
        "font-medium text-accent",
        isDisabled && "opacity-50",
        className
      )}
    >
      {children}
    </Txt>
  )
}
