"use client"

import { useEffect, useRef, useState } from "react"
import { ZaidanStory } from "./zaidan-story"

export function UserAvatarPreview() {
  const preview = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const frame = preview.current?.querySelector("iframe")
    let stopWatching: (() => void) | undefined

    const watch = () => {
      stopWatching?.()
      setReady(false)
      const doc = frame?.contentDocument
      if (!doc?.documentElement) return

      const reveal = () => {
        const photo = doc.querySelector<HTMLImageElement>("#storybook-root img")
        if (!photo?.complete || photo.naturalWidth === 0) return
        setReady(true)
        stopWatching?.()
      }
      const observer = new MutationObserver(reveal)
      observer.observe(doc.documentElement, { childList: true, subtree: true })
      doc.addEventListener("load", reveal, true)
      stopWatching = () => {
        observer.disconnect()
        doc.removeEventListener("load", reveal, true)
      }
      reveal()
    }

    // Catch both an iframe that finished before hydration and later loads.
    if (frame) {
      frame.addEventListener("load", watch)
      watch()
    }
    return () => {
      stopWatching?.()
      frame?.removeEventListener("load", watch)
    }
  }, [])

  return (
    <div ref={preview} className="not-prose relative my-4">
      <ZaidanStory
        basePath="/storybook/effect-ui-kit"
        storyId="effect-ui-kit-user--user-avatar"
        height={220}
        title="UserAvatar"
        loading="eager"
        containerClassName="my-0"
        aria-hidden={!ready}
        tabIndex={ready ? undefined : -1}
        className={ready ? undefined : "pointer-events-none opacity-0"}
      />
      {!ready && (
        <div className="pointer-events-none absolute inset-px grid place-items-center rounded-xl bg-background">
          <img
            src="/avatars/daveycodez.png"
            alt="daveycodez"
            width={32}
            height={32}
            className="size-8 rounded-full object-cover"
          />
        </div>
      )}
    </div>
  )
}
