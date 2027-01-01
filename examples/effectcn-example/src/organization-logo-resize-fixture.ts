import {
  organizationLogoMediaTypes,
  organizationLogoRasterForMediaType,
  type OrganizationLogoExtension,
  type OrganizationLogoResize
} from "./organization-route-config"

// Used only by the explicitly selected synthetic browser fixture.
export const fixtureLogoResize: OrganizationLogoResize<
  OrganizationLogoExtension
> = async (file, size, extension) => {
  if ((extension !== "inherit" && file.type !== "image/png") || size !== 32)
    throw new Error("Unexpected resize arguments")

  const raster =
    extension === "inherit"
      ? (organizationLogoRasterForMediaType(file.type) ?? "png")
      : extension
  const type = organizationLogoMediaTypes[raster]
  const name = file.name
  if (name === "inherit-only.png" && extension !== "inherit")
    throw new Error("Expected literal inherit resize argument")
  if (name === "throws.png") throw new Error("Fixture rejected the image")
  if (name === "spoof.png") return new File(["not a PNG"], name, { type })
  if (name === "bytes.png")
    return new File([new Uint8Array(420_000)], name, { type })

  const canvas = document.createElement("canvas")
  const side = file.type === "image/gif" ? 1 : size / 2
  canvas.width = name === "too-large.png" ? size + 1 : side
  canvas.height = name === "wide.png" ? canvas.width - 1 : canvas.width
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Canvas unavailable")
  context.fillStyle = name === "yellow.png" ? "#ffff00" : "#0000ff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => {
    if (name === "png-fallback.png" || name === "different-format.png")
      canvas.toBlob(resolve, "image/png")
    else if (raster === "jpg") canvas.toBlob(resolve, type, 1)
    else canvas.toBlob(resolve, type)
  })
  if (!blob) throw new Error("Logo encoding unavailable")
  if (name === "corrupt.png")
    return new File([blob.slice(0, 24)], name, { type })
  if (name === "not-png.png") {
    const mismatchedType = raster === "jpg" ? "image/png" : "image/jpeg"
    return new File([blob], name, { type: mismatchedType })
  }
  return new File([blob], name, {
    type: name === "png-fallback.png" ? type : blob.type
  })
}

export const fixtureLogoUpload = async (file: File) => {
  const data = document.body.dataset
  const bitmap = await createImageBitmap(file)
  data["fixtureUploadFile"] = JSON.stringify({
    name: file.name,
    type: file.type,
    width: bitmap.width,
    height: bitmap.height
  })
  bitmap.close()
  data["fixtureUploads"] = String(Number(data["fixtureUploads"] ?? 0) + 1)
  if (data["fixtureUploadValue"] === "throw")
    throw new Error("Fixture upload rejected")
  return data["fixtureUploadValue"] ?? ""
}

export const fixtureLogoDelete = (previousLogo: string) => {
  const data = document.body.dataset
  data["fixturePreviousLogo"] = previousLogo
  data["fixtureDeletes"] = String(Number(data["fixtureDeletes"] ?? 0) + 1)
  return data["fixtureRejectDelete"] === "true"
    ? Promise.reject(new Error("Fixture cleanup rejected"))
    : Promise.resolve()
}
