import { APIError } from "better-auth/api"
import { Array } from "effect"
import {
  defaultOrganizationSlugPrefix,
  jpegLogoSide,
  slugPattern,
  resolveOrganizationDynamicAccessControl,
  resolveOrganizationModelFields,
  type OrganizationPluginOptions,
  type OrganizationRoute,
  type resolveOrganizationRoutes
} from "../src/organization-route-config.ts"

import {
  parseOrganizationBillingCode,
  type OrganizationBillingCodeInput,
  type OrganizationBillingCodePolicy
} from "./organization-billing-code.ts"
import {
  creationEligibility,
  providerCreationDenial,
  type resolveOrganizationCreationPolicy
} from "./organization-creation-policy.ts"

export { slugPattern }

export const organizationSettingsApiPath = "/api/auth/organization-settings"
export const privateOrganizationHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer"
}

type Organization = {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly logo?: string | null | undefined
}

type OrganizationSession = {
  readonly session: {
    readonly userId: string
    readonly activeOrganizationId?: string | null | undefined
  }
  readonly user: {
    readonly emailVerified?: boolean
    readonly id: string
    readonly name: string
    readonly email: string
  }
}

type CreateInput = {
  readonly name: string
  readonly slug: string
} & OrganizationBillingCodeInput

type OrganizationProvider = {
  readonly readSession: (
    headers: Headers
  ) => Promise<OrganizationSession | null>
  readonly list: (headers: Headers) => Promise<readonly Organization[]>
  readonly create: (headers: Headers, input: CreateInput) => Promise<unknown>
  readonly activate: (
    headers: Headers,
    organizationId: string
  ) => Promise<unknown>
}

type OrganizationMethods = {
  readonly listOrganizations: (input: {
    readonly headers: Headers
  }) => Promise<readonly Organization[]>
  readonly createOrganization: (input: {
    readonly headers: Headers
    readonly body: CreateInput
  }) => Promise<unknown>
  readonly setActiveOrganization: (input: {
    readonly headers: Headers
    readonly body: { readonly organizationId: string }
  }) => Promise<unknown>
}

export function hasOrganizationMethods(
  api: object
): api is OrganizationMethods {
  return (
    "listOrganizations" in api &&
    typeof api.listOrganizations === "function" &&
    "createOrganization" in api &&
    typeof api.createOrganization === "function" &&
    "setActiveOrganization" in api &&
    typeof api.setActiveOrganization === "function"
  )
}

type Command =
  | ({ readonly action: "create" } & CreateInput)
  | { readonly action: "switch"; readonly organizationId: string }

export const isOrganizationApiPath = (path: string) =>
  path === organizationSettingsApiPath ||
  path.startsWith(`${organizationSettingsApiPath}/`)

export const unavailableOrganizationRoute = () =>
  new Response(null, { status: 404, headers: privateOrganizationHeaders })

export function markOrganizationsEnabled(
  html: string,
  options: OrganizationPluginOptions
) {
  const {
    checkSlug,
    hideSlug,
    logo,
    slugPrefix,
    viewPaths,
    rolesEnabled,
    teamsEnabled
  } = options
  const modelFields = resolveOrganizationModelFields(options)
  const encoded = encodeURIComponent(
    JSON.stringify({
      checkSlug,
      dynamicAccessControl: resolveOrganizationDynamicAccessControl(
        options.dynamicAccessControl
      ),
      hideSlug,
      logo,
      slugPrefix,
      viewPaths,
      rolesEnabled,
      teamsEnabled,
      modelFields
    })
  )
  return html.replace(
    '<main id="app"',
    () =>
      `<main id="app" data-organization-settings="true" data-organization-options="${encoded}"`
  )
}

function parseCommand(
  input: unknown,
  billingCodePolicy: OrganizationBillingCodePolicy | undefined
): Command | undefined {
  if (
    !input ||
    typeof input !== "object" ||
    globalThis.Array.isArray(input) ||
    !("action" in input)
  ) {
    return undefined
  }
  const keys = Object.keys(input).length
  if (
    input.action === "create" &&
    "name" in input &&
    "slug" in input &&
    typeof input.name === "string" &&
    typeof input.slug === "string"
  ) {
    const billingCode = parseOrganizationBillingCode(input, billingCodePolicy)
    if (billingCode === false || keys !== (billingCode === undefined ? 3 : 4)) {
      return undefined
    }

    const name = input.name.trim()
    if (
      name.length > 0 &&
      name.length <= 100 &&
      input.slug.length <= 64 &&
      slugPattern.test(input.slug)
    ) {
      return {
        action: input.action,
        name,
        slug: input.slug,
        ...(billingCode !== undefined && { billingCode })
      }
    }
  }
  if (
    input.action === "switch" &&
    keys === 2 &&
    "organizationId" in input &&
    typeof input.organizationId === "string" &&
    /^[\w-]{1,128}$/u.test(input.organizationId)
  ) {
    return { action: input.action, organizationId: input.organizationId }
  }
  return undefined
}

async function readCommand(
  request: Request,
  billingCodePolicy: OrganizationBillingCodePolicy | undefined
) {
  const contentType = request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase()
  if (!request.body || contentType !== "application/json") {
    return undefined
  }
  const reader = request.body.getReader()
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(2000)])
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal.addEventListener("abort", cancel, { once: true })
  const bytes = new Uint8Array(2048)
  let size = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const part = await reader.read()
      signal.throwIfAborted()
      if (part.done) break
      if (part.value.length > bytes.length - size) return undefined
      bytes.set(part.value, size)
      size += part.value.length
    }
    const input: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size))
    )
    return parseCommand(input, billingCodePolicy)
  } catch {
    return undefined
  } finally {
    signal.removeEventListener("abort", cancel)
    cancel()
    reader.releaseLock()
    bytes.fill(0)
  }
}

export function organizationResponse(status: number, code: string) {
  return Response.json(
    { code },
    { status, headers: privateOrganizationHeaders }
  )
}

const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

export const maxOrganizationLogoLength = 420_000
export const organizationLogoSide = 256

function isStoredLosslessWebp(encoded: string) {
  const header = Buffer.from(encoded.slice(0, 36), "base64")
  if (
    header.length < 25 ||
    encoded.length % 4 !== 0 ||
    header.toString("latin1", 0, 4) !== "RIFF" ||
    header.toString("latin1", 8, 16) !== "WEBPVP8L" ||
    header[20] !== 0x2f
  ) {
    return false
  }
  const padding = encoded.endsWith("==") ? 2 : Number(encoded.endsWith("="))
  const size = (encoded.length / 4) * 3 - padding
  const chunkSize = header.readUInt32LE(16)
  if (
    chunkSize <= 5 ||
    header.readUInt32LE(4) + 8 !== size ||
    20 + chunkSize + (chunkSize % 2) !== size
  ) {
    return false
  }
  // VP8L packs the two dimensions minus one, an alpha flag, and a version.
  const packed = header.readUInt32LE(21)
  const dimensionRange = 2 ** 14
  const width = (packed % dimensionRange) + 1
  const height = (Math.floor(packed / dimensionRange) % dimensionRange) + 1
  return packed < 2 ** 29 && width === height && width <= organizationLogoSide
}

export function storedOrganizationLogo(logo: string | null | undefined) {
  if (!logo || logo.length > maxOrganizationLogoLength) return null
  const match =
    /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/u.exec(logo)
  const format = match?.[1]
  const encoded = match?.[2]
  if (!encoded) return null
  // Writes decode and re-encode pixels. Reads only check the stored envelope.
  if (format === "webp") return isStoredLosslessWebp(encoded) ? logo : null
  if (format === "jpeg") {
    const bytes = Buffer.from(encoded, "base64")
    if (bytes.toString("base64") !== encoded) return null
    const side = jpegLogoSide(
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    )
    return side !== undefined && side > 0 && side <= organizationLogoSide
      ? logo
      : null
  }
  const header = Buffer.from(encoded.slice(0, 32), "base64")
  if (
    header.length !== 24 ||
    header.subarray(0, 16).toString("hex") !==
      "89504e470d0a1a0a0000000d49484452"
  ) {
    return null
  }
  const width = header.readUInt32BE(16)
  return width > 0 &&
    width <= organizationLogoSide &&
    header.readUInt32BE(20) === width
    ? logo
    : null
}

const organizationIdentity = ({ id, name, slug, logo }: Organization) => {
  const safeLogo = storedOrganizationLogo(logo)
  return { id, name, slug, ...(safeLogo === null ? {} : { logo: safeLogo }) }
}

export function createFixtureOrganizationSettings({
  provider,
  renderDocument,
  routes,
  creationPolicy,
  organizationBillingCode,
  organizationMemberPageSize,
  hideSlug = false,
  slugPrefix = defaultOrganizationSlugPrefix
}: {
  readonly provider: OrganizationProvider
  readonly routes: ReturnType<typeof resolveOrganizationRoutes>
  readonly creationPolicy?:
    | ReturnType<typeof resolveOrganizationCreationPolicy>
    | undefined
  readonly organizationBillingCode?: OrganizationBillingCodePolicy | undefined
  readonly hideSlug?: boolean
  readonly slugPrefix?: string
  readonly organizationMemberPageSize?: number
  readonly renderDocument: (
    path: string,
    user: OrganizationSession["user"]
  ) => Promise<string>
}) {
  const readSession = async (headers: Headers) => {
    if (!headers.has("Cookie")) return null
    const live = await provider.readSession(headers)
    return live && live.session.userId === live.user.id ? live : null
  }
  const list = async (headers: Headers) => {
    const organizations = Array.map(
      await provider.list(headers),
      organizationIdentity
    )
    return organizations.sort((a, b) => a.slug.localeCompare(b.slug))
  }
  return {
    api: async (
      request: Request,
      checks: {
        readonly exact: boolean
        readonly sameSite: boolean
        readonly sessionHeaders: Headers
      }
    ) => {
      const { method } = request
      if (!checks.exact || (method !== "GET" && method !== "POST")) {
        return organizationResponse(404, "NOT_FOUND")
      }
      if (!checks.sameSite) {
        return organizationResponse(403, "FORBIDDEN")
      }
      const headers = checks.sessionHeaders
      try {
        let live = await readSession(headers)
        if (!live) return organizationResponse(401, "UNAUTHENTICATED")
        if (method === "POST") {
          const input = await readCommand(request, organizationBillingCode)
          if (!input) return organizationResponse(400, "INVALID_INPUT")
          if (input.action === "switch") {
            // The provider can clear the active organization when a switch is denied.
            if (
              !(await list(headers)).some(
                ({ id }) => id === input.organizationId
              )
            ) {
              return organizationResponse(404, "NOT_FOUND")
            }
            await provider.activate(headers, input.organizationId)
          } else {
            try {
              await provider.create(headers, {
                name: input.name,
                slug: input.slug,
                ...(input.billingCode !== undefined && {
                  billingCode: input.billingCode
                })
              })
            } catch (cause) {
              const code = providerCreationDenial(cause)
              if (code !== undefined) return organizationResponse(403, code)
              throw cause
            }
          }
          live = await readSession(headers)
          if (!live) return organizationResponse(401, "UNAUTHENTICATED")
        }
        const organizations = await list(headers)
        const active = live.session.activeOrganizationId
        return Response.json(
          {
            organizations,
            activeOrganizationId: organizations.some(({ id }) => id === active)
              ? active
              : null,
            ...(creationPolicy && {
              creationEligibility: creationEligibility(
                creationPolicy,
                organizations.length
              )
            })
          },
          { headers: privateOrganizationHeaders }
        )
      } catch (cause) {
        if (cause instanceof APIError) {
          if (cause.body?.code === "ORGANIZATION_ALREADY_EXISTS") {
            return organizationResponse(409, "SLUG_UNAVAILABLE")
          }
          if (cause.status === "UNAUTHORIZED") {
            return organizationResponse(401, "UNAUTHENTICATED")
          }
        }
        return organizationResponse(503, "UNAVAILABLE")
      }
    },
    page: async (
      path: string,
      checks: {
        readonly route: OrganizationRoute | undefined
        readonly admitted: boolean
        readonly sessionHeaders: Headers
      }
    ) => {
      const { route } = checks
      if (!checks.admitted || !route) {
        return unavailableOrganizationRoute()
      }
      try {
        const live = await readSession(checks.sessionHeaders)
        if (!live) {
          return new Response(null, {
            status: 303,
            headers: {
              ...privateOrganizationHeaders,
              Location: "/auth/sign-in"
            }
          })
        }
        const index = () => renderDocument(path, live.user)
        let html: string
        if (route.page !== "organizations") {
          const selected = (await list(checks.sessionHeaders)).find(
            (organization) => organization.slug === route.slug
          )
          if (!selected) return unavailableOrganizationRoute()
          const encoded = encodeURIComponent(
            JSON.stringify({
              ...selected,
              ...(route.page === "people" &&
                organizationMemberPageSize !== undefined && {
                  organizationMemberPageSize
                })
            })
          )
          const slugSubtitle = hideSlug
            ? ""
            : `<p>${escapeHtml(slugPrefix + selected.slug)}</p>`
          html = (await index()).replace(
            /<main id="app"([^>]*)><\/main>/u,
            (_, attributes: string) =>
              `<main id="app" data-organization-context="${encoded}"${attributes}><section><h1>${escapeHtml(selected.name)}</h1>${slugSubtitle}<a href="${routes.organizationsHref}">Organizations</a></section></main>`
          )
        } else {
          html = await index()
        }
        return new Response(html, {
          headers: {
            ...privateOrganizationHeaders,
            "Content-Type": "text/html; charset=utf-8"
          }
        })
      } catch {
        return new Response(null, {
          status: 503,
          headers: privateOrganizationHeaders
        })
      }
    }
  }
}
