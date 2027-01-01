import { discordEmbedScript } from "@/lib/discord-embed"
import browserCollections from "fumadocs-mdx:collections/browser"
import { createFileRoute, notFound } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { staticFunctionMiddleware } from "@tanstack/start-static-server-functions"
import type * as PageTree from "fumadocs-core/page-tree"
import { DocsLayout } from "fumadocs-ui/layouts/docs"
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  PageLastUpdate
} from "fumadocs-ui/layouts/docs/page"
import { Fragment, useEffect, useMemo } from "react"
import { Providers as HeroUIProviders } from "@/components/demos/heroui/providers"
import { Providers as ShadcnProviders } from "@/components/demos/shadcn/providers"
import { docsSlots } from "@/components/docs-slots"
import { pageHead } from "@/lib/seo"
import { AgentPromptButton } from "@/components/agent-prompt"
import { LLMCopyButton, ViewOptions } from "@/components/page-actions"
import { baseOptions } from "@/lib/layout.shared"
import { getMDXComponents } from "@/lib/mdx-components"
import {
  OrganizationGuideLink,
  OrganizationRolesNavigation,
  organizationGuideUrl,
  organizationRolesUrl
} from "@/lib/organization-guide-links"
import { slugsToMarkdownPath, source } from "@/lib/source"
import herouiCss from "@/styles/heroui.css?url"
import shadcnCss from "@/styles/shadcn.css?url"

const owner = "better-auth-ui"
const repo = "better-auth-ui"

export const Route = createFileRoute("/docs/$")({
  component: Page,
  loader: async ({ params }) => {
    const slugs = params._splat?.split("/") ?? []
    const data = await loader({ data: slugs })
    await clientLoader.preload(data.path)
    return data
  },
  head: ({ params, loaderData }) => {
    const slugs = params._splat?.split("/") ?? []
    const links: { id?: string; rel: string; href: string }[] = []

    if (slugs.includes("heroui")) {
      links.push({
        id: "heroui-stylesheet",
        rel: "stylesheet",
        href: herouiCss
      })
    } else if (slugs.includes("shadcn")) {
      links.push({
        id: "shadcn-stylesheet",
        rel: "stylesheet",
        href: shadcnCss
      })
    }

    if (!loaderData) return { links }
    const title = `${loaderData.title} · Better Auth UI`
    const description = loaderData.description ?? "Better Auth UI documentation"
    const url = new URL(loaderData.url, "https://better-auth-ui.com").href
    const metadata = pageHead(loaderData.url, title, description, "article")
    return {
      ...metadata,
      links: [...links, ...metadata.links],
      scripts: discordEmbedScript({
        title: loaderData.title,
        description,
        url,
        label: "Read docs",
        links: [
          {
            label: "View source",
            url: `https://github.com/${owner}/${repo}/blob/main/apps/docs/content/docs/${loaderData.path}`
          }
        ]
      })
    }
  }
})

const loader = createServerFn({
  method: "GET"
})
  .validator((slugs: string[]) => slugs)
  .middleware([staticFunctionMiddleware])
  .handler(({ data: slugs }) => {
    const page = source.getPage(slugs)
    if (!page) throw notFound()

    return {
      title: page.data.title,
      description: page.data.description,
      // oxlint-disable-next-line typescript/no-unnecessary-type-assertion -- the server function return type cannot check the deep page tree, so it is widened for serialization
      tree: source.pageTree as object,
      path: page.path,
      url: page.url,
      markdownUrl: slugsToMarkdownPath(page.slugs).url
    }
  })

type LoadedDocsPage = Parameters<
  Parameters<
    typeof browserCollections.docs.createClientLoader<undefined>
  >[0]["component"]
>[0]

function DocsPageContent({
  toc,
  frontmatter,
  lastModified,
  default: MDX
}: LoadedDocsPage) {
  const data = Route.useLoaderData()

  return (
    <DocsPage
      toc={toc}
      breadcrumb={{ enabled: false }}
      tableOfContent={{
        style: "clerk"
      }}
    >
      <div className="docs-page-header">
        <div className="min-w-0">
          <DocsTitle className="mb-0">{frontmatter.title}</DocsTitle>
          <DocsDescription className="mt-2 mb-0">
            {frontmatter.description}
          </DocsDescription>
        </div>
        <div className="docs-page-actions">
          <AgentPromptButton
            key={data.url}
            title={data.title}
            docsPath={data.url}
            markdownUrl={data.markdownUrl}
          />
          <LLMCopyButton markdownUrl={data.markdownUrl} />
          <ViewOptions
            markdownUrl={data.markdownUrl}
            githubUrl={`https://github.com/${owner}/${repo}/blob/main/apps/docs/content/docs/${data.path}`}
          />
        </div>
      </div>

      <DocsBody>
        <MDX
          components={getMDXComponents(
            data.url === organizationGuideUrl
              ? { a: OrganizationGuideLink }
              : undefined
          )}
        />
      </DocsBody>

      {lastModified && (
        <PageLastUpdate className="border-t pt-4" date={lastModified} />
      )}
    </DocsPage>
  )
}

const clientLoader = browserCollections.docs.createClientLoader({
  component: DocsPageContent
})

function Page() {
  const data = Route.useLoaderData()
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the client loader renders this page without props
  const Content = clientLoader.getComponent(
    data.path
  ) as React.ComponentType<unknown>
  const tree = useMemo(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the loader returns source.pageTree, widened to object for serialization
    () => transformPageTree(data.tree as PageTree.Root),
    [data.tree]
  )

  const slugs = data.path.split("/")
  const isHeroUI = slugs.includes("heroui")
  const isShadcn = slugs.includes("shadcn")

  useEffect(() => {
    if (isHeroUI) {
      document
        .querySelector("#heroui-stylesheet")
        ?.setAttribute("href", herouiCss)
      document.querySelector("#shadcn-stylesheet")?.setAttribute("href", "")
    }

    if (isShadcn) {
      document
        .querySelector("#shadcn-stylesheet")
        ?.setAttribute("href", shadcnCss)
      document.querySelector("#heroui-stylesheet")?.setAttribute("href", "")
    }
  }, [isHeroUI, isShadcn])

  const Providers = isHeroUI
    ? HeroUIProviders
    : isShadcn
      ? ShadcnProviders
      : Fragment

  const Navigation =
    data.url === organizationRolesUrl ? OrganizationRolesNavigation : Fragment

  return (
    <Providers>
      <Navigation>
        <DocsLayout
          {...baseOptions()}
          tree={tree}
          slots={docsSlots}
          containerProps={{ className: "docs-shell" }}
        >
          <Content />
        </DocsLayout>
      </Navigation>
    </Providers>
  )
}

function mapNode<T extends PageTree.Node>(node: T): T {
  let item = node
  if (typeof item.icon === "string") {
    item = {
      ...item,
      icon: (
        <span
          // oxlint-disable-next-line react/no-danger -- Page tree icons are trusted SVG markup from the docs source.
          dangerouslySetInnerHTML={{
            __html: item.icon
          }}
        />
      )
    }
  }

  if (item.type === "folder") {
    return {
      ...item,
      index: item.index ? mapNode(item.index) : undefined,
      children: item.children.map(mapNode)
    }
  }

  return item
}

function transformPageTree(root: PageTree.Root): PageTree.Root {
  return {
    ...root,
    children: root.children.map(mapNode),
    ...(root.fallback && { fallback: transformPageTree(root.fallback) })
  }
}
