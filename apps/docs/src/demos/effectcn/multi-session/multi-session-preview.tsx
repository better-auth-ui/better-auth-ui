"use client"

import { useEffect, useRef, useState } from "react"

export function EffectMultiSessionPreview({
  kind
}: {
  kind: "manage-accounts" | "user-button"
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return undefined

    let active = true
    let dispose: (() => void) | undefined
    void import("./mount")
      .then(async ({ mount, loadAvatar }) => {
        const image = await loadAvatar()
        if (active) dispose = mount(element, { kind, image })
      })
      .catch(() => {
        if (active) setFailed(true)
      })

    return () => {
      active = false
      dispose?.()
    }
  }, [kind])

  return (
    <div
      className="not-prose my-4 w-full rounded-xl border border-separator"
      role="region"
      aria-label={
        kind === "user-button"
          ? "Switch account preview"
          : "Manage accounts preview"
      }
    >
      {failed && <p role="alert">Could not load the multi-session preview.</p>}
      <div ref={ref} className="min-h-[348px]" />
    </div>
  )
}
