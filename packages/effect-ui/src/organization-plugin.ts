import { localizeAuthPlugins } from "@better-auth-ui/core"
import {
  type OrganizationLocalization,
  type OrganizationPluginOptions as CoreOrganizationPluginOptions,
  organizationLocalization,
  organizationPlugin as coreOrganizationPlugin
} from "@better-auth-ui/core/plugins/organization"
import { Array, Option, Schema } from "effect"
import type { AuthSettings } from "./auth-layer"
import {
  resolveAcceptInvitationSegment,
  type OrganizationAuthViewPaths
} from "./auth-view-paths"

const organizationPluginId = "organization"

export const organizationAuthViewPaths = Object.freeze({
  acceptInvitation: resolveAcceptInvitationSegment()
})

export function resolveOrganizationAuthViewPaths(
  viewPaths?: OrganizationViewPaths
): OrganizationAuthViewPaths {
  return {
    acceptInvitation: resolveAcceptInvitationSegment(
      viewPaths?.auth?.acceptInvitation
    )
  }
}
const defaultSlugPrefix = "@"

const ViewPaths = Schema.Struct({
  auth: Schema.optionalKey(
    Schema.Struct({ acceptInvitation: Schema.optionalKey(Schema.String) })
  ),
  settings: Schema.optionalKey(
    Schema.Struct({ organizations: Schema.optionalKey(Schema.String) })
  ),
  organization: Schema.optionalKey(
    Schema.Struct({
      settings: Schema.optionalKey(Schema.String),
      people: Schema.optionalKey(Schema.String),
      roles: Schema.optionalKey(Schema.String)
    })
  )
})

type LogoExtension = "png" | "webp" | "jpg" | "inherit"

type OrganizationLogoResize<Extension extends LogoExtension> = (
  file: File,
  size: number,
  extension: Extension
) => Promise<File>

type LogoOptions = {
  readonly enabled?: boolean
  readonly size?: number
  readonly upload?: (file: File) => Promise<string>
  readonly delete?: (previousLogo: string) => Promise<void>
} & (
  | {
      readonly extension?: "png"
      readonly resize?: OrganizationLogoResize<"png">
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

function isLogoResize(
  input: unknown
): input is OrganizationLogoResize<LogoExtension> {
  return typeof input === "function"
}

function isLogoUpload(
  input: unknown
): input is NonNullable<LogoOptions["upload"]> {
  return typeof input === "function"
}

function isLogoDelete(
  input: unknown
): input is NonNullable<LogoOptions["delete"]> {
  return typeof input === "function"
}

function resolveLogoOptions(input: unknown): LogoOptions | undefined {
  if (typeof input !== "object" || input === null) return undefined

  const enabled =
    "enabled" in input && typeof input.enabled === "boolean"
      ? input.enabled
      : undefined
  const size =
    "size" in input &&
    typeof input.size === "number" &&
    globalThis.Number.isInteger(input.size) &&
    input.size > 0 &&
    input.size <= 256
      ? input.size
      : undefined
  const extension =
    "extension" in input &&
    (input.extension === "png" ||
      input.extension === "webp" ||
      input.extension === "jpg" ||
      input.extension === "inherit")
      ? input.extension
      : undefined
  const resize =
    "resize" in input && isLogoResize(input.resize) ? input.resize : undefined
  const upload =
    "upload" in input && isLogoUpload(input.upload) ? input.upload : undefined
  const remove =
    "delete" in input && isLogoDelete(input.delete) ? input.delete : undefined
  if (
    enabled === undefined &&
    size === undefined &&
    extension === undefined &&
    resize === undefined &&
    upload === undefined &&
    remove === undefined
  ) {
    return undefined
  }

  const settings = {
    ...(enabled === undefined ? {} : { enabled }),
    ...(size === undefined ? {} : { size }),
    ...(upload === undefined ? {} : { upload }),
    ...(remove === undefined ? {} : { delete: remove })
  }
  if (extension !== undefined && extension !== "png")
    return {
      ...settings,
      extension,
      ...(resize === undefined ? {} : { resize })
    }
  return {
    ...settings,
    ...(extension === undefined ? {} : { extension }),
    ...(resize === undefined ? {} : { resize })
  }
}

const StringRecord = Schema.Record(Schema.String, Schema.String)
const DynamicAccessControl = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  permissions: Schema.Record(
    Schema.String,
    Schema.Struct({
      label: Schema.optionalKey(Schema.String),
      actions: StringRecord
    })
  )
})

function resolveDynamicAccessControl(input: unknown) {
  if (!Schema.is(DynamicAccessControl)(input)) return undefined
  return coreOrganizationPlugin({ dynamicAccessControl: input })
    .dynamicAccessControl
}

const PresentationOverrides = Schema.Struct({
  localization: Schema.optionalKey(StringRecord),
  roles: Schema.optionalKey(StringRecord),
  additionalRoles: Schema.optionalKey(StringRecord)
})

type PresentationOptions = {
  readonly localization?: Readonly<Partial<OrganizationLocalization>>
  readonly roles?: Readonly<globalThis.Record<string, string>>
  readonly additionalRoles?: Readonly<globalThis.Record<string, string>>
}

export type OrganizationPresentation = {
  readonly localization: Readonly<OrganizationLocalization>
  readonly roles: Readonly<globalThis.Record<string, string>>
}

// Keep this contract in sync with the separately installable organization plugin.
const BillingCodeField = Schema.Struct({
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

function resolveOrganizationModelFields(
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

export type OrganizationPluginOptions = PresentationOptions &
  OrganizationModelFieldOptions & {
    /** Permission editor labels only; Better Auth authorizes role operations independently. */
    readonly dynamicAccessControl?: NonNullable<
      CoreOrganizationPluginOptions["dynamicAccessControl"]
    >
    readonly checkSlug?: boolean
    readonly hideSlug?: boolean
    readonly logo?: LogoOptions
    readonly slug?: string | null
    readonly slugPrefix?: string
    readonly viewPaths?: OrganizationViewPaths
  }

export type OrganizationViewPaths = typeof ViewPaths.Type

export type OrganizationOptions = {
  readonly modelFields?: OrganizationModelFields
  readonly dynamicAccessControl?: NonNullable<
    ReturnType<typeof resolveDynamicAccessControl>
  >
  readonly checkSlug?: boolean
  readonly hideSlug?: boolean
  readonly logo?: LogoOptions
  readonly slug: string | null
  readonly slugPrefix: string
  readonly viewPaths?: OrganizationViewPaths
}

type ConfiguredOrganizationPlugin = OrganizationOptions & {
  readonly id: "organization"
  readonly authViewPaths: OrganizationAuthViewPaths
  readonly organizationPresentation?: PresentationOptions
}

type PngLogoOptions = Extract<LogoOptions, { readonly extension?: "png" }>

// Keep contextual typing for callback methods when callers omit the extension.
export function organizationPlugin(
  options?: Omit<OrganizationPluginOptions, "logo"> & {
    readonly logo?: PngLogoOptions
  }
): Omit<ConfiguredOrganizationPlugin, "logo"> & {
  readonly logo?: PngLogoOptions
}
export function organizationPlugin(
  options?: OrganizationPluginOptions
): ConfiguredOrganizationPlugin
export function organizationPlugin({
  slug,
  slugPrefix,
  checkSlug,
  hideSlug,
  logo: inputLogo,
  dynamicAccessControl: inputDynamicAccessControl,
  viewPaths,
  localization,
  roles,
  additionalRoles,
  modelFields: inputModelFields,
  additionalFields
}: OrganizationPluginOptions = {}): ConfiguredOrganizationPlugin {
  const dynamicAccessControl = resolveDynamicAccessControl(
    inputDynamicAccessControl
  )
  const logo = resolveLogoOptions(inputLogo)
  const modelFields = resolveOrganizationModelFields({
    modelFields: inputModelFields,
    additionalFields
  })

  return {
    id: organizationPluginId,
    ...(dynamicAccessControl === undefined ? {} : { dynamicAccessControl }),
    slug: slug ?? null,
    slugPrefix: slugPrefix ?? defaultSlugPrefix,
    authViewPaths: resolveOrganizationAuthViewPaths(viewPaths),
    ...(checkSlug === undefined ? {} : { checkSlug }),
    ...(hideSlug === undefined ? {} : { hideSlug }),
    ...(logo === undefined ? {} : { logo }),
    ...(modelFields === undefined ? {} : { modelFields }),
    ...(viewPaths === undefined ? {} : { viewPaths }),
    ...(localization !== undefined ||
    roles !== undefined ||
    additionalRoles !== undefined
      ? {
          organizationPresentation: {
            ...(localization === undefined ? {} : { localization }),
            ...(roles === undefined ? {} : { roles }),
            ...(additionalRoles === undefined ? {} : { additionalRoles })
          }
        }
      : {})
  }
}

export function readOrganizationOptions(settings: {
  readonly plugins: readonly { readonly id: string }[]
}): OrganizationOptions {
  const plugin = Option.getOrUndefined(
    Array.findFirst(settings.plugins, ({ id }) => id === organizationPluginId)
  )
  const checkSlug =
    plugin && "checkSlug" in plugin ? plugin.checkSlug : undefined
  const hideSlug = plugin && "hideSlug" in plugin ? plugin.hideSlug : undefined
  const logo =
    plugin && "logo" in plugin ? resolveLogoOptions(plugin.logo) : undefined
  const slug = plugin && "slug" in plugin ? plugin.slug : undefined
  const slugPrefix =
    plugin && "slugPrefix" in plugin ? plugin.slugPrefix : undefined
  const modelFields = resolveOrganizationModelFields(plugin)
  const dynamicAccessControl =
    plugin && "dynamicAccessControl" in plugin
      ? resolveDynamicAccessControl(plugin.dynamicAccessControl)
      : undefined

  return {
    ...(dynamicAccessControl === undefined ? {} : { dynamicAccessControl }),
    slug: typeof slug === "string" ? slug : null,
    slugPrefix: typeof slugPrefix === "string" ? slugPrefix : defaultSlugPrefix,
    ...(typeof checkSlug === "boolean" ? { checkSlug } : {}),
    ...(typeof hideSlug === "boolean" ? { hideSlug } : {}),
    ...(logo === undefined ? {} : { logo }),
    ...(modelFields === undefined ? {} : { modelFields }),
    ...(plugin && "viewPaths" in plugin
      ? { viewPaths: Schema.decodeUnknownSync(ViewPaths)(plugin.viewPaths) }
      : {})
  }
}

/** Shared mount props for AcceptInvitation and UserInvitations. */
export function readOrganizationPresentation({
  locale,
  plugins
}: Pick<
  AuthSettings["Service"],
  "locale" | "plugins"
>): OrganizationPresentation {
  const plugin = Option.getOrUndefined(
    Array.findFirst(plugins, ({ id }) => id === organizationPluginId)
  )
  const overrides =
    plugin && "organizationPresentation" in plugin
      ? Schema.decodeUnknownSync(PresentationOverrides)(
          plugin.organizationPresentation
        )
      : undefined

  // Both Effect factories carry overrides; Core owns locale precedence and role defaults.
  const configured = coreOrganizationPlugin(overrides)
  const [localized] = localizeAuthPlugins([configured], locale)

  return {
    localization: {
      ...organizationLocalization,
      ...Schema.decodeUnknownSync(StringRecord)(localized?.localization ?? {})
    },
    roles: Schema.decodeUnknownSync(StringRecord)(
      localized && "roles" in localized ? localized.roles : configured.roles
    )
  }
}
