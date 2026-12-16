import { once } from "node:events"
import { createServer } from "node:net"
import { hostname } from "../../server/example"

export async function availablePort() {
  const server = createServer().listen(0, hostname)
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string")
    throw new Error("No loopback port")
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
  return address.port
}
