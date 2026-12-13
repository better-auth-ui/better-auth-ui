import { crc32, deflateSync } from "node:zlib"
import sharp from "sharp"

function pngChunk(kind: string, data: Buffer) {
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length)
  chunk.write(kind, 4, "ascii")
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return chunk
}

function apng() {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1)
  header.writeUInt32BE(1, 4)
  header[8] = 8
  header[9] = 2
  const control = Buffer.alloc(8)
  control.writeUInt32BE(2)
  const frame = (sequence: number) => {
    const data = Buffer.alloc(26)
    data.writeUInt32BE(sequence)
    data.writeUInt32BE(1, 4)
    data.writeUInt32BE(1, 8)
    data.writeUInt16BE(1, 20)
    data.writeUInt16BE(10, 22)
    return pngChunk("fcTL", data)
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    pngChunk("acTL", control),
    frame(0),
    pngChunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))),
    frame(1),
    pngChunk(
      "fdAT",
      Buffer.concat([
        Buffer.from([0, 0, 0, 2]),
        deflateSync(Buffer.from([0, 0, 0, 255]))
      ])
    ),
    pngChunk("IEND", Buffer.alloc(0))
  ])
}

export async function animatedLogoFiles() {
  const raster = sharp(Buffer.from([255, 0, 0, 0, 0, 255]), {
    raw: { width: 1, height: 2, pageHeight: 1, channels: 3 }
  })
  const gif = await raster
    .clone()
    .gif({ delay: [100, 100] })
    .toBuffer()
  const webp = await raster.webp({ delay: [100, 100] }).toBuffer()
  return [
    { name: "animated.gif", mimeType: "image/gif", buffer: gif },
    { name: "animated.webp", mimeType: "image/webp", buffer: webp },
    { name: "animated.png", mimeType: "image/png", buffer: apng() }
  ]
}
