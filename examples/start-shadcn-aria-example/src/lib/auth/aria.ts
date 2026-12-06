import { useAuth } from "@better-auth-ui/react"
import {
  createElement,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  useEffect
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

/**
 * React Aria opens a Space-activated menu link on keydown and again on
 * keyup. Remember the last destination until the next user activation so
 * only that repeat is dropped.
 */
let lastNavigation: string | undefined

function forgetLastNavigation(event: KeyboardEvent | PointerEvent) {
  if (event instanceof KeyboardEvent && event.repeat) return
  lastNavigation = undefined
}

/** Navigate to `to` unless this activation already opened it. */
function navigateOnce(navigate: (options: { to: string }) => void, to: string) {
  if (lastNavigation === to) return
  lastNavigation = to
  navigate({ to })
}

/**
 * Route same-origin React Aria links, such as menu items with `href`,
 * through the auth `navigate` function. React Aria leaves cross-origin
 * links, modified clicks, and `target` links to the browser.
 */
export function AuthRouterProvider({ children }: { children: ReactNode }) {
  const { navigate } = useAuth()

  useEffect(() => {
    // Capture runs before React Aria handles the press that starts a new
    // activation.
    document.addEventListener("keydown", forgetLastNavigation, true)
    document.addEventListener("pointerdown", forgetLastNavigation, true)
    return () => {
      document.removeEventListener("keydown", forgetLastNavigation, true)
      document.removeEventListener("pointerdown", forgetLastNavigation, true)
    }
  }, [])

  return createElement(RouterProvider, {
    navigate: (to) => {
      navigateOnce(navigate, to)
    },
    children
  })
}
