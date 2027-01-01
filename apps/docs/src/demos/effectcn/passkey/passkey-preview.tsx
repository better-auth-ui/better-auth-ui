"use client"

import { useEffect, useRef, useState } from "react"

export function EffectPasskeyPreview({
  kind
}: {
  kind: "passkeys" | "sign-in"
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return undefined

    let active = true
    let dispose: (() => void) | undefined
    void import("./mount")
      .then(({ mount }) => {
        if (active) dispose = mount(element, kind)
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
      className="not-prose my-4 w-full rounded-xs border border-separator"
      role="region"
      aria-label={
        kind === "sign-in"
          ? "Passkey sign-in preview"
          : "Passkey management preview"
      }
    >
      {failed && <p role="alert">Could not load the passkey preview.</p>}
      <div
        ref={ref}
        className={
          kind === "sign-in"
            ? "min-h-[543px] sm:min-h-[591px]"
            : "min-h-[348px]"
        }
      />
    </div>
  )
}
