import type * as PageTree from "fumadocs-core/page-tree"
import type { PropsWithChildren } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import { NavigationNodes } from "./DocsShell"
import meta from "../../content/docs/effectcn/plugins/organization/meta.json"

const guide = "/docs/effectcn/plugins/organization"
const { location } = vi.hoisted(() => ({ location: { pathname: "" } }))
vi.mock("fumadocs-core/framework", () => ({
  usePathname: () => location.pathname
}))
vi.mock("fumadocs-core/link", () => ({ default: "a", Link: "a" }))
vi.mock("fumadocs-ui/layouts/docs", () => ({ useDocsLayout: () => ({}) }))
vi.mock("fumadocs-ui/contexts/tree", () => ({ useTreePath: () => [] }))
vi.mock("fumadocs-ui/components/sidebar/base", () => ({
  useFolderDepth: () => 1,
  SidebarFolder: ({ children }: PropsWithChildren) => (
    <section>{children}</section>
  ),
  SidebarFolderTrigger: "button",
  SidebarFolderContent: "div"
}))
vi.mock("@/lib/layout.shared", () => ({}))
vi.mock("@/components/ui/dropdown-menu", () => ({}))
vi.mock("@/components/ui/sheet", () => ({}))
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    preload: _preload,
    children,
    ...props
  }: PropsWithChildren<{ to: string; preload?: string | false }>) => (
    <a href={to} {...props}>
      {children}
    </a>
  )
}))

const folder: PageTree.Folder = {
  type: "folder",
  name: "Organization",
  index: {
    type: "page",
    name: "Organization",
    url: guide,
    icon: <svg aria-label="Users2" />
  },
  children: meta.pages.map((slug) => ({
    type: "page",
    name: slug,
    url: `${guide}/${slug}`
  }))
}

it.each([guide, `${guide}/organization-roles`, `${guide}/adapter-reference`])(
  "renders one active Organization link on %s",
  (pathname) => {
    location.pathname = pathname
    const view = renderToStaticMarkup(
      <NavigationNodes
        nodes={[{ type: "separator", name: "Authorization" }, folder]}
      />
    )
    expect(view).toContain("Authorization</p><a")
    expect(view.match(/>Organization</gu)).toHaveLength(1)
    expect(view).toContain(`href="${guide}"`)
    expect(view).toContain('aria-label="Users2"')
    expect(view).toContain('data-active="true"')
    expect(view).not.toContain("<button")
    expect(view).not.toContain(`${guide}/`)
  }
)

it("keeps detail pages in the Organization tree", () => {
  expect(meta.pages).toStrictEqual(
    expect.arrayContaining([
      "organization-roles",
      "adapter-reference",
      "delete-organization-dialog",
      "leave-organization-dialog",
      "user-invitations"
    ])
  )
})

it("preserves unrelated Organization folder navigation", () => {
  const url = "/docs/shadcn/plugins/organization"
  location.pathname = url
  const view = renderToStaticMarkup(
    <NavigationNodes
      nodes={[
        {
          ...folder,
          index: { type: "page", name: "Organization", url },
          children: [{ type: "page", name: "Roles", url: `${url}/roles` }]
        }
      ]}
    />
  )
  expect(view).toContain("<button")
  expect(view).toContain(`href="${url}"`)
  expect(view).toContain(`href="${url}/roles"`)
})
