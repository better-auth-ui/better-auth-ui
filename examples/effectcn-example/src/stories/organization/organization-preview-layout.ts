const heightProperty = "--zaidan-story-height"

export const organizationPreviewGap = "gap-(--organization-preview-gap)"

export function configureOrganizationPreview(canvas: HTMLElement) {
  canvas.classList.remove("p-6")
  canvas.classList.add(
    "group/organization-preview",
    "p-(--organization-preview-padding)",
    "[--organization-preview-padding:1rem]",
    "sm:[--organization-preview-padding:2.5rem]",
    "[--organization-preview-gap:1rem]",
    "md:[--organization-preview-gap:1.5rem]"
  )

  // frameElement is null for standalone pages and cross-origin parents.
  const frame = window.frameElement
  const iframe = frame?.closest<HTMLIFrameElement>(
    'iframe[data-organization-layout="host"]'
  )
  if (!iframe || iframe !== frame) return undefined
  const parent = iframe.ownerDocument.defaultView
  if (!parent) return undefined

  canvas.dataset["organizationLayout"] = "host"
  // The inline shadcn preview uses the guide viewport, not the preview's width.
  const padded = parent.matchMedia("(min-width: 40rem)")
  const spacious = parent.matchMedia("(min-width: 48rem)")
  const syncLayout = () => {
    canvas.style.setProperty(
      "--organization-preview-padding",
      padded.matches ? "2.5rem" : "1rem"
    )
    canvas.style.setProperty(
      "--organization-preview-gap",
      spacious.matches ? "1.5rem" : "1rem"
    )
  }
  syncLayout()
  padded.addEventListener("change", syncLayout)
  spacious.addEventListener("change", syncLayout)

  // Measure natural content, never a viewport-height canvas that grows with the iframe.
  canvas.classList.remove("min-h-screen")
  const previousHeight = iframe.style.getPropertyValue(heightProperty)
  let publishedHeight: string | undefined
  const observer = new ResizeObserver(() => {
    if (!canvas.isConnected) return
    const height = `${Math.ceil(canvas.getBoundingClientRect().height)}px`
    if (height === publishedHeight) return
    iframe.style.setProperty(heightProperty, height)
    publishedHeight = height
  })
  const onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) release()
  }
  const release = () => {
    window.removeEventListener("pagehide", onPageHide)
    padded.removeEventListener("change", syncLayout)
    spacious.removeEventListener("change", syncLayout)
    observer.disconnect()
    if (iframe.style.getPropertyValue(heightProperty) === publishedHeight) {
      iframe.style.setProperty(heightProperty, previousHeight)
    }
    publishedHeight = undefined
  }

  observer.observe(canvas, { box: "border-box" })
  window.addEventListener("pagehide", onPageHide)
  return release
}
