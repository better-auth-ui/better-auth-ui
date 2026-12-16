import { APIError } from "better-auth/api"
import {
  isStaticOrganizationLogo,
  organizationLogoMediaTypes,
  organizationLogoRasterForMediaType,
  type OrganizationLogoExtension
} from "../src/organization-route-config.ts"
import {
  parseOrganizationBillingCode,
  type OrganizationBillingCodeInput,
  type OrganizationBillingCodePolicy
} from "./organization-billing-code.ts"
import {
  maxOrganizationLogoLength,
  organizationLogoSide,
  organizationResponse,
  organizationSettingsApiPath,
  privateOrganizationHeaders,
  slugPattern,
  storedOrganizationLogo
} from "./organization-settings.ts"

export const organizationProfileApiPath = `${organizationSettingsApiPath}/profile`

export const isOrganizationProfileApiPath = (path: string) =>
  path === organizationProfileApiPath ||
  path.startsWith(`${organizationProfileApiPath}/`)

type Organization = {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly logo?: string | null | undefined
} & OrganizationBillingCodeInput

type IdentityMutation = {
  readonly name: string
  readonly slug?: string
} & OrganizationBillingCodeInput

type ProfileMutation = IdentityMutation | { readonly logo: string | null }

type ProfileMethods = {
  readonly listOrganizations: (input: {
    readonly headers: Headers
  }) => Promise<readonly Organization[]>
  readonly hasPermission: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly permissions: { readonly organization: ["update"] }
    }
  }) => Promise<{ readonly success: boolean }>
  readonly updateOrganization: (input: {
    readonly headers: Headers
    readonly body: {
      readonly organizationId: string
      readonly data: ProfileMutation
    }
  }) => Promise<Organization | null>
}

type ReadSession = (headers: Headers) => Promise<{
  readonly session: { readonly userId: string }
  readonly user: { readonly id: string }
} | null>

export function hasOrganizationProfileMethods(
  api: object
): api is ProfileMethods {
  return (
    "listOrganizations" in api &&
    typeof api.listOrganizations === "function" &&
    "hasPermission" in api &&
    typeof api.hasPermission === "function" &&
    "updateOrganization" in api &&
    typeof api.updateOrganization === "function"
  )
}

export type OrganizationLogoFormat = OrganizationLogoExtension

const maxRequestBytes = maxOrganizationLogoLength + 2048
const logoPattern =
  /^data:(image\/(?:png|webp|jpeg|gif));base64,([A-Za-z0-9+/]+={0,2})$/u

async function normalizeRaster(
  logo: string,
  format: OrganizationLogoFormat
): Promise<string | null> {
  if (logo.length > maxOrganizationLogoLength) return null
  const match = logoPattern.exec(logo)
  const mediaType = match?.[1]
  const encoded = match?.[2]
  if (!encoded || !mediaType) return null
  const bytes = Buffer.from(encoded, "base64")
  if (bytes.toString("base64") !== encoded) return null

  const signature = bytes.subarray(0, 12).toString("hex")
  const matchesFormat =
    (mediaType === "image/png" && signature.startsWith("89504e470d0a1a0a")) ||
    (mediaType === "image/jpeg" && signature.startsWith("ffd8ff")) ||
    (mediaType === "image/gif" && /^47494638(?:37|39)61/u.test(signature)) ||
    (mediaType === "image/webp" && /^52494646.{8}57454250$/u.test(signature))
  if (!matchesFormat) return null

  const { default: sharp } = await import("sharp")
  const limitInputPixels = 1024 * 1024
  try {
    const raster = sharp(bytes, { failOn: "warning", limitInputPixels })
    const {
      mediaType: decodedType,
      width,
      height,
      pages
    } = await raster.metadata()
    if (
      decodedType !== mediaType ||
      (pages ?? 1) !== 1 ||
      width <= 0 ||
      height <= 0 ||
      width * height > limitInputPixels
    )
      return null
    const outputFormat =
      format === "inherit"
        ? organizationLogoRasterForMediaType(decodedType)
        : format
    if (outputFormat === undefined) return null
    if (
      format === "inherit" &&
      !isStaticOrganizationLogo[outputFormat](
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      )
    )
      return null

    const side = Math.min(width, height, organizationLogoSide)
    const square = raster
      .resize(side, side, { fit: "cover", withoutEnlargement: true })
      .toColourspace("srgb")
    const encode = {
      png: () => square.png().toBuffer(),
      webp: () => square.webp({ lossless: true }).toBuffer(),
      jpg: () =>
        square
          .flatten({ background: "#000" })
          .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
          .toBuffer()
    }
    const output = await encode[outputFormat]()
    return storedOrganizationLogo(
      `data:${organizationLogoMediaTypes[outputFormat]};base64,${output.toString("base64")}`
    )
  } catch {
    return null
  }
}

async function readInput(request: Request): Promise<unknown> {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (!request.body || contentType !== "application/json") return undefined

  const reader = request.body.getReader()
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  const bytes = new Uint8Array(maxRequestBytes)
  let size = 0
  signal.addEventListener("abort", cancel, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const chunk = await reader.read()
      signal.throwIfAborted()
      if (chunk.done)
        return JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, size)
          )
        ) as unknown
      if (chunk.value.byteLength > bytes.length - size) return undefined
      bytes.set(chunk.value, size)
      size += chunk.value.byteLength
    }
  } catch {
    return undefined
  } finally {
    signal.removeEventListener("abort", cancel)
    cancel()
    reader.releaseLock()
  }
}

const isProfileSlug = (slug: string) =>
  slug.length <= 64 && slugPattern.test(slug)

async function parseMutation(
  input: unknown,
  format: OrganizationLogoFormat,
  billingCodePolicy: OrganizationBillingCodePolicy | undefined
): Promise<ProfileMutation | undefined> {
  if (!input || typeof input !== "object" || !("action" in input))
    return undefined
  const keyCount = Object.keys(input).length
  if (
    input.action === "update" &&
    "name" in input &&
    typeof input.name === "string"
  ) {
    const name = input.name.trim()
    if (!name || name.length > 100) return undefined

    const billingCode = parseOrganizationBillingCode(input, billingCodePolicy)
    if (billingCode === false) return undefined

    const hasSlug = "slug" in input
    const expectedKeys = 2 + Number(hasSlug) + Number(billingCode !== undefined)
    if (keyCount !== expectedKeys) return undefined
    const slug = hasSlug ? input.slug : undefined
    if (hasSlug && (typeof slug !== "string" || !isProfileSlug(slug)))
      return undefined

    return {
      name,
      ...(typeof slug === "string" && { slug }),
      ...(billingCode !== undefined && { billingCode })
    }
  }
  if (input.action === "logo" && keyCount === 2 && "logo" in input) {
    const { logo } = input
    if (logo === null) return { logo }
    if (typeof logo === "string") {
      const normalized = await normalizeRaster(logo, format)
      if (normalized !== null) return { logo: normalized }
    }
  }
  return undefined
}

function profileResponse(
  { id, name, slug, logo, billingCode }: Organization,
  canUpdate: boolean,
  billingCodePolicy: OrganizationBillingCodePolicy | undefined
) {
  return Response.json(
    {
      id,
      name,
      slug,
      logo: storedOrganizationLogo(logo),
      canUpdate,
      ...(billingCodePolicy && { billingCode: billingCode ?? null })
    },
    { headers: privateOrganizationHeaders }
  )
}

export function createFixtureOrganizationProfile({
  provider,
  readSession,
  organizationLogoFormat = "png",
  organizationBillingCode
}: {
  readonly provider: ProfileMethods
  readonly readSession: ReadSession
  readonly organizationLogoFormat?: OrganizationLogoFormat | undefined
  readonly organizationBillingCode?: OrganizationBillingCodePolicy | undefined
}) {
  return async (
    request: Request,
    checks: {
      readonly exact: boolean
      readonly sameSite: boolean
      readonly sessionHeaders: Headers
    }
  ) => {
    const { method } = request
    const path = new URL(request.url).pathname
    const organizationId = path.slice(organizationProfileApiPath.length + 1)
    if (
      !checks.exact ||
      !path.startsWith(`${organizationProfileApiPath}/`) ||
      !/^[\w-]{1,128}$/u.test(organizationId) ||
      (method !== "GET" && method !== "POST")
    ) {
      return organizationResponse(404, "NOT_FOUND")
    }
    if (!checks.sameSite) return organizationResponse(403, "FORBIDDEN")
    const headers = checks.sessionHeaders
    if (!headers.has("Cookie"))
      return organizationResponse(401, "UNAUTHENTICATED")
    try {
      const live = await readSession(headers)
      if (!live || live.session.userId !== live.user.id)
        return organizationResponse(401, "UNAUTHENTICATED")

      // The provider's single-organization read clears active selection on membership denial.
      const organization = (await provider.listOrganizations({ headers })).find(
        ({ id }) => id === organizationId
      )
      if (!organization) return organizationResponse(404, "NOT_FOUND")
      const { success: canUpdate } = await provider.hasPermission({
        headers,
        body: { organizationId, permissions: { organization: ["update"] } }
      })
      if (method === "GET") {
        return profileResponse(organization, canUpdate, organizationBillingCode)
      }
      if (!canUpdate) return organizationResponse(403, "FORBIDDEN")

      const data = await parseMutation(
        await readInput(request),
        organizationLogoFormat,
        organizationBillingCode
      )
      if (!data) return organizationResponse(400, "INVALID_INPUT")
      const updated = await provider.updateOrganization({
        headers,
        body: { organizationId, data }
      })
      if (
        updated?.id !== organizationId ||
        ("logo" in data
          ? (updated.logo ?? null) !== data.logo
          : updated.name !== data.name ||
            (data.slug !== undefined && updated.slug !== data.slug) ||
            (data.billingCode !== undefined &&
              updated.billingCode !== data.billingCode))
      )
        return organizationResponse(503, "UNAVAILABLE")
      return profileResponse(updated, canUpdate, organizationBillingCode)
    } catch (cause) {
      if (cause instanceof APIError) {
        if (cause.body?.code === "ORGANIZATION_SLUG_ALREADY_TAKEN")
          return organizationResponse(409, "SLUG_UNAVAILABLE")
        if (cause.body?.code === "USER_IS_NOT_A_MEMBER_OF_THE_ORGANIZATION")
          return organizationResponse(404, "NOT_FOUND")
        if (cause.status === "FORBIDDEN")
          return organizationResponse(403, "FORBIDDEN")
        if (cause.status === "UNAUTHORIZED")
          return organizationResponse(401, "UNAUTHENTICATED")
      }
      return organizationResponse(503, "UNAVAILABLE")
    }
  }
}
