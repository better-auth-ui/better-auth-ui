import { Link as RouterLink } from "@tanstack/react-router"
import { TanstackProvider } from "fumadocs-core/framework/tanstack"
import defaultComponents from "fumadocs-ui/mdx"
import {
  type ComponentProps,
  type PropsWithChildren,
  useSyncExternalStore
} from "react"

export const organizationGuideUrl = "/docs/effectcn/plugins/organization"
export const organizationRolesUrl = `${organizationGuideUrl}/organization-roles`
const editRolePermissionsUrl = `${organizationRolesUrl}#edit-role-permissions`
const teamsUrl = `${organizationGuideUrl}/organization-teams`
const subscribe = () => () => {}
const needsDocument = () => !window.isSecureContext
const serverSnapshot = () => false
const DefaultLink = defaultComponents.a

function useDocumentNavigation() {
  // On plain HTTP the static loader cannot compute its Web Crypto cache key.
  return useSyncExternalStore(subscribe, needsDocument, serverSnapshot)
}

function CatalogueLink(props: ComponentProps<typeof DefaultLink>) {
  const reload = useDocumentNavigation()
  return reload ? (
    <a {...props}>{props.children}</a>
  ) : (
    <DefaultLink {...props} />
  )
}

export function OrganizationGuideLink(
  props: ComponentProps<typeof DefaultLink>
) {
  const { href } = props
  const isCatalogueLink =
    href === organizationRolesUrl ||
    href === editRolePermissionsUrl ||
    href === teamsUrl
  if (isCatalogueLink) return <CatalogueLink {...props} />
  return <DefaultLink {...props} />
}

export function OrganizationRolesPageLink({
  href,
  prefetch = true,
  target,
  children,
  ...props
}: ComponentProps<"a"> & { prefetch?: boolean }) {
  const reload = useDocumentNavigation()
  if (href === undefined || (href === organizationGuideUrl && reload)) {
    return (
      <a href={href} target={target} {...props}>
        {children}
      </a>
    )
  }

  return (
    <RouterLink
      to={href}
      preload={prefetch ? "intent" : false}
      {...(target !== undefined && { target })}
      {...props}
    >
      {children}
    </RouterLink>
  )
}

export function OrganizationRolesNavigation({ children }: PropsWithChildren) {
  return (
    <TanstackProvider Link={OrganizationRolesPageLink}>
      {children}
    </TanstackProvider>
  )
}
