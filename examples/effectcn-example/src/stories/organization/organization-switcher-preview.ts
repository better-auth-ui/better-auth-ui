import { Array, Effect, Option } from "effect"
import { BrowserHost } from "effect/ui/html"
import {
  OrganizationSwitcher,
  OrganizationSwitcherEvent
} from "../../components/auth/organization/organization-switcher"
import { renderPreviewCanvas } from "./preview-canvas"

export function renderOrganizationSwitcherPreview() {
  return renderPreviewCanvas(false, (root) =>
    Effect.gen(function* () {
      const demo = document.createElement("div")
      const destination = document.createElement("p")
      destination.setAttribute("role", "status")
      destination.className = "mt-2 text-sm text-muted-foreground empty:hidden"
      root.append(demo, destination)

      const showDestination = (event: MouseEvent) => {
        if (!(event.target instanceof Element)) return
        const link = event.target.closest('a[role="menuitem"]')
        if (!(link instanceof HTMLAnchorElement)) return

        event.preventDefault()
        destination.textContent = `Opens settings: ${link.pathname}`
      }
      demo.addEventListener("click", showDestination, true)
      demo.addEventListener("auxclick", showDestination, true)
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          demo.removeEventListener("click", showDestination, true)
          demo.removeEventListener("auxclick", showDestination, true)
        })
      )

      const switcher = yield* BrowserHost.mountEffect(
        OrganizationSwitcher,
        { routeSlug: "acme-labs" },
        demo,
        {
          onEmit: (event) => {
            if (OrganizationSwitcherEvent.is("NavigateToOrganization")(event)) {
              destination.textContent = ""
              switcher.setProps({ routeSlug: event.slug })
            }
            if (OrganizationSwitcherEvent.is("OrganizationCreated")(event)) {
              const { snapshot } = event
              const maybeCreated = Array.findFirst(
                snapshot.organizations,
                ({ id }) => id === snapshot.activeOrganizationId
              )
              if (Option.isSome(maybeCreated)) {
                destination.textContent = ""
                switcher.setProps({ routeSlug: maybeCreated.value.slug })
              }
            }
          }
        }
      )
    })
  )
}
