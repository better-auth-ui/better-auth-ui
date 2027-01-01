import { Effect, Option, Redacted, Schema, SchemaGetter } from "effect"
import { Command, UiSchema } from "effect/ui"
import {
  isOrganizationLogoDelete,
  isOrganizationLogoResize,
  isOrganizationLogoUpload,
  isStaticOrganizationLogo,
  jpegLogoSide,
  maxOrganizationLogoSize,
  organizationLogoMediaTypes,
  organizationLogoRasterForMediaType,
  resolveOrganizationLogoSize,
  type OrganizationLogoExtension,
  type OrganizationLogoOptions,
  type OrganizationLogoRaster
} from "../../../organization-route-config"
import { hasRasterSignature, maxOrganizationLogoLength } from "./logo-image"

export const logoMimeTypes = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]
export const privateLogoFile = Schema.Redacted(Schema.instanceOf(File))

function logoCallbackSchema<Callback extends object>(
  isCallback: (input: unknown) => input is Callback,
  message = "Logo callbacks are client-only"
) {
  const forbidden = SchemaGetter.forbidden<never, unknown>(() => message)
  const onlyInMemory = SchemaGetter.transformOptionalEffect<never, unknown>(
    (input, options) =>
      Option.isSome(input)
        ? SchemaGetter.run(forbidden, input, options)
        : Effect.succeed(Option.none())
  )
  return Schema.declare(isCallback, {
    toCodecJson: () =>
      Schema.link<Callback>()(Schema.optionalKey(Schema.Unknown), {
        decode: onlyInMemory,
        encode: onlyInMemory
      })
  })
}

function logoResizeSchema<Extension extends OrganizationLogoExtension>() {
  return logoCallbackSchema(
    isOrganizationLogoResize<Extension>,
    "Logo resize is client-only"
  )
}

const logoDelete = logoCallbackSchema(isOrganizationLogoDelete)
const logoCallbacks = {
  upload: Schema.optionalKey(logoCallbackSchema(isOrganizationLogoUpload)),
  delete: Schema.optionalKey(logoDelete)
}

const logoSettings = {
  enabled: Schema.optionalKey(Schema.Boolean),
  size: Schema.optionalKey(Schema.Number)
}
const pngSettings = {
  ...logoSettings,
  extension: Schema.optionalKey(Schema.Literal("png"))
}
const webpSettings = { ...logoSettings, extension: Schema.Literal("webp") }
const jpgSettings = { ...logoSettings, extension: Schema.Literal("jpg") }
const inheritSettings = {
  ...logoSettings,
  extension: Schema.Literal("inherit")
}

export const organizationLogoSettings = Schema.Union([
  Schema.Struct(pngSettings),
  Schema.Struct(webpSettings),
  Schema.Struct(jpgSettings),
  Schema.Struct(inheritSettings)
])

export const organizationLogoOptions = Schema.Union([
  Schema.Struct({
    ...pngSettings,
    ...logoCallbacks,
    resize: Schema.optionalKey(logoResizeSchema<"png">())
  }),
  Schema.Struct({
    ...webpSettings,
    ...logoCallbacks,
    resize: Schema.optionalKey(logoResizeSchema<"webp">())
  }),
  Schema.Struct({
    ...jpgSettings,
    ...logoCallbacks,
    resize: Schema.optionalKey(logoResizeSchema<"jpg">())
  }),
  Schema.Struct({
    ...inheritSettings,
    ...logoCallbacks,
    resize: Schema.optionalKey(logoResizeSchema<"inherit">())
  })
])

const inputLimit = 8 * 1024 * 1024

function readDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener(
      "load",
      () => {
        if (typeof reader.result === "string") resolve(reader.result)
        else reject(new Error("Logo could not be read"))
      },
      { once: true }
    )
    reader.addEventListener(
      "error",
      () => {
        reject(new Error("Logo could not be read"))
      },
      { once: true }
    )
    reader.readAsDataURL(file)
  })
}

function pngSide(bytes: DataView) {
  if (
    bytes.byteLength < 24 ||
    bytes.getUint32(8) !== 13 ||
    bytes.getUint32(12) !== 0x49_48_44_52 // IHDR
  )
    return undefined
  const side = bytes.getUint32(16)
  return bytes.getUint32(20) === side ? side : undefined
}

function webpSide(bytes: DataView) {
  if (bytes.getUint32(4, true) + 8 !== bytes.byteLength) return undefined
  let canvasSide: number | undefined
  let frameSide: number | undefined
  let chunk = 12
  while (chunk + 8 <= bytes.byteLength) {
    const kind = bytes.getUint32(chunk)
    const length = bytes.getUint32(chunk + 4, true)
    const payload = chunk + 8
    const nextChunk = payload + length + (length % 2)
    if (nextChunk > bytes.byteLength) return undefined

    if (kind === 0x56_50_38_58) {
      // VP8X, optional extended canvas
      if (chunk !== 12 || length !== 10 || bytes.getUint8(payload) % 4 >= 2)
        return undefined
      const width = (bytes.getUint32(payload + 4, true) % 2 ** 24) + 1
      const height = Math.floor(bytes.getUint32(payload + 6, true) / 256) + 1
      if (width !== height) return undefined
      canvasSide = width
    } else if (kind === 0x56_50_38_20) {
      // VP8, lossy frame
      if (length < 10 || frameSide !== undefined) return undefined
      const width = bytes.getUint16(payload + 6, true) % 2 ** 14
      const height = bytes.getUint16(payload + 8, true) % 2 ** 14
      if (width !== height) return undefined
      frameSide = width
    } else if (kind === 0x56_50_38_4c) {
      // VP8L, lossless frame
      if (length < 5 || frameSide !== undefined) return undefined
      const dimensions = bytes.getUint32(payload + 1, true)
      const width = (dimensions % 2 ** 14) + 1
      const height = (Math.floor(dimensions / 2 ** 14) % 2 ** 14) + 1
      if (width !== height) return undefined
      frameSide = width
    }
    chunk = nextChunk
  }
  if (
    chunk !== bytes.byteLength ||
    (canvasSide !== undefined && canvasSide !== frameSide)
  ) {
    return undefined
  }
  return frameSide
}

const logoSide = { png: pngSide, webp: webpSide, jpg: jpegLogoSide }

type LogoValidation = {
  readonly extension: OrganizationLogoRaster
  readonly maxSide: number
  readonly staticOnly: boolean
}

async function validateLogo(
  file: File,
  { extension, maxSide, staticOnly }: LogoValidation
) {
  const type = organizationLogoMediaTypes[extension]
  const prefix = `data:${type};base64,`
  if (
    !(file instanceof File) ||
    file.type !== type ||
    prefix.length + Math.ceil(file.size / 3) * 4 > maxOrganizationLogoLength
  )
    throw new Error("Unsupported resized logo")

  const content = await file.arrayBuffer()
  if (
    !hasRasterSignature(
      type,
      new Uint8Array(content, 0, Math.min(12, content.byteLength))
    )
  )
    throw new Error("Unsupported resized logo")

  // Bound dimensions before decoding a compressed callback result.
  const bytes = new DataView(content)
  const side = logoSide[extension](bytes)
  if (staticOnly && !isStaticOrganizationLogo[extension](bytes))
    throw new Error("Unsupported resized logo")
  if (side === undefined || side === 0 || side > maxSide)
    throw new Error("Logo cannot fit")

  const bitmap = await createImageBitmap(file)
  try {
    if (bitmap.width !== side || bitmap.height !== side)
      throw new Error("Logo cannot fit")
  } finally {
    bitmap.close()
  }
}

function uploadedLogoFile(
  value: unknown,
  extension: OrganizationLogoRaster
): File {
  const type = organizationLogoMediaTypes[extension]
  const prefix = `data:${type};base64,`
  if (
    typeof value !== "string" ||
    value.length > maxOrganizationLogoLength ||
    !value.startsWith(prefix)
  )
    throw new Error("Unsupported uploaded logo")
  const encoded = value.slice(prefix.length)
  const binary = atob(encoded)
  if (binary === "" || btoa(binary) !== encoded)
    throw new Error("Unsupported uploaded logo")
  return new File(
    [Uint8Array.from(binary, (character) => character.codePointAt(0) ?? 0)],
    `logo.${extension}`,
    { type }
  )
}

const afterColorTable = (offset: number, flags: number) =>
  flags < 128 ? offset : offset + 3 * 2 ** ((flags % 8) + 1)

function isStillGif(bytes: Uint8Array): boolean {
  // GIF block chains can contain markers in their payload; skip length-prefixed data.
  let offset = afterColorTable(13, bytes[10] ?? 0)
  let hasImage = false
  while (offset < bytes.length) {
    const kind = bytes[offset++]
    if (kind === 0x3b) return hasImage && offset === bytes.length
    if (kind === 0x2c) {
      if (hasImage || offset + 9 >= bytes.length) return false
      hasImage = true
      offset = afterColorTable(offset + 9, bytes[offset + 8] ?? 0) + 1
    } else if (kind === 0x21) {
      const label = bytes[offset++]
      if (label !== 0xf9 && label !== 0xfe && label !== 0xff) return false
    } else return false
    for (;;) {
      const length = bytes[offset++]
      if (length === undefined) return false
      if (length === 0) break
      offset += length
    }
  }
  return false
}

async function inheritRaster(file: File): Promise<OrganizationLogoRaster> {
  const content = await file.arrayBuffer()
  const raster = organizationLogoRasterForMediaType(file.type)
  if (
    raster !== undefined &&
    isStaticOrganizationLogo[raster](new DataView(content))
  )
    return raster
  if (file.type === "image/gif" && isStillGif(new Uint8Array(content)))
    return "png"
  throw new Error("Unsupported logo")
}

async function prepareLogo(
  file: File,
  {
    options = {},
    signal
  }: {
    readonly options: OrganizationLogoOptions | undefined
    readonly signal: AbortSignal
  }
) {
  if (
    file.size === 0 ||
    file.size > inputLimit ||
    !logoMimeTypes.includes(file.type)
  )
    throw new Error("Unsupported logo")
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (!hasRasterSignature(file.type, signature))
    throw new Error("Unsupported logo")
  const maxDimension =
    resolveOrganizationLogoSize(options.size) ?? maxOrganizationLogoSize
  const inherit = options.extension === "inherit"
  const extension = inherit
    ? await inheritRaster(file)
    : (options.extension ?? "png")
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const dimension = Math.min(maxDimension, side)
  let resized: File
  if (options.resize === undefined) {
    try {
      signal.throwIfAborted()
      resized = await cropLogo(bitmap, { side, dimension, extension })
    } finally {
      bitmap.close()
    }
  } else {
    bitmap.close()
    signal.throwIfAborted()
    if (options.extension === "inherit")
      resized = await options.resize(file, maxDimension, "inherit")
    else if (options.extension === "jpg")
      resized = await options.resize(file, maxDimension, "jpg")
    else if (options.extension === "webp")
      resized = await options.resize(file, maxDimension, "webp")
    else resized = await options.resize(file, maxDimension, "png")
  }

  const validation = {
    extension,
    maxSide: dimension,
    staticOnly: inherit || options.upload !== undefined
  }
  await validateLogo(resized, validation)
  signal.throwIfAborted()

  if (options.upload !== undefined) {
    const result = await options.upload(resized)
    signal.throwIfAborted()
    if (result !== "") {
      await validateLogo(uploadedLogoFile(result, extension), validation)
      return result
    }
  }
  return readDataUrl(resized)
}

async function cropLogo(
  bitmap: ImageBitmap,
  {
    side,
    dimension,
    extension
  }: {
    readonly side: number
    readonly dimension: number
    readonly extension: OrganizationLogoRaster
  }
) {
  const canvas = document.createElement("canvas")
  canvas.width = dimension
  canvas.height = dimension
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Canvas unavailable")
  const x = (bitmap.width - side) / 2
  const y = (bitmap.height - side) / 2
  if (extension === "jpg") {
    context.fillStyle = "#000"
    context.fillRect(0, 0, dimension, dimension)
  }
  context.drawImage(bitmap, x, y, side, side, 0, 0, dimension, dimension)
  const blob = await new Promise<Blob | null>((resolve) => {
    const type = organizationLogoMediaTypes[extension]
    if (extension === "jpg") canvas.toBlob(resolve, type, 1)
    else canvas.toBlob(resolve, type)
  })
  if (!blob) throw new Error("Logo encoding failed")
  return new File([blob], `logo.${extension}`, { type: blob.type })
}

export const CleanupOrganizationLogo = Command.make(
  "organization/CleanupLogo",
  {
    args: {
      previousLogo: Schema.Redacted(Schema.String),
      remove: Schema.Redacted(logoDelete)
    }
  },
  ({ previousLogo, remove }) =>
    Effect.tryPromise(() =>
      Redacted.value(remove)(Redacted.value(previousLogo))
    ).pipe(Effect.match({ onSuccess: () => true, onFailure: () => false }))
)

export const LogoPreparation = UiSchema.TaggedEnum({
  Prepared: { logo: Schema.Redacted(Schema.String) },
  Rejected: {}
})

export const PrepareOrganizationLogo = Command.make(
  "organization/PrepareLogo",
  {
    args: {
      file: privateLogoFile,
      logo: Schema.optionalKey(Schema.Redacted(organizationLogoOptions))
    }
  },
  ({ file, logo }) =>
    Effect.tryPromise((signal) =>
      prepareLogo(Redacted.value(file), {
        options: logo === undefined ? undefined : Redacted.value(logo),
        signal
      })
    ).pipe(
      Effect.match({
        onSuccess: (result) =>
          LogoPreparation.Prepared({ logo: Redacted.make(result) }),
        onFailure: () => LogoPreparation.Rejected()
      })
    )
)
