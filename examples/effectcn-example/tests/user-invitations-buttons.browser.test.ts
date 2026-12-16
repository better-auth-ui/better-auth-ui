import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createElement, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import tailwindcss from "@tailwindcss/vite"
import { chromium, type Locator } from "playwright"
import { createServer, type ViteDevServer } from "vite"
import { expect, it, onTestFinished } from "vitest"

const snapshot = (button: Locator) =>
  button.evaluate(async (element) => {
    await Promise.all(
      element.getAnimations().map((animation) => animation.finished)
    )
    const style = getComputedStyle(element)
    const icon = element.querySelector("svg")
    const box = icon?.getBBox()
    return {
      height: style.height,
      padding: style.padding,
      radius: style.borderRadius,
      border: style.border,
      background: style.backgroundColor,
      clip: style.backgroundClip,
      color: style.color,
      font: style.fontSize,
      line: style.lineHeight,
      shadow: style.boxShadow,
      gap: style.columnGap,
      opacity: style.opacity,
      pointer: style.pointerEvents,
      width: style.width,
      icon: icon && getComputedStyle(icon).width,
      bounds: box && [box.x, box.y, box.width, box.height],
      spinning: icon && getComputedStyle(icon).animationName !== "none"
    }
  })

async function origin(server: ViteDevServer) {
  onTestFinished(() => server.close())
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === "string")
    throw new Error("Missing preview port")
  return `http://127.0.0.1:${address.port}`
}

it("matches recipient button styles across interaction states", async () => {
  const cache = await mkdtemp(join(tmpdir(), "recipient-buttons-"))
  onTestFinished(() => rm(cache, { recursive: true, force: true }))
  const server = {
    host: "127.0.0.1",
    port: 0,
    hmr: false as const,
    watch: null
  }
  const referenceRoot = resolve("../start-shadcn-example")
  const reference = await createServer({
    root: referenceRoot,
    configFile: false,
    envDir: false,
    cacheDir: join(cache, "reference"),
    server,
    resolve: { alias: { "@": join(referenceRoot, "src") } },
    plugins: [
      tailwindcss(),
      {
        name: "fixture-recipient-hooks",
        enforce: "pre",
        resolveId(id) {
          return id.startsWith("@better-auth-ui/") ? "\0recipient-hooks" : null
        },
        load(id) {
          if (id !== "\0recipient-hooks") return null
          return `let pending;
            export const setPending = value => { pending = value };
            export const organizationPlugin = {}, useAuth = () => ({});
            export const useAuthPlugin = () => ({localization: {accept:'Accept', rejectInvitation:'Reject invitation'}, roles:{}});
            export const useAcceptInvitation = () => ({isPending: pending === 'accept'});
            export const useRejectInvitation = () => ({isPending: pending === 'reject'});`
        }
      }
    ]
  })
  const referenceOrigin = await origin(reference)
  const row = await reference.ssrLoadModule(
    "/src/components/auth/organization/user-invitation-row.tsx"
  )
  const invitation = {
    id: "demo",
    organizationName: "Guild",
    role: "admin",
    createdAt: "2026-01-01"
  }
  const Row = row["UserInvitationRow"] as ComponentType<{
    invitation: typeof invitation
  }>
  const { setPending } = (await reference.ssrLoadModule(
    "\u0000recipient-hooks"
  )) as { setPending: (action: string) => void }
  const renderReference = (pending: string) => {
    setPending(pending)
    return renderToStaticMarkup(createElement(Row, { invitation }))
  }
  const candidateOrigin = await origin(
    await createServer({
      cacheDir: join(cache, "candidate"),
      server,
      optimizeDeps: { noDiscovery: true }
    })
  )
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  onTestFinished(() => browser.close())
  const expected = await browser.newPage()
  const actual = await browser.newPage()
  await expected.route(`${referenceOrigin}/row*`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><link rel="stylesheet" href="/src/styles/app.css"><main>${renderReference(new URL(route.request().url()).searchParams.get("pending") ?? "")}</main>`
    })
  )
  await actual.route(`${candidateOrigin}/row*`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html data-mode="light"><body><script type="module">
    import '/src/styles.css'; import {Effect} from '/@id/effect'; import {BrowserHost} from '/@id/effect/ui/html';
    import {UserInvitations} from '/src/components/auth/organization/user-invitations.ts';
    import {recipientCommandsLayer,RecipientListResult} from '/src/components/auth/organization/recipient-commands.ts';
    const layer = recipientCommandsLayer({
      read: () => Effect.succeed(location.search ? RecipientListResult.Unavailable() : RecipientListResult.Loaded({invitations:[${JSON.stringify(invitation)}]})),
      resolve: () => Effect.never
    });
    Effect.runFork(Effect.scoped(Effect.provide(Effect.gen(function*(){yield* BrowserHost.mountEffect(UserInvitations,{},document.body); yield* Effect.never}),layer)));
    </script></body></html>`
    })
  )
  for (const action of ["accept", "reject"]) {
    await expected.goto(`${referenceOrigin}/row`)
    await actual.goto(`${candidateOrigin}/row`)
    const name = action === "accept" ? "Accept" : "Reject invitation"
    const target = actual.getByRole("button", { name, exact: true })
    const source = expected.getByRole("button", { name, exact: true })
    await target.waitFor()
    await source.waitFor()
    expect(await snapshot(target)).toStrictEqual(await snapshot(source))
    await target.hover()
    await source.hover()
    expect(await snapshot(target)).toStrictEqual(await snapshot(source))
    await actual.mouse.move(0, 0)
    await expected.mouse.move(0, 0)
    await actual.keyboard.press("Tab")
    await expected.keyboard.press("Tab")
    await target.focus()
    await source.focus()
    expect(await snapshot(target)).toStrictEqual(await snapshot(source))
    await target.click()
    await expected.goto(`${referenceOrigin}/row?pending=${action}`)
    for (const label of ["Accept", "Reject invitation"]) {
      const disabled = actual.getByRole("button", { name: label, exact: true })
      expect(await disabled.isDisabled()).toBe(true)
      expect(await snapshot(disabled)).toStrictEqual(
        await snapshot(expected.getByRole("button", { name: label }))
      )
    }
  }
  await expected.goto(`${referenceOrigin}/row`)
  await actual.goto(`${candidateOrigin}/row?unavailable`)
  const referenceSmall = expected.getByRole("button", { name: "Accept" })
  const retry = actual.getByRole("button", { name: "Try again" })
  const { height, padding, border, clip, radius, font } =
    await snapshot(referenceSmall)
  expect(await snapshot(retry)).toMatchObject({
    height,
    padding,
    border,
    clip,
    radius,
    font,
    icon: null
  })
}, 60_000)
