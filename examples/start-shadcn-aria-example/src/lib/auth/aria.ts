import { useAuth } from "@better-auth-ui/react"
import {
  createElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode
} from "react"
import {
  Pressable,
  RouterProvider,
  type Placement
} from "react-aria-components"

/** Map the auth menu's side and alignment onto React Aria placement. */
export function getMenuPlacement(
  side: "top" | "right" | "bottom" | "left" = "bottom",
  align: "center" | "end" | "start" = "start"
): Placement {
  if (align === "center") return side
  if (side === "left" || side === "right") {
    return `${side} ${align === "start" ? "top" : "bottom"}`
  }
  return `${side} ${align}`
}

/** Native buttons need Pressable to receive the menu trigger events. */
export function renderMenuTrigger(trigger: ReactElement) {
  return typeof trigger.type === "string"
    ? createElement(Pressable, {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Pressable accepts any pressable element; its children type names one props shape
        children: trigger as ComponentProps<typeof Pressable>["children"]
      })
    : trigger
}

/** React Aria opens a Space-activated menu link on keydown and on keyup. */
const DUPLICATE_NAVIGATION_WINDOW_MS = 1000

let lastNavigation: { to: string; time: number } | undefined

/** Navigate to `to` unless the same link just opened. */
function navigateOnce(navigate: (options: { to: string }) => void, to: string) {
  const time = performance.now()

  if (
    lastNavigation?.to === to &&
    time - lastNavigation.time < DUPLICATE_NAVIGATION_WINDOW_MS
  ) {
    return
  }

  lastNavigation = { to, time }
  navigate({ to })
}

/**
 * Route same-origin React Aria links, such as menu items with `href`,
 * through the auth `navigate` function. React Aria leaves cross-origin
 * links, modified clicks, and `target` links to the browser.
 */
export function AuthRouterProvider({ children }: { children: ReactNode }) {
  const { navigate } = useAuth()

  return createElement(RouterProvider, {
    navigate: (to) => {
      navigateOnce(navigate, to)
    },
    children
  })
}
