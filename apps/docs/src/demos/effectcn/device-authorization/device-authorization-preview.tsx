"use client"

import { useEffect, useRef, useState } from "react"

export function EffectDeviceAuthorizationPreview() {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return undefined
    let active = true
    let dispose: (() => void) | undefined
    void import("./mount")
      .then(({ mount }) => {
        if (active) dispose = mount(element)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      dispose?.()
    }
  }, [])
  return (
    <div
      className="not-prose my-4 w-full rounded-xs border border-separator"
      role="region"
      aria-label="Device authorization preview"
    >
      {failed && (
        <p role="alert">Could not load the device authorization preview.</p>
      )}
      <div ref={ref} className="min-h-[348px]" />
    </div>
  )
}
