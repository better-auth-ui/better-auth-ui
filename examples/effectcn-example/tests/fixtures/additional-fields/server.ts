import { createAdaptorServer } from "@hono/node-server"
import { betterAuth, type BetterAuthOptions } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
import { username } from "better-auth/plugins"
import { SecureRandom } from "effect/crypto"
import { once } from "node:events"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import {
  account,
  sessionPath,
  signIn,
  signInPost,
  signUp,
  signUpPost
} from "./paths"

const clientPath = "/fixture.js"

async function buildClient() {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL("client.ts", import.meta.url)),
        formats: ["es"]
      }
    }
  })
  const bundle =
    globalThis.Array.isArray(result) && result.length === 1
      ? result[0]
      : undefined
  if (!bundle || !("output" in bundle)) {
    throw new Error("Expected one in-memory Vite output")
  }
  const [chunk] = bundle.output
  if (bundle.output.length !== 1) {
    throw new Error("Expected a standalone browser fixture script")
  }
  return chunk.code
}

let client: Promise<string> | undefined

const unavailable = (_request: globalThis.Request): Promise<Response> =>
  Promise.resolve(new Response(null, { status: 503 }))

export async function startAdditionalFieldsFixture(enabled: boolean) {
  const script = await (client ??= buildClient())
  const database = new DatabaseSync(":memory:")
  const noStore = { "Cache-Control": "no-store" }
  const htmlHeaders = { ...noStore, "Content-Type": "text/html; charset=utf-8" }
  let handle = unavailable
  const server = createAdaptorServer({
    overrideGlobalObjects: false,
    fetch: (request) => handle(request)
  })
  const close = async () => {
    try {
      if (server.listening) {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) reject(error)
            else resolve()
          })
        })
      }
    } finally {
      database.close()
    }
  }

  try {
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const address = server.address()
    if (!address || typeof address === "string") {
      throw new Error("Missing fixture listener")
    }

    const origin = `http://127.0.0.1:${globalThis.String(address.port)}`
    const options = {
      baseURL: origin,
      secret: Buffer.from(SecureRandom.randomBytesUnsafe(32)).toString("hex"),
      database,
      emailAndPassword: { enabled: true },
      plugins: [username()],
      ...(enabled && {
        user: {
          additionalFields: {
            themeLabel: { type: "string", required: true },
            alias: { type: "string", required: false },
            showWelcome: { type: "boolean", required: false }
          }
        }
      }),
      advanced: { disableOriginCheck: false },
      logger: { disabled: true }
    } satisfies BetterAuthOptions
    const { runMigrations } = await getMigrations(options)
    await runMigrations()

    const auth = betterAuth(options)
    handle = async (request) => {
      const url = new URL(request.url)
      const path = url.pathname
      if (url.origin !== origin) {
        return new Response(null, { status: 404 })
      }

      if (
        request.method === "POST" &&
        (path === signUpPost || path === signInPost)
      ) {
        if (request.headers.get("Origin") !== origin) {
          return new Response(null, { status: 403 })
        }

        const response = await auth.handler(request)
        response.headers.set("Cache-Control", "no-store")
        return response
      }
      if (request.method !== "GET") {
        return new Response(null, { status: 404 })
      }

      if (path === sessionPath) {
        return auth.handler(request)
      }

      if (path === clientPath) {
        return new Response(script, {
          headers: { ...noStore, "Content-Type": "text/javascript" }
        })
      }
      if (path === account) {
        const live = await auth.api.getSession({
          headers: request.headers,
          query: { disableCookieCache: true, disableRefresh: true }
        })
        return live && live.session.userId === live.user.id
          ? new Response(
              '<!doctype html><html lang="en"><title>Account</title><h1>Account</h1></html>',
              { headers: htmlHeaders }
            )
          : new Response(null, {
              status: 303,
              headers: { ...noStore, Location: signIn }
            })
      }
      if (path === signIn || path === signUp) {
        return new Response(
          `<!doctype html><html lang="en"><meta charset="utf-8"><title>Registration fixture</title><main${enabled ? " data-additional-fields" : ""}></main><script type="module" src="${clientPath}"></script></html>`,
          { headers: htmlHeaders }
        )
      }
      return new Response(null, { status: 404 })
    }

    return { origin, close, database }
  } catch (cause) {
    await close()
    throw cause
  }
}
