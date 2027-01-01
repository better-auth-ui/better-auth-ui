import { replaceSource } from "fumadocs-core/mdx-plugins/stringifier"
import type { Root } from "mdast"
import { remark } from "remark"
import { visit } from "unist-util-visit"
import type { VFile } from "vfile"
import { libraries, libraryLinks } from "./libraries.ts"

const writer = remark()

// Fumadocs exports authored source. Preserve imported examples and navigation
// for readers who do not run the site's MDX components.
export function remarkMarkdownExamples() {
  return (tree: Root, file: VFile) => {
    visit(tree, (node) => {
      if (node.type === "code" && /(?:^|\s)file=\S+/u.test(node.meta ?? "")) {
        const code = writer
          .stringify({ type: "root", children: [{ ...node, meta: null }] })
          .trimEnd()
        replaceSource(file, node, code, "markdown")
      }
      if (
        node.type === "mdxJsxFlowElement" &&
        node.name === "DocsLibraryCards"
      ) {
        const links = libraries.map((library) => {
          const guides = libraryLinks(library).map(
            ({ name, href }) => `[${name}](${href})`
          )
          return `- [${library.name}](/docs/${library.id}) (${library.framework}) · ${guides.join(" · ")}`
        })
        replaceSource(file, node, links.join("\n"), "markdown")
      }
    })
  }
}
