import { Array, Option, Schema } from "effect"

export const defaultOrganizationSlugPrefix = "@"
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

// Segments of the base auth views implemented by the example. Some are fixture-only.
export const baseAuthViewPaths = {
  signIn: "sign-in",
  signUp: "sign-up",
  signOut: "sign-out",
  redirect: "redirect",
  verifyEmail: "verify-email",
  verifyEmailLink: "verify-email-link",
  passwordRecoveryOtp: "password-recovery-otp",
  twoFactor: "two-factor"
} as const

export type OrganizationAuthViewPaths = { readonly acceptInvitation: string }

export const organizationAuthViewPaths = Object.freeze({
  acceptInvitation: "accept-invitation"
})

export type OrganizationViewPaths = {
  readonly auth?: { readonly acceptInvitation?: string }
  readonly settings?: { readonly organizations?: string }
  readonly organization?: {
    readonly settings?: string
    readonly people?: string
    readonly roles?: string
  }
}

export const organizationLogoMediaTypes = {
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg"
} as const

export type OrganizationLogoRaster = keyof typeof organizationLogoMediaTypes
export type OrganizationLogoExtension = OrganizationLogoRaster | "inherit"

export function organizationLogoRasterForMediaType(
  mediaType: string
): OrganizationLogoRaster | undefined {
  if (mediaType === organizationLogoMediaTypes.png) return "png"
  if (mediaType === organizationLogoMediaTypes.jpg) return "jpg"
  if (mediaType === organizationLogoMediaTypes.webp) return "webp"
  return undefined
}

type LogoDimensions = {
  readonly enabled?: boolean
  readonly size?: number
}

type OrganizationLogoSettings = LogoDimensions &
  (
    | { readonly extension?: "png" }
    | { readonly extension: "webp" | "jpg" | "inherit" }
  )

export type OrganizationLogoResize<
  Extension extends OrganizationLogoExtension = "png"
> = (file: File, size: number, extension: Extension) => Promise<File>

export type OrganizationLogoUpload = (file: File) => Promise<string>
export type OrganizationLogoDelete = (previousLogo: string) => Promise<void>

export type OrganizationLogoOptions = LogoDimensions & {
  readonly upload?: OrganizationLogoUpload
  readonly delete?: OrganizationLogoDelete
} & (
    | {
        readonly extension?: "png"
        readonly resize?: OrganizationLogoResize
      }
    | {
        readonly extension: "webp"
        readonly resize?: OrganizationLogoResize<"webp">
      }
    | {
        readonly extension: "jpg"
        readonly resize?: OrganizationLogoResize<"jpg">
      }
    | {
        readonly extension: "inherit"
        readonly resize?: OrganizationLogoResize<"inherit">
      }
  )

export function isOrganizationLogoResize<
  Extension extends OrganizationLogoExtension
>(input: unknown): input is OrganizationLogoResize<Extension> {
  return typeof input === "function"
}

export function isOrganizationLogoUpload(
  input: unknown
): input is OrganizationLogoUpload {
  return typeof input === "function"
}

export function isOrganizationLogoDelete(
  input: unknown
): input is OrganizationLogoDelete {
  return typeof input === "function"
}

export const maxOrganizationLogoSize = 256

// Read the frame bounds before decoding; this is not a pixel integrity check.
export function jpegLogoSide(bytes: DataView): number | undefined {
  const end = bytes.byteLength - 2
  if (
    end < 4 ||
    bytes.getUint16(0) !== 0xff_d8 ||
    bytes.getUint16(end) !== 0xff_d9
  )
    return undefined
  let offset = 2
  while (offset < end && bytes.getUint8(offset++) === 0xff) {
    while (offset < end && bytes.getUint8(offset) === 0xff) offset++
    if (offset + 3 > end) return undefined
    const marker = bytes.getUint8(offset++)
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xda)) return undefined
    const length = bytes.getUint16(offset)
    if (length < 2 || offset + length > end) return undefined
    // SOF markers carry dimensions; DHT, JPG and DAC do not.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (length < 11 || length !== 8 + 3 * bytes.getUint8(offset + 7))
        return undefined
      const height = bytes.getUint16(offset + 3)
      const width = bytes.getUint16(offset + 5)
      return width === height ? width : undefined
    }
    offset += length
  }
  return undefined
}

function isStaticPngLogo(bytes: DataView): boolean {
  let offset = 8
  let hasImage = false
  while (offset + 12 <= bytes.byteLength) {
    const length = bytes.getUint32(offset)
    const kind = bytes.getUint32(offset + 4)
    const next = offset + 12 + length
    if (next > bytes.byteLength) return false
    if (offset === 8 && (kind !== 0x49_48_44_52 || length !== 13)) return false
    // APNG's animation control, frame control and frame data chunks.
    if (
      kind === 0x61_63_54_4c ||
      kind === 0x66_63_54_4c ||
      kind === 0x66_64_41_54
    )
      return false
    if (kind === 0x49_44_41_54) hasImage = true
    if (kind === 0x49_45_4e_44)
      return hasImage && length === 0 && next === bytes.byteLength
    offset = next
  }
  return false
}

function isStaticWebpLogo(bytes: DataView): boolean {
  if (
    bytes.byteLength < 12 ||
    bytes.getUint32(4, true) + 8 !== bytes.byteLength
  )
    return false
  let offset = 12
  let hasFrame = false
  while (offset + 8 <= bytes.byteLength) {
    const kind = bytes.getUint32(offset)
    const length = bytes.getUint32(offset + 4, true)
    const payload = offset + 8
    const next = payload + length + (length % 2)
    if (next > bytes.byteLength) return false
    if (kind === 0x41_4e_49_4d || kind === 0x41_4e_4d_46) return false
    if (
      kind === 0x56_50_38_58 &&
      (offset !== 12 || length !== 10 || bytes.getUint8(payload) % 4 >= 2)
    )
      return false
    if (kind === 0x56_50_38_20 || kind === 0x56_50_38_4c) {
      if (hasFrame) return false
      hasFrame = true
    }
    offset = next
  }
  return hasFrame && offset === bytes.byteLength
}

function isStaticJpegLogo(bytes: DataView): boolean {
  let offset = 2
  let inScan = false
  let hasScan = false
  while (offset + 1 < bytes.byteLength) {
    const lead = bytes.getUint8(offset++)
    if (lead !== 0xff) {
      if (inScan) continue
      return false
    }
    while (offset < bytes.byteLength && bytes.getUint8(offset) === 0xff)
      offset++
    if (offset >= bytes.byteLength) return false
    const marker = bytes.getUint8(offset++)
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue
    if (marker === 0xd9) return hasScan && offset === bytes.byteLength
    if (
      marker <= 0x01 ||
      (marker >= 0xd0 && marker <= 0xd8) ||
      offset + 2 > bytes.byteLength
    )
      return false
    const length = bytes.getUint16(offset)
    if (length < 2 || offset + length > bytes.byteLength) return false
    if (
      marker === 0xe2 &&
      length >= 6 &&
      bytes.getUint32(offset + 2) === 0x4d_50_46_00
    )
      return false // MPF can carry multiple pictures.
    inScan = marker === 0xda
    hasScan ||= inScan
    offset += length
  }
  return false
}

// The caller has already checked the signature. The decoder must still validate pixels.
export const isStaticOrganizationLogo: Readonly<
  Record<OrganizationLogoRaster, (bytes: DataView) => boolean>
> = { png: isStaticPngLogo, jpg: isStaticJpegLogo, webp: isStaticWebpLogo }

export function resolveOrganizationLogoSize(size: unknown): number | undefined {
  return typeof size === "number" &&
    globalThis.Number.isInteger(size) &&
    size > 0 &&
    size <= maxOrganizationLogoSize
    ? size
    : undefined
}

function resolveOrganizationLogoSettings(
  input: unknown
): OrganizationLogoSettings | undefined {
  if (typeof input !== "object" || input === null) return undefined

  const enabled =
    "enabled" in input && typeof input.enabled === "boolean"
      ? input.enabled
      : undefined
  const size = resolveOrganizationLogoSize(
    "size" in input ? input.size : undefined
  )
  const extension =
    "extension" in input &&
    (input.extension === "png" ||
      input.extension === "webp" ||
      input.extension === "jpg" ||
      input.extension === "inherit")
      ? input.extension
      : undefined
  if (enabled === undefined && size === undefined && extension === undefined)
    return undefined

  const dimensions = {
    ...(enabled === undefined ? {} : { enabled }),
    ...(size === undefined ? {} : { size })
  }
  return { ...dimensions, ...(extension === undefined ? {} : { extension }) }
}

export function resolveOrganizationLogoOptions(
  input: unknown
): OrganizationLogoOptions | undefined {
  if (typeof input !== "object" || input === null) return undefined

  const settings = resolveOrganizationLogoSettings(input)
  const upload =
    "upload" in input && isOrganizationLogoUpload(input.upload)
      ? input.upload
      : undefined
  const remove =
    "delete" in input && isOrganizationLogoDelete(input.delete)
      ? input.delete
      : undefined
  const callbacks = {
    ...(upload === undefined ? {} : { upload }),
    ...(remove === undefined ? {} : { delete: remove })
  }
  if (
    "resize" in input &&
    isOrganizationLogoResize<OrganizationLogoExtension>(input.resize)
  ) {
    const { extension, ...otherSettings } = settings ?? {}
    if (extension !== undefined && extension !== "png")
      return { ...otherSettings, ...callbacks, extension, resize: input.resize }
    return {
      ...otherSettings,
      ...callbacks,
      ...(extension === undefined ? {} : { extension }),
      resize: input.resize
    }
  }
  if (settings === undefined && upload === undefined && remove === undefined)
    return undefined
  return { ...settings, ...callbacks }
}

// Keep this contract in sync with the SDK organization plugin.
export const BillingCodeField = Schema.Struct({
  name: Schema.Literal("billingCode"),
  type: Schema.Literal("string"),
  label: Schema.String,
  defaultValue: Schema.optionalKey(Schema.NullOr(Schema.String)),
  readOnly: Schema.optionalKey(Schema.Boolean)
})
const decodeBillingCodeField = Schema.decodeUnknownResult(BillingCodeField)

type OrganizationModelFields = {
  readonly organization: readonly (typeof BillingCodeField.Type)[]
}

type OrganizationModelFieldOptions = {
  readonly modelFields?: Partial<OrganizationModelFields>
  readonly additionalFields?: readonly (typeof BillingCodeField.Type)[]
}

export function resolveOrganizationModelFields(
  input: unknown
): OrganizationModelFields | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const modelFields = "modelFields" in input ? input.modelFields : undefined
  const organization =
    typeof modelFields === "object" &&
    modelFields !== null &&
    "organization" in modelFields
      ? modelFields.organization
      : undefined
  const legacy =
    "additionalFields" in input ? input.additionalFields : undefined
  // Resolve precedence before decoding, so an explicit empty list never falls back.
  const fields = organization ?? legacy
  if (!globalThis.Array.isArray(fields)) return undefined
  return {
    organization: Array.filterMap(fields, (field) =>
      decodeBillingCodeField(field)
    )
  }
}

export const OrganizationDynamicAccessControlSchema = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  permissions: Schema.Record(
    Schema.String,
    Schema.Struct({
      label: Schema.optionalKey(Schema.String),
      actions: Schema.Record(Schema.String, Schema.String)
    })
  )
})

const decodeDynamicAccessControl = Schema.decodeUnknownOption(
  OrganizationDynamicAccessControlSchema
)

export function resolveOrganizationDynamicAccessControl(input: unknown) {
  const maybeOptions = decodeDynamicAccessControl(input)
  if (Option.isNone(maybeOptions)) return undefined
  const { enabled = true, permissions } = maybeOptions.value
  return { enabled, permissions }
}

export type OrganizationRouteOptions = {
  readonly dynamicAccessControl?: typeof OrganizationDynamicAccessControlSchema.Type
  readonly checkSlug?: boolean
  readonly hideSlug?: boolean
  readonly logo?: OrganizationLogoSettings
  readonly slugPrefix?: string
  readonly viewPaths?: OrganizationViewPaths
  readonly rolesEnabled?: true
  readonly teamsEnabled?: true
}

export type OrganizationPluginOptions = OrganizationRouteOptions &
  OrganizationModelFieldOptions & {
    readonly logo?: OrganizationLogoOptions
    readonly slug?: string | null
  }

export type OrganizationOptions = OrganizationRouteOptions & {
  readonly dynamicAccessControl?: NonNullable<
    ReturnType<typeof resolveOrganizationDynamicAccessControl>
  >
  readonly modelFields?: OrganizationModelFields
  readonly logo?: OrganizationLogoOptions
  readonly slug: string | null
  readonly slugPrefix: string
}

export function organizationPlugin(
  options: OrganizationRouteOptions &
    OrganizationModelFieldOptions & { readonly slug?: string | null } = {}
): OrganizationOptions & {
  readonly id: "organization"
  readonly authViewPaths: OrganizationAuthViewPaths
} {
  const logo = resolveOrganizationLogoSettings(options.logo)
  const modelFields = resolveOrganizationModelFields(options)
  const dynamicAccessControl = resolveOrganizationDynamicAccessControl(
    options.dynamicAccessControl
  )

  return {
    ...(dynamicAccessControl === undefined ? {} : { dynamicAccessControl }),
    id: "organization",
    slug: options.slug ?? null,
    slugPrefix: options.slugPrefix ?? defaultOrganizationSlugPrefix,
    authViewPaths: resolveOrganizationAuthViewPaths(options.viewPaths),
    ...(options.checkSlug === undefined
      ? {}
      : { checkSlug: options.checkSlug }),
    ...(options.hideSlug === undefined ? {} : { hideSlug: options.hideSlug }),
    ...(logo === undefined ? {} : { logo }),
    ...(modelFields === undefined ? {} : { modelFields }),
    ...(options.viewPaths === undefined ? {} : { viewPaths: options.viewPaths })
  }
}

export type OrganizationPage = "settings" | "people" | "roles" | "teams"

export type OrganizationRoute =
  | { readonly page: "organizations" }
  | { readonly page: OrganizationPage; readonly slug: string }

const defaultOrganizations = "organizations"
const defaultSettings = "settings"
const defaultPeople = "people"
const rolesSegment = "roles"
const teamsSegment = "teams"
const organizationBase = "/organization"
export const organizationsSettingsPath = `/settings/${defaultOrganizations}`

const safeSegment = (segment: string) =>
  segment.length <= 64 && slugPattern.test(segment)

function resolveAcceptInvitationSegment(
  segment: string = organizationAuthViewPaths.acceptInvitation
): string {
  if (
    segment.length > 64 ||
    slugPattern.exec(segment)?.[0] !== segment ||
    Object.values<string>(baseAuthViewPaths).includes(segment)
  ) {
    throw new Error("Invalid organization view paths")
  }
  return segment
}

export function resolveOrganizationAuthViewPaths(
  viewPaths?: OrganizationViewPaths
): OrganizationAuthViewPaths {
  return {
    acceptInvitation: resolveAcceptInvitationSegment(
      viewPaths?.auth?.acceptInvitation
    )
  }
}

export function resolveOrganizationRoutes({
  slugPrefix = defaultOrganizationSlugPrefix,
  viewPaths,
  rolesEnabled: legacyRolesEnabled,
  dynamicAccessControl,
  teamsEnabled,
  authViewPaths
}: OrganizationRouteOptions & {
  readonly authViewPaths?: OrganizationAuthViewPaths
} = {}) {
  const organizations =
    viewPaths?.settings?.organizations ?? defaultOrganizations
  const settings = viewPaths?.organization?.settings ?? defaultSettings
  const people = viewPaths?.organization?.people ?? defaultPeople
  const roles = viewPaths?.organization?.roles ?? rolesSegment
  const rolesEnabled =
    dynamicAccessControl === undefined
      ? legacyRolesEnabled === true
      : dynamicAccessControl.enabled !== false
  const acceptInvitation = resolveAcceptInvitationSegment(
    authViewPaths?.acceptInvitation ?? viewPaths?.auth?.acceptInvitation
  )
  // The settings defaults remain routable aliases. The auth view has no alias.
  if (
    ![organizations, settings, people, roles].every((segment) =>
      safeSegment(segment)
    ) ||
    organizations === "account" ||
    organizations === "security" ||
    settings === defaultPeople ||
    people === defaultSettings ||
    settings === people ||
    (rolesEnabled &&
      (settings === rolesSegment ||
        people === rolesSegment ||
        [settings, people, defaultSettings, defaultPeople].includes(roles) ||
        (teamsEnabled === true && roles === teamsSegment))) ||
    (teamsEnabled === true &&
      (settings === teamsSegment || people === teamsSegment))
  ) {
    throw new Error("Invalid organization view paths")
  }

  const organizationsHref = `/settings/${organizations}`
  const routeRoots = [
    ...new Set([organizationsSettingsPath, organizationsHref, organizationBase])
  ]
  const start = `${organizationBase}/${encodeURIComponent(slugPrefix).replaceAll("%40", "@")}`
  const tabs = { settings, people, roles, teams: teamsSegment }

  return {
    rolesEnabled,
    acceptInvitationHref: `/auth/${acceptInvitation}`,
    organizationsHref,
    routeRoots,
    ownsPath: (pathname: string) =>
      routeRoots.some(
        (root) => pathname === root || pathname.startsWith(`${root}/`)
      ),
    href: (slug: string, page: OrganizationPage) =>
      `${start}${encodeURIComponent(slug)}/${tabs[page]}`,
    read: (pathname: string): OrganizationRoute | undefined => {
      if (
        pathname === organizationsHref ||
        pathname === organizationsSettingsPath
      )
        return { page: "organizations" }
      if (!pathname.startsWith(start)) return undefined
      const [slug, segment, rest] = pathname.slice(start.length).split("/")
      if (!slug || !safeSegment(slug) || rest !== undefined) return undefined
      if (segment === settings || segment === defaultSettings)
        return { slug, page: "settings" }
      if (segment === people || segment === defaultPeople)
        return { slug, page: "people" }
      if (rolesEnabled && (segment === roles || segment === rolesSegment)) {
        return { slug, page: "roles" }
      }
      if (teamsEnabled === true && segment === teamsSegment) {
        return { slug, page: "teams" }
      }
      return undefined
    }
  }
}
