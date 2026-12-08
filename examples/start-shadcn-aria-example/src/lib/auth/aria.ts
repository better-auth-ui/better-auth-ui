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
 * keyup. Track one Space press so only its second navigation, during the
 * keyup, is dropped. Clicks, virtual clicks, and Enter always navigate,
 * even if the document never saw the keyup.
 */
let spacePress: { navigated: boolean } | undefined
let handlingSpaceKeyup = false
let providerCount = 0

function onKeyDown(event: KeyboardEvent) {
  if (event.key === " " && !event.repeat) spacePress = { navigated: false }
}

function onKeyUp(event: KeyboardEvent) {
  if (event.key !== " ") return
  handlingSpaceKeyup = true
  // Forget the press after React Aria handles this keyup.
  setTimeout(() => {
    handlingSpaceKeyup = false
    spacePress = undefined
  }, 0)
}

/** Share one set of document listeners across mounted providers. */
function trackSpacePresses() {
  if (providerCount++ === 0) {
    // Capture runs before React Aria handles the key event.
    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("keyup", onKeyUp, true)
  }

  return () => {
    if (--providerCount === 0) {
      document.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("keyup", onKeyUp, true)
    }
  }
}

function navigateOnce(navigate: (options: { to: string }) => void, to: string) {
  if (handlingSpaceKeyup && spacePress?.navigated) return
  if (spacePress) spacePress.navigated = true
  navigate({ to })
}

/**
 * Route same-origin React Aria links, such as menu items with `href`,
 * through the auth `navigate` function. React Aria leaves cross-origin
 * links, modified clicks, and `target` links to the browser.
 */
export function AuthRouterProvider({ children }: { children: ReactNode }) {
  const { navigate } = useAuth()

  useEffect(trackSpacePresses, [])

  return createElement(RouterProvider, {
    navigate: (to) => {
      navigateOnce(navigate, to)
    },
    children
  })
}
