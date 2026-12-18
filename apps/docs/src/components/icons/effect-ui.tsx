// Official Effect-TS avatar: https://avatars.githubusercontent.com/u/77678942?s=200&v=4
export function EffectUI() {
  return <span data-effect-ts-mark="" aria-hidden="true" />
}

// Mark from the effectcn.com header, not the app favicon.
export function EffectCN() {
  return (
    <svg
      data-effectcn-mark=""
      viewBox="0 0 32 32"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d="M16 4.5 28 11 16 17.5 4 11Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M4.5 16.2 16 22.4l11.5-6.2"
        stroke="var(--effectcn-brand-soft)"
        strokeWidth="2.6"
      />
      <path
        d="M4.5 21.3 16 27.5l11.5-6.2"
        stroke="currentColor"
        strokeWidth="2.6"
      />
    </svg>
  )
}
