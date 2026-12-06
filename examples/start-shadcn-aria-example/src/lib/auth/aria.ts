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
 * keyup. Track one Space press so only its second navigation is dropped.
 * Clicks, virtual clicks, and Enter always navigate.
 */
let spacePress: { navigated: boolean } | undefined

function trackSpacePress(event: KeyboardEvent) {
  if (event.key !== " ") return
  if (event.type === "keydown") {
    if (!event.repeat) spacePress = { navigated: false }
    return
  }
  // Forget the press after React Aria handles this keyup.
  const press = spacePress
  setTimeout(() => {
    if (spacePress === press) spacePress = undefined
  })
}

function navigateOnce(navigate: (options: { to: string }) => void, to: string) {
  if (spacePress) {
    if (spacePress.navigated) return
    spacePress.navigated = true
  }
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
    // Capture runs before React Aria handles the key event.
    document.addEventListener("keydown", trackSpacePress, true)
    document.addEventListener("keyup", trackSpacePress, true)
    return () => {
      document.removeEventListener("keydown", trackSpacePress, true)
      document.removeEventListener("keyup", trackSpacePress, true)
    }
  }, [])

  return createElement(RouterProvider, {
    navigate: (to) => {
      navigateOnce(navigate, to)
    },
    children
  })
}
