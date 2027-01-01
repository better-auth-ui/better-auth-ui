import { Clock, Effect } from "effect"
import type { OrganizationLifecycleAction } from "./components/auth/organization/lifecycle-commands"

const feedbackKey = (href: string) => `effectcn.organization-lifecycle:${href}`
// An interrupted or slow handoff is allowed to lose this cosmetic notice.
const feedbackWindowMillis = 15_000

export function replaceWithOrganizationLifecycleFeedback(
  organizationsHref: string,
  action: OrganizationLifecycleAction
) {
  const key = feedbackKey(organizationsHref)
  const startedAt = Effect.runSync(Clock.currentTimeMillis)
  const stageFeedback = (event: PageTransitionEvent) => {
    if (
      Effect.runSync(Clock.currentTimeMillis) - startedAt >
      feedbackWindowMillis
    )
      return

    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          action,
          departedAt: window.performance.timeOrigin + event.timeStamp
        })
      )
    } catch {
      // Navigation still succeeds when the tab cannot write storage.
    }
  }

  const destination = new URL(organizationsHref, window.location.origin).href
  const prepareReplacement = (event: NavigateEvent) => {
    if (
      event.navigationType === "replace" &&
      event.destination.url === destination
    ) {
      // A competing navigation aborts this signal before it can stage feedback.
      window.addEventListener("pagehide", stageFeedback, {
        once: true,
        signal: event.signal
      })
    }
  }
  // The DOM types assume the Navigation API, but older browsers still replace normally.
  const navigation = window.navigation as Navigation | undefined
  navigation?.addEventListener("navigate", prepareReplacement, { once: true })
  try {
    window.location.replace(organizationsHref)
  } finally {
    // navigate dispatches synchronously; don't arm feedback on a later visit.
    navigation?.removeEventListener("navigate", prepareReplacement)
  }
}

export function takeOrganizationLifecycleFeedback(
  organizationsHref: string
): OrganizationLifecycleAction | undefined {
  if (window.location.pathname !== organizationsHref) return undefined

  try {
    const key = feedbackKey(organizationsHref)
    const stored = sessionStorage.getItem(key)
    if (stored === null) return undefined
    sessionStorage.removeItem(key)

    const timing = window.performance.getEntriesByType("navigation")[0]
    if (
      !(timing instanceof PerformanceNavigationTiming) ||
      timing.type !== "navigate"
    )
      return undefined

    const feedback: unknown = JSON.parse(stored)
    if (
      typeof feedback !== "object" ||
      feedback === null ||
      !("departedAt" in feedback) ||
      !("action" in feedback)
    )
      return undefined
    const { departedAt, action } = feedback
    if (typeof departedAt !== "number" || !Number.isFinite(departedAt))
      return undefined

    // Only the document already loading when the source hid can use the
    // marker. An abandoned navigation cannot flash on a later list visit.
    const sinceNavigation = departedAt - window.performance.timeOrigin
    if (sinceNavigation < 0 || sinceNavigation > timing.domInteractive)
      return undefined
    if (
      Effect.runSync(Clock.currentTimeMillis) - departedAt >
      feedbackWindowMillis
    )
      return undefined

    return action === "leave" || action === "delete" ? action : undefined
  } catch {
    return undefined
  }
}
