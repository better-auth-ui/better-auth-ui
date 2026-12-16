"use client"

import {
  type ComponentPropsWithoutRef,
  type CSSProperties,
  useCallback,
  useEffect,
  useRef
} from "react"

import { cn } from "cn"

export type ZaidanStoryProps = Omit<
  ComponentPropsWithoutRef<"iframe">,
  "height" | "src" | "title"
> & {
  /** Storybook story id, for example `zaidan-infrastructure-storybook--placeholder`. */
  storyId: string
  /** Optional fixture for embeds that differ from their manager story. */
  scenario?: "populated"
  /** Accessible iframe title. Defaults to the story id. */
  title?: string
  /** Embed height. Defaults to `520`. */
  height?: number | string
  /** Hosted Storybook base path. Defaults to `/storybook/zaidan`. */
  basePath?: string
  /** Optional class name for the outer preview frame. */
  containerClassName?: string
}

const DEFAULT_BASE_PATH = "/storybook/zaidan"
const DEFAULT_HEIGHT = 520

function normalizeBasePath(basePath: string) {
  return basePath.replace(/\/+$/u, "")
}

export function ZaidanStory({
  storyId,
  scenario,
  title,
  height = DEFAULT_HEIGHT,
  basePath = DEFAULT_BASE_PATH,
  className,
  containerClassName,
  loading = "lazy",
  onLoad,
  ...props
}: ZaidanStoryProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const normalizedBasePath = normalizeBasePath(basePath)
  const src = `${normalizedBasePath}/iframe?id=${encodeURIComponent(
    storyId
  )}&viewMode=story${scenario === "populated" ? `&args=${encodeURIComponent(`scenario:${scenario}`)}` : ""}`
  const style: CSSProperties & { "--zaidan-story-height": string } = {
    "--zaidan-story-height": formatHeight(height)
  }

  const syncTheme = useCallback(() => {
    try {
      const iframeDocument = iframeRef.current?.contentDocument

      if (!iframeDocument) return

      const dark = document.documentElement.classList.contains("dark")
      const root = iframeDocument.documentElement

      const mode = dark ? "dark" : "light"
      if (normalizedBasePath === "/storybook/effect-ui-kit") {
        root.dataset["mode"] = mode
      } else {
        root.classList.toggle("dark", dark)
        root.dataset["theme"] = mode
      }
    } catch {
      // Cross-origin embeds cannot be themed by mutating the iframe document.
    }
  }, [normalizedBasePath])

  useEffect(() => {
    syncTheme()

    const observer = new MutationObserver(syncTheme)

    observer.observe(document.documentElement, {
      attributeFilter: ["class", "data-theme"],
      attributes: true
    })

    return () => {
      observer.disconnect()
    }
  }, [syncTheme])

  return (
    <div
      className={cn(
        "zaidan-preview not-prose my-4 w-full overflow-hidden rounded-xl border border-separator bg-background",
        containerClassName
      )}
      style={style}
    >
      {/* oxlint-disable-next-line react/iframe-missing-sandbox -- same-origin Storybook frame; the page reads its document to sync the theme */}
      <iframe
        allow="clipboard-write"
        className={cn(
          "block h-(--zaidan-story-height) w-full border-0",
          className
        )}
        loading={loading}
        onLoad={(event) => {
          syncTheme()
          window.setTimeout(syncTheme, 0)
          window.setTimeout(syncTheme, 100)
          window.setTimeout(syncTheme, 500)
          onLoad?.(event)
        }}
        ref={iframeRef}
        src={src}
        title={title ?? `Zaidan story: ${storyId}`}
        {...props}
      />
    </div>
  )
}

function formatHeight(height: number | string) {
  return typeof height === "number" ? `${height}px` : height
}
