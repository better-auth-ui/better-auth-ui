import type { Html } from "effect/ui/html"

const embeddedRaster =
  /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/u
// A full 256px square PNG fits the fixture's 420 KB encoded logo limit.
export const maxOrganizationLogoLength = 420_000

export function hasRasterSignature(mediaType: string, bytes: Uint8Array) {
  const hex = globalThis.Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")
  if (mediaType === "image/png") return hex.startsWith("89504e470d0a1a0a")
  if (mediaType === "image/jpeg") return hex.startsWith("ffd8ff")
  if (mediaType === "image/webp") return /^52494646.{8}57454250$/u.test(hex)
  if (mediaType === "image/gif") return /^47494638(?:37|39)61/u.test(hex)
  return false
}

export function isEmbeddedOrganizationLogo(value: string) {
  if (value.length > maxOrganizationLogoLength || value.trim() !== value)
    return false
  const match = embeddedRaster.exec(value)
  const mediaType = match?.[1]
  const encoded = match?.[2]
  if (!mediaType || !encoded || encoded.length % 4 !== 0) return false
  const signature = Uint8Array.from(
    atob(encoded.slice(0, 16)),
    (byte) => byte.codePointAt(0) ?? 0
  )
  return hasRasterSignature(mediaType, signature)
}

export function organizationLogoImage<Msg>(
  h: Html.H<Msg>,
  { name, logo }: { readonly name: string; readonly logo?: string | null },
  className: string,
  decorative = false
) {
  return (
    !!logo &&
    isEmbeddedOrganizationLogo(logo) &&
    h.img
      .attrs({ src: logo, alt: decorative ? "" : `${name} logo` })
      .class("shrink-0 object-cover", className)
  )
}
