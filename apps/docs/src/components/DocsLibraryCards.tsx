import { Link } from "fumadocs-core/link"
import { libraries, libraryLinks } from "@/lib/libraries"

export function DocsLibraryCards() {
  return (
    <div className="docs-library-cards not-prose">
      {libraries.map((library) => (
        <div key={library.id} className="docs-library-choice">
          <Link href={`/docs/${library.id}`} className="docs-library-card">
            <div className="docs-library-preview">
              <img
                src={`/screenshots/${library.id}-sign-in-light.png`}
                alt={`${library.name} sign-in preview`}
                width={library.imageWidth}
                height={library.imageHeight}
                className="dark:hidden"
              />
              <img
                src={`/screenshots/${library.id}-sign-in-dark.png`}
                alt={`${library.name} sign-in preview`}
                width={library.imageWidth}
                height={library.imageHeight}
                className="hidden dark:block"
              />
            </div>
            <div className="docs-library-caption">
              <library.icon aria-hidden="true" />
              <h3>{library.name}</h3>
              <span>{library.framework}</span>
            </div>
          </Link>
          <div className="docs-library-links">
            {libraryLinks(library).map(({ name, href }) => (
              <Link key={href} href={href}>
                {name}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
