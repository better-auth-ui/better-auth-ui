import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, type Locator, type Page } from "playwright"
import { expect, it } from "vitest"
import { Effect, Layer, Redacted, Schema } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator as TestLocator, TestHost } from "effect/ui/testing"
import { organizationCommandsLayer } from "../src/components/auth/organization/commands"
import { OrganizationProfile } from "../src/components/auth/organization/organization-profile"
import { Organizations } from "../src/components/auth/organization/organizations"
import {
  organizationProfileCommandsLayer,
  ProfileResult
} from "../src/components/auth/organization/profile-commands"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import type { OrganizationViewPaths } from "../src/organization-route-config"
import { availablePort } from "./fixtures/account-settings-port"
import { animatedLogoFiles } from "./organization-profile-raster-fixture"

const endpoint = "/api/auth/organization-settings"

async function signUp(page: Page, origin: string, user: string) {
  const response = await page.request.post(`${origin}/api/auth/sign-up/email`, {
    headers: { Origin: origin },
    data: {
      name: `Synthetic ${user}`,
      username: `profile.${user}`,
      email: `profile-${user}@example.test`,
      password: fixture.password
    }
  })
  expect(response.status()).toBe(200)
}

async function syntheticPng(
  page: Page,
  dimensions: { width: number; height: number; centeredCrop?: boolean }
) {
  const encoded = await page.evaluate(({ width, height, centeredCrop }) => {
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Canvas unavailable")
    context.fillStyle = "#6655ff"
    context.fillRect(0, 0, width, height)
    if (centeredCrop) {
      const left = (width - height) / 2
      context.fillStyle = "#ff0000"
      context.fillRect(left, 0, height / 2, height)
      context.fillStyle = "#00ff00"
      context.fillRect(left + height / 2, 0, height / 2, height)
    }
    return canvas.toDataURL().slice("data:image/png;base64,".length)
  }, dimensions)
  return {
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(encoded, "base64")
  }
}

it("keeps standalone slugs and honors local false", () => {
  const organization = {
    id: "north",
    name: "North Profile",
    slug: "profile-north"
  }
  const organizationOptions = { hideSlug: true }
  const profile = Redacted.make({
    ...organization,
    logo: null,
    canUpdate: true
  })
  const slug = HtmlLocator.label("Slug", { exact: true })
  const rowSlug = TestLocator.text("@profile-north")

  return expect(
    Effect.runPromise(
      Effect.gen(function* () {
        for (const override of [{}, { organizationOptions, hideSlug: false }]) {
          const profilePlay = yield* HtmlPlay.make(OrganizationProfile, {
            organizationId: organization.id,
            ...override
          })
          yield* profilePlay.expect(slug).toHaveValue("")
          const rowsPlay = yield* HtmlPlay.make(Organizations, {
            snapshot: {
              organizations: [organization],
              activeOrganizationId: null
            },
            ...override
          })
          yield* rowsPlay.expect(rowSlug).toHaveText("@profile-north")
        }
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            TestHost.layer(),
            organizationCommandsLayer({
              create: () => Effect.die("Unexpected organization creation"),
              read: () => Effect.die("Unexpected membership read"),
              switchActive: () => Effect.die("Unexpected organization switch")
            }),
            organizationProfileCommandsLayer({
              read: () => Effect.succeed(ProfileResult.Confirmed({ profile })),
              update: () => Effect.die("Unexpected profile update"),
              setLogo: () => Effect.die("Unexpected logo update")
            })
          )
        ),
        Effect.scoped
      )
    )
  ).resolves.toBeUndefined()
})

async function seedLogo(
  page: Page,
  {
    origin,
    path,
    side = 16
  }: { readonly origin: string; readonly path: string; readonly side?: number }
) {
  const { buffer } = await syntheticPng(page, { width: side + 8, height: side })
  const response = await page.request.post(`${origin}${path}`, {
    headers: { Origin: origin },
    data: {
      action: "logo",
      logo: `data:image/png;base64,${buffer.toString("base64")}`
    }
  })
  expect(response.status()).toBe(200)
  const stored: unknown = await response.json()
  if (
    !stored ||
    typeof stored !== "object" ||
    !("logo" in stored) ||
    typeof stored.logo !== "string"
  ) {
    throw new Error("Expected a stored organization logo")
  }
  expect(stored.logo).toMatch(/^data:image\/png;base64,/u)
  return stored.logo
}

async function verifyHiddenLogo(
  page: Page,
  {
    header,
    storedLogo
  }: { readonly header: Locator; readonly storedLogo: string }
) {
  expect(await page.getByText("Logo", { exact: true }).count()).toBe(0)
  expect(
    await page.getByRole("button", { name: "Change logo", exact: true }).count()
  ).toBe(0)
  expect(
    await page.getByLabel("Organization logo file", { exact: true }).count()
  ).toBe(0)
  expect(
    await page
      .getByRole("img", { name: "North Profile logo", exact: true })
      .count()
  ).toBe(0)
  expect(await header.locator("img").getAttribute("src")).toBe(storedLogo)
  expect(
    await page
      .locator("#app h1")
      .locator("xpath=../..")
      .locator("img")
      .getAttribute("src")
  ).toBe(storedLogo)
}

it.each([undefined, "webp", "jpg", "inherit"] as const)(
  "persists the selected logo format on the real route and standalone, and rejects invalid results without posting (%s)",
  async (extension) => {
    const viteCacheDir = await mkdtemp(
      join(tmpdir(), "effectcn-organization-resize-browser-")
    )
    try {
      const site = await startExampleSite({
        port: await availablePort(),
        dev: true,
        inspect: false,
        database: "fixture",
        enableOrganizationSettings: true,
        organizationOptions: {
          logo: { size: 32, ...(extension === undefined ? {} : { extension }) }
        },
        viteCacheDir
      })
      try {
        const executablePath = process.env["CHROMIUM_PATH"]
        const browser = await chromium.launch(
          executablePath ? { executablePath } : {}
        )
        try {
          const page = await browser.newPage()
          await signUp(page, site.origin, "resizer")
          const created = await page.request.post(`${site.origin}${endpoint}`, {
            headers: { Origin: site.origin },
            data: {
              action: "create",
              name: "North Profile",
              slug: "profile-north"
            }
          })
          expect(created.status()).toBe(200)
          const memberships = Schema.decodeUnknownSync(
            Schema.Struct({
              organizations: Schema.Array(
                Schema.Struct({ id: Schema.String, slug: Schema.String })
              )
            })
          )(await created.json())
          const organizationId = memberships.organizations.find(
            ({ slug }) => slug === "profile-north"
          )?.id
          if (!organizationId)
            throw new Error("Expected North Profile membership")
          const profileApi = `${endpoint}/profile/${organizationId}`
          const path = "/organization/@profile-north/settings"
          const inputFile = await syntheticPng(page, { width: 60, height: 40 })
          const picker = page.getByLabel("Organization logo file", {
            exact: true
          })
          const image = page.getByRole("img", {
            name: "North Profile logo",
            exact: true
          })
          const status = page
            .getByRole("status")
            .filter({ hasText: "Logo updated successfully" })
          const invalid = page.getByRole("alert").filter({
            hasText: "Choose a supported raster image that can fit as a logo."
          })
          const posts: unknown[] = []
          page.on("request", (request) => {
            if (
              new URL(request.url()).pathname === profileApi &&
              request.method() === "POST"
            )
              posts.push(request.postDataJSON())
          })
          const readProfile = async (): Promise<unknown> => {
            const read = await page.request.get(`${site.origin}${profileApi}`)
            expect(read.status()).toBe(200)
            return read.json()
          }
          const inspect = () =>
            image.evaluate((element: HTMLImageElement) => {
              const canvas = document.createElement("canvas")
              canvas.width = element.naturalWidth
              canvas.height = element.naturalHeight
              const context = canvas.getContext("2d")
              if (!context) throw new Error("Canvas unavailable")
              context.drawImage(element, 0, 0)
              return {
                side: [canvas.width, canvas.height],
                pixel: globalThis.Array.from(
                  context.getImageData(0, 0, 1, 1).data
                )
              }
            })
          const format = extension === "inherit" ? "png" : (extension ?? "png")
          const prefix = `data:image/${format === "jpg" ? "jpeg" : format};base64,`
          const checkRaster = async (logo: unknown, side: number) => {
            expect(typeof logo).toBe("string")
            if (typeof logo !== "string")
              throw new TypeError("Expected an embedded logo")
            expect(logo.startsWith(prefix)).toBe(true)
            const bytes = Buffer.from(logo.slice(prefix.length), "base64")
            const signatures = {
              webp: [
                bytes.toString("ascii", 0, 4),
                bytes.toString("ascii", 8, 12)
              ],
              jpg: bytes.subarray(0, 3).toString("hex"),
              png: bytes.subarray(0, 8).toString("hex")
            }
            const expected = {
              webp: ["RIFF", "WEBP"],
              jpg: "ffd8ff",
              png: "89504e470d0a1a0a"
            }
            expect(signatures[format]).toStrictEqual(expected[format])
            expect(
              await page.evaluate(async (url) => {
                const bitmap = await createImageBitmap(
                  await (await fetch(url)).blob()
                )
                try {
                  return [bitmap.width, bitmap.height]
                } finally {
                  bitmap.close()
                }
              }, logo)
            ).toStrictEqual([side, side])
          }
          const checkPixels = async (
            side: number,
            pixel: readonly number[]
          ) => {
            await expect
              .poll(async () => {
                const actual = await inspect()
                return {
                  side: actual.side,
                  matches: pixel.every(
                    (value, index) =>
                      Math.abs(value - (actual.pixel[index] ?? -1000)) <=
                      (format !== "png" && index < 3 ? 6 : 0)
                  )
                }
              })
              .toEqual({ side: [side, side], matches: true })
          }
          await page.goto(`${site.origin}${path}`)
          const rejectMismatchedEncoding = async () => {
            await picker.waitFor({ state: "attached" })
            await page.evaluate(() => {
              const encode = Object.getOwnPropertyDescriptor(
                HTMLCanvasElement.prototype,
                "toBlob"
              )?.value as HTMLCanvasElement["toBlob"] | undefined
              if (!encode) throw new Error("Canvas encoder unavailable")
              HTMLCanvasElement.prototype.toBlob = function (
                callback,
                _type,
                quality
              ) {
                encode.call(this, callback, "image/png", quality)
              }
            })
            await picker.setInputFiles(inputFile)
            await invalid.waitFor()
            expect(await invalid.textContent()).toBe(
              "Choose a supported raster image that can fit as a logo."
            )
            expect(posts).toHaveLength(0)
            expect(await readProfile()).toMatchObject({ logo: null })
            await page.reload()
          }
          if (format !== "png") await rejectMismatchedEncoding()
          await picker.setInputFiles(inputFile)
          await status.waitFor()
          await checkPixels(32, [102, 85, 255, 255])
          const original = await readProfile()
          const originalLogo = await image.getAttribute("src")
          expect(original).toMatchObject({ logo: originalLogo })
          await checkRaster(originalLogo, 32)
          const checkJpegTransparency = async () => {
            const buffer = await page.evaluate(() => {
              const encode = Object.getOwnPropertyDescriptor(
                HTMLCanvasElement.prototype,
                "toBlob"
              )?.value as HTMLCanvasElement["toBlob"] | undefined
              if (!encode) throw new Error("Canvas encoder unavailable")
              HTMLCanvasElement.prototype.toBlob = function (
                callback,
                type,
                quality
              ) {
                document.body.dataset["logoEncoder"] = JSON.stringify([
                  type,
                  quality
                ])
                encode.call(this, callback, type, quality)
              }
              const canvas = document.createElement("canvas")
              canvas.width = 24
              canvas.height = 12
              const context = canvas.getContext("2d")
              if (!context) throw new Error("Canvas unavailable")
              context.fillStyle = "#fff"
              context.fillRect(0, 0, 6, 12)
              context.fillRect(18, 0, 6, 12)
              return canvas.toDataURL().split(",")[1] ?? ""
            })
            await picker.setInputFiles({
              ...inputFile,
              buffer: Buffer.from(buffer, "base64")
            })
            await status.waitFor()
            await checkPixels(12, [0, 0, 0, 255])
            expect(
              await page.locator("body").getAttribute("data-logo-encoder")
            ).toBe('["image/jpeg",1]')
            await checkRaster(await image.getAttribute("src"), 12)
          }
          if (format === "jpg") await checkJpegTransparency()

          const checkSaved = async (
            name: string,
            pixel: readonly number[],
            before: unknown
          ) => {
            const count = posts.length
            await picker.setInputFiles({ ...inputFile, name })
            await status.waitFor()
            await checkPixels(16, pixel)
            const after = await readProfile()
            expect(after).not.toStrictEqual(before)
            const savedLogo = await image.getAttribute("src")
            expect(after).toMatchObject({ id: organizationId, logo: savedLogo })
            await checkRaster(savedLogo, 16)
            expect(posts).toHaveLength(count + 1)
            const submitted = Schema.decodeUnknownSync(
              Schema.Struct({
                action: Schema.Literal("logo"),
                logo: Schema.String
              })
            )(posts.at(-1))
            expect(posts.at(-1)).toStrictEqual(submitted)
            await checkRaster(submitted.logo, 16)
            return after
          }
          const checkRejected = async (
            saved: unknown,
            name: string,
            source = inputFile
          ) => {
            const previous = await image.getAttribute("src")
            const count = posts.length
            await picker.setInputFiles({ ...source, name })
            await invalid.waitFor()
            expect(await invalid.textContent()).toBe(
              "Choose a supported raster image that can fit as a logo."
            )
            expect(await status.count()).toBe(0)
            expect(await image.getAttribute("src")).toBe(previous)
            expect(await readProfile()).toStrictEqual(saved)
            expect(posts).toHaveLength(count)
          }

          const exerciseInherit = async (customResize: boolean) => {
            const stillGif = Buffer.from(
              "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
              "base64"
            )
            const showAndRead = async (
              source: typeof inputFile,
              type: string
            ) => {
              const count = posts.length
              await picker.setInputFiles(source)
              await status.waitFor()
              const savedLogo = await image.getAttribute("src")
              expect(savedLogo).toMatch(`data:${type};base64,`)
              expect(await readProfile()).toMatchObject({ logo: savedLogo })
              expect(posts).toHaveLength(count + 1)
              expect(posts.at(-1)).toMatchObject({
                action: "logo",
                logo: expect.stringContaining(`data:${type};base64,`)
              })
            }
            for (const mimeType of ["image/jpeg", "image/webp"]) {
              const encoded = await page.evaluate((type) => {
                const canvas = document.createElement("canvas")
                canvas.width = 40
                canvas.height = 36
                const context = canvas.getContext("2d")
                if (!context) throw new Error("Canvas unavailable")
                context.fillStyle = "#123456"
                context.fillRect(0, 0, canvas.width, canvas.height)
                return canvas.toDataURL(type).split(",")[1] ?? ""
              }, mimeType)
              const source = {
                name: "misleading.png",
                mimeType,
                buffer: Buffer.from(encoded, "base64")
              }
              await showAndRead(source, mimeType)
              if (customResize)
                await checkRejected(
                  await readProfile(),
                  "different-format.png",
                  source
                )
            }
            const source = {
              name: "still.gif",
              mimeType: "image/gif",
              buffer: stillGif
            }
            await showAndRead(source, "image/png")
            const saved = await readProfile()
            for (const animation of await animatedLogoFiles())
              await checkRejected(saved, animation.name, animation)
            await checkRejected(saved, "mislabelled.jpg", {
              ...source,
              mimeType: "image/jpeg"
            })
            await checkRejected(saved, "truncated.gif", {
              ...source,
              buffer: stillGif.subarray(0, -1)
            })
            await checkRejected(saved, "unsafe.svg", {
              ...source,
              mimeType: "image/svg+xml",
              buffer: Buffer.from("<svg/>")
            })
          }

          if (extension === "inherit") await exerciseInherit(false)
          const beforeRouted = await readProfile()
          await page.goto(`${site.origin}${path}?fixture-logo-resize=demo`)
          const routed = await checkSaved(
            extension === "inherit" ? "inherit-only.png" : "blue.png",
            [0, 0, 255, 255],
            beforeRouted
          )
          await page.reload()
          await checkPixels(16, [0, 0, 255, 255])
          const invalidNames = [
            "throws.png",
            "spoof.png",
            "not-png.png",
            "too-large.png",
            "wide.png",
            "bytes.png",
            "corrupt.png",
            ...(format !== "png" ? ["png-fallback.png"] : [])
          ]
          for (const name of invalidNames) {
            await checkRejected(routed, name)
          }
          await checkRejected(
            routed,
            "no-upscaling.png",
            await syntheticPng(page, { width: 18, height: 15 })
          )

          const standalone = `${site.origin}/standalone-logo-test`
          await page.route(standalone, (route) =>
            route.fulfill({
              contentType: "text/html",
              body: '<!doctype html><main id="app"></main>'
            })
          )
          await page.goto(standalone)
          await page.addScriptTag({
            type: "module",
            content: `import { Effect } from "/@id/effect";
          import { BrowserHost } from "/@id/effect/ui/html";
          import { ChangeOrganizationLogo } from "/src/components/auth/organization/change-organization-logo.ts";
          import { organizationProfileLayer } from "/src/components/auth/organization/profile-live.ts";
          import { fixtureLogoResize } from "/src/organization-logo-resize-fixture.ts";
          const application = Effect.gen(function* () {
            yield* BrowserHost.mountEffect(ChangeOrganizationLogo, {
              organizationId: ${JSON.stringify(organizationId)},
              organizationOptions: { logo: { extension: ${JSON.stringify(extension ?? "png")}, size: 32, resize: fixtureLogoResize } }
            }, document.querySelector("#app"));
            return yield* Effect.never;
          });
          Effect.runFork(application.pipe(Effect.provide(organizationProfileLayer()), Effect.scoped));`
          })
          await checkPixels(16, [0, 0, 255, 255])
          const saved = await checkSaved(
            "yellow.png",
            [255, 255, 0, 255],
            routed
          )
          for (const name of invalidNames) {
            await checkRejected(saved, name)
          }
          await checkRejected(
            saved,
            "no-upscaling.png",
            await syntheticPng(page, { width: 18, height: 15 })
          )
          if (extension === "inherit") await exerciseInherit(true)
        } finally {
          await browser.close()
        }
      } finally {
        await site.close()
      }
    } finally {
      await rm(viteCacheDir, { recursive: true, force: true })
    }
  },
  40_000
)

it.each(["routed", "standalone"] as const)(
  "runs embedded upload and post-clear cleanup callbacks in the %s editor",
  async (editor) => {
    const viteCacheDir = await mkdtemp(
      join(tmpdir(), "effectcn-logo-hooks-browser-")
    )
    try {
      const site = await startExampleSite({
        port: await availablePort(),
        dev: true,
        inspect: false,
        database: "fixture",
        enableOrganizationSettings: true,
        organizationOptions: { logo: { size: 32 } },
        viteCacheDir
      })
      try {
        const executablePath = process.env["CHROMIUM_PATH"]
        const browser = await chromium.launch(
          executablePath ? { executablePath } : {}
        )
        try {
          const page = await browser.newPage()
          await signUp(page, site.origin, "logohooks")
          const created = await page.request.post(`${site.origin}${endpoint}`, {
            headers: { Origin: site.origin },
            data: { action: "create", name: "Logo Hooks", slug: "logo-hooks" }
          })
          expect(created.status()).toBe(200)
          const { organizations } = Schema.decodeUnknownSync(
            Schema.Struct({
              organizations: Schema.Array(Schema.Struct({ id: Schema.String }))
            })
          )(await created.json())
          const organizationId = organizations[0]?.id
          if (!organizationId) throw new Error("Expected created organization")
          const api = `${site.origin}${endpoint}/profile/${organizationId}`
          const read = async () => {
            const response = await page.request.get(api)
            expect(response.status()).toBe(200)
            return Schema.decodeUnknownSync(
              Schema.Struct({
                id: Schema.String,
                name: Schema.String,
                slug: Schema.String,
                logo: Schema.NullOr(Schema.String),
                canUpdate: Schema.Boolean
              })
            )(await response.json())
          }
          const posts: unknown[] = []
          page.on("request", (request) => {
            if (request.url() === api && request.method() === "POST")
              posts.push(request.postDataJSON())
          })
          const openRoutedEditor = async () => {
            await page.goto(
              `${site.origin}/organization/@logo-hooks/settings?fixture-logo-callbacks=demo`
            )
            const routeData = await page
              .locator("#app")
              .getAttribute("data-organization-options")
            const decoded: unknown = JSON.parse(
              decodeURIComponent(routeData ?? "{}")
            )
            const { logo } = Schema.decodeUnknownSync(
              Schema.Struct({ logo: Schema.Unknown })
            )(decoded)
            expect(logo).toStrictEqual({ size: 32 })
          }
          if (editor === "routed") await openRoutedEditor()
          else {
            const standalone = `${site.origin}/standalone-logo-hooks`
            await page.route(standalone, (route) =>
              route.fulfill({
                contentType: "text/html",
                body: '<!doctype html><main id="app"></main>'
              })
            )
            await page.goto(standalone)
            await page.addScriptTag({
              type: "module",
              content: `import { Effect } from "/@id/effect";
              import { BrowserHost } from "/@id/effect/ui/html";
              import { ChangeOrganizationLogo } from "/src/components/auth/organization/change-organization-logo.ts";
              import { organizationProfileLayer } from "/src/components/auth/organization/profile-live.ts";
              import { fixtureLogoResize, fixtureLogoUpload, fixtureLogoDelete } from "/src/organization-logo-resize-fixture.ts";
              const application = Effect.gen(function* () {
                yield* BrowserHost.mountEffect(ChangeOrganizationLogo, {
                  organizationId: ${JSON.stringify(organizationId)},
                  organizationOptions: { logo: { size: 32, resize: fixtureLogoResize, upload: fixtureLogoUpload, delete: fixtureLogoDelete } }
                }, document.querySelector("#app"));
                return yield* Effect.never;
              });
              Effect.runFork(application.pipe(Effect.provide(organizationProfileLayer()), Effect.scoped));`
            })
          }
          const picker = page.getByLabel("Organization logo file", {
            exact: true
          })
          const change = page.getByRole("button", {
            name: "Change logo",
            exact: true
          })
          const image = page
            .getByRole("img", { name: "Logo Hooks logo", exact: true })
            .first()
          const alert = page.getByRole("alert")
          const status = (text: string) =>
            page.getByRole("status").filter({ hasText: text })
          const data = page.locator("body")
          const input = await syntheticPng(page, { width: 60, height: 40 })
          const setUploadResult = (value: string) =>
            page.evaluate((result) => {
              document.body.dataset["fixtureUploadValue"] = result
            }, value)
          const deleteLogo = async () => {
            await change.click()
            await page
              .getByRole("menuitem", { name: "Delete logo", exact: true })
              .click()
          }
          await picker.setInputFiles([])
          await picker.dispatchEvent("cancel")
          expect(posts).toStrictEqual([])
          expect(await data.getAttribute("data-fixture-uploads")).toBeNull()
          expect((await read()).logo).toBeNull()

          await picker.setInputFiles(input)
          await status("Logo updated successfully").waitFor()
          expect(await data.getAttribute("data-fixture-upload-file")).toBe(
            JSON.stringify({
              name: "logo.png",
              type: "image/png",
              width: 16,
              height: 16
            })
          )
          expect(posts).toStrictEqual([
            {
              action: "logo",
              logo: expect.stringMatching(/^data:image\/png;base64,/u)
            }
          ])
          const fallback = await read()
          expect(fallback.logo).not.toBeNull()
          const output = await syntheticPng(page, { width: 4, height: 4 })
          const valid = `data:image/png;base64,${output.buffer.toString("base64")}`
          const oversized = await syntheticPng(page, { width: 33, height: 33 })
          const wrongFormat = await page.evaluate(() => {
            const canvas = document.createElement("canvas")
            canvas.width = 4
            canvas.height = 4
            return canvas.toDataURL("image/webp")
          })
          expect(wrongFormat).toMatch(/^data:image\/webp;base64,/u)
          let count = 1
          for (const invalid of [
            "fixture:nonembedded-logo",
            "data:image/png;base64,AAAA",
            wrongFormat,
            valid.replace("image/png", "image/webp"),
            `data:image/png;base64,${oversized.buffer.toString("base64")}`,
            "throw"
          ]) {
            await setUploadResult(invalid)
            await picker.setInputFiles(input)
            await alert
              .filter({
                hasText:
                  "Choose a supported raster image that can fit as a logo."
              })
              .waitFor()
            expect(await data.getAttribute("data-fixture-uploads")).toBe(
              String(++count)
            )
            expect(posts).toHaveLength(1)
            expect(await read()).toStrictEqual(fallback)
            expect(await data.getAttribute("data-fixture-deletes")).toBeNull()
          }
          await picker.setInputFiles({ ...input, name: "wide.png" })
          await alert
            .filter({
              hasText: "Choose a supported raster image that can fit as a logo."
            })
            .waitFor()
          expect(await data.getAttribute("data-fixture-uploads")).toBe(
            String(count)
          )
          expect(posts).toHaveLength(1)
          expect(await read()).toStrictEqual(fallback)

          await setUploadResult(valid)
          await picker.setInputFiles(input)
          await status("Logo updated successfully").waitFor()
          expect(posts).toHaveLength(2)
          expect(posts.at(-1)).toStrictEqual({ action: "logo", logo: valid })
          const replaced = await read()
          expect(replaced.logo).not.toBe(fallback.logo)
          expect(await data.getAttribute("data-fixture-deletes")).toBeNull()

          let reply: "failed" | "stale" | undefined = "failed"
          await page.route(api, (route) => {
            if (route.request().method() !== "POST") return route.continue()
            if (reply === "failed")
              return route.fulfill({
                status: 503,
                json: { code: "UNAVAILABLE" }
              })
            if (reply === "stale")
              return route.fulfill({ status: 200, json: replaced })
            return route.continue()
          })
          await picker.setInputFiles(input)
          await alert
            .filter({ hasText: "Could not upload the logo. Try again." })
            .waitFor()
          expect(posts).toHaveLength(3)
          expect(await read()).toStrictEqual(replaced)
          expect(await data.getAttribute("data-fixture-deletes")).toBeNull()
          for (const rejected of ["failed", "stale"] as const) {
            reply = rejected
            await deleteLogo()
            await alert
              .filter({ hasText: "Could not delete the logo. Try again." })
              .waitFor()
            expect(posts.at(-1)).toStrictEqual({ action: "logo", logo: null })
            expect(await read()).toStrictEqual(replaced)
            expect(await data.getAttribute("data-fixture-deletes")).toBeNull()
          }
          expect(posts).toHaveLength(5)
          reply = undefined
          await deleteLogo()
          await status("Logo deleted successfully").waitFor()
          expect(await data.getAttribute("data-fixture-deletes")).toBe("1")
          expect(await data.getAttribute("data-fixture-previous-logo")).toBe(
            replaced.logo
          )
          expect((await read()).logo).toBeNull()
          expect(posts).toHaveLength(6)

          await picker.setInputFiles(input)
          await status("Logo updated successfully").waitFor()
          const restored = await read()
          expect(restored.logo).not.toBeNull()
          await page.evaluate(() => {
            document.body.dataset["fixtureRejectDelete"] = "true"
          })
          await deleteLogo()
          await alert
            .filter({ hasText: "Logo cleared, but cleanup failed." })
            .waitFor()
          expect((await read()).logo).toBeNull()
          expect(await image.count()).toBe(0)
          expect(await data.getAttribute("data-fixture-deletes")).toBe("2")
          expect(await data.getAttribute("data-fixture-previous-logo")).toBe(
            restored.logo
          )
          expect(posts).toHaveLength(8)
          expect(posts.at(-1)).toStrictEqual({ action: "logo", logo: null })
          await change.click()
          await expect
            .poll(() =>
              page
                .getByRole("menuitem", { name: "Delete logo", exact: true })
                .isDisabled()
            )
            .toBe(true)
          expect(await data.getAttribute("data-fixture-deletes")).toBe("2")
          expect(posts).toHaveLength(8)
        } finally {
          await browser.close()
        }
      } finally {
        await site.close()
      }
    } finally {
      await rm(viteCacheDir, { recursive: true, force: true })
    }
  },
  40_000
)

const size = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      height: style.height,
      radius: style.borderRadius,
      text: style.fontSize
    }
  })

async function profileFieldMetrics(input: Locator, grouped = false) {
  return input.evaluate((node: HTMLInputElement, hasGroup) => {
    const frame = hasGroup ? node.parentElement : node
    const label = node.labels?.item(0)
    if (!frame || !label)
      throw new Error(`Missing frame or label for ${node.name}`)
    const controlStyle = getComputedStyle(node)
    const frameStyle = getComputedStyle(frame)
    const labelStyle = getComputedStyle(label)
    const addon = hasGroup ? frame.querySelector("span") : null
    const addonStyle = addon && getComputedStyle(addon)
    return {
      height: controlStyle.height,
      fontSize: controlStyle.fontSize,
      padding: [
        controlStyle.paddingTop,
        controlStyle.paddingRight,
        controlStyle.paddingLeft
      ],
      controlBorder: controlStyle.borderLeftWidth,
      controlRadius: controlStyle.borderTopLeftRadius,
      controlFill: controlStyle.backgroundColor,
      frameHeight: frameStyle.height,
      frameRadius: frameStyle.borderTopLeftRadius,
      frameBorder: [frameStyle.borderLeftWidth, frameStyle.borderLeftColor],
      frameFill: frameStyle.backgroundColor,
      frameShadow: frameStyle.boxShadow,
      label: [
        labelStyle.fontSize,
        labelStyle.lineHeight,
        labelStyle.fontWeight
      ],
      labelGap:
        frame.getBoundingClientRect().top -
        label.getBoundingClientRect().bottom,
      addon: addonStyle && {
        padding: [
          addonStyle.paddingTop,
          addonStyle.paddingRight,
          addonStyle.paddingLeft
        ],
        border: addonStyle.borderRightWidth,
        font: [addonStyle.fontSize, addonStyle.fontWeight],
        fill: addonStyle.backgroundColor
      }
    }
  }, grouped)
}

async function verifyProfileFieldStyles(
  page: Page,
  {
    name,
    slug,
    save
  }: {
    readonly name: Locator
    readonly slug: Locator
    readonly save: Locator
  }
) {
  const transparent = "rgba(0, 0, 0, 0)"
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset["mode"]))
      .toBe(mode)
    await page.evaluate(async () => {
      const transitions = document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
      await Promise.allSettled(
        transitions.map((transition) => transition.finished)
      )
    })
    const fill = mode === "dark" ? "oklab(1 0 0 / 0.045)" : transparent
    const border = mode === "dark" ? "oklch(1 0 0 / 0.15)" : "oklch(0.922 0 0)"
    for (const [width, fontSize] of [
      [390, "16px"],
      [960, "14px"]
    ] as const) {
      await page.setViewportSize({ width, height: 844 })
      const nameMetrics = await profileFieldMetrics(name)
      const slugMetrics = await profileFieldMetrics(slug, true)
      const frame = {
        height: "32px",
        fontSize,
        frameHeight: "32px",
        frameRadius: "10px",
        frameBorder: ["1px", border],
        frameFill: fill,
        frameShadow: "none",
        label: ["14px", "19.25px", "500"],
        labelGap: 8
      }
      expect.soft(nameMetrics, `Name at ${width}px in ${mode}`).toEqual({
        ...frame,
        padding: ["4px", "10px", "10px"],
        controlBorder: "1px",
        controlRadius: "10px",
        controlFill: fill,
        addon: null
      })
      expect.soft(slugMetrics, `Slug at ${width}px in ${mode}`).toEqual({
        ...frame,
        padding: ["4px", "10px", "10px"],
        controlBorder: "0px",
        controlRadius: "0px",
        controlFill: transparent,
        addon: null
      })
      expect
        .soft(
          await profileSpacing(slug),
          `Profile card at ${width}px in ${mode}`
        )
        .toEqual({
          belowHeading: 12,
          cardInset: ["16px", "16px", "16px"],
          cardRadius: "14px",
          cardHeight: 298.5,
          logoHeight: 68,
          logoLabelHeight: 14,
          logoLabelGap: 4,
          logoControlHeight: 50,
          uploadSize: [50, 50],
          avatarSize: [48, 48],
          beforeName: 16,
          betweenFields: 16,
          beforeSave: 20
        })
    }
  }
  const darkFocusRing = "oklab(0.556 0 0 / 0.5) 0px 0px 0px 3px"
  await name.focus()
  await expect
    .poll(async () => (await profileFieldMetrics(name)).frameShadow)
    .toContain(darkFocusRing)
  await name.press("Tab")
  expect(await slug.evaluate((node) => document.activeElement === node)).toBe(
    true
  )
  await expect
    .poll(async () => (await profileFieldMetrics(slug, true)).frameShadow)
    .toContain(darkFocusRing)
  await save.focus()
}

function profileSpacing(slug: Locator) {
  return slug.evaluate((node: HTMLInputElement) => {
    const form = node.form
    const nameInput =
      form?.querySelector<HTMLInputElement>('input[name="name"]')
    const saveButton = form?.querySelector('button[type="submit"]')
    const group = node.parentElement
    const content = form?.parentElement
    const logo = form?.previousElementSibling
    const logoLabel = logo?.firstElementChild
    const logoControls = logoLabel?.nextElementSibling
    const uploadButton = logoControls?.querySelector(
      'button[aria-label="Upload logo"]'
    )
    const avatar = uploadButton?.firstElementChild
    const card = content?.parentElement
    const heading = card?.previousElementSibling
    const nameLabel = nameInput?.labels?.item(0)
    const slugLabel = node.labels?.item(0)
    if (
      !nameInput ||
      !saveButton ||
      !group ||
      !content ||
      !logo ||
      !logoLabel ||
      !logoControls ||
      !uploadButton ||
      !avatar ||
      !card ||
      !heading ||
      !nameLabel ||
      !slugLabel
    )
      throw new Error("Missing organization profile card, labels or controls")
    const cardStyle = getComputedStyle(card)
    const contentStyle = getComputedStyle(content)
    const upload = uploadButton.getBoundingClientRect()
    const avatarBox = avatar.getBoundingClientRect()
    return {
      belowHeading:
        card.getBoundingClientRect().top -
        heading.getBoundingClientRect().bottom,
      cardInset: [
        cardStyle.paddingTop,
        contentStyle.paddingLeft,
        cardStyle.paddingBottom
      ],
      cardRadius: cardStyle.borderTopLeftRadius,
      cardHeight: card.getBoundingClientRect().height,
      logoHeight: logo.getBoundingClientRect().height,
      logoLabelHeight: logoLabel.getBoundingClientRect().height,
      logoLabelGap:
        logoControls.getBoundingClientRect().top -
        logoLabel.getBoundingClientRect().bottom,
      logoControlHeight: logoControls.getBoundingClientRect().height,
      uploadSize: [upload.width, upload.height],
      avatarSize: [avatarBox.width, avatarBox.height],
      beforeName:
        nameLabel.getBoundingClientRect().top -
        logo.getBoundingClientRect().bottom,
      betweenFields:
        slugLabel.getBoundingClientRect().top -
        nameInput.getBoundingClientRect().bottom,
      beforeSave:
        saveButton.getBoundingClientRect().top -
        group.getBoundingClientRect().bottom
    }
  })
}

it.each([
  {},
  {
    slugPrefix: "~",
    logo: { enabled: true, size: 257 },
    viewPaths: {
      settings: { organizations: "workspaces" },
      organization: { settings: "profile", people: "members" }
    }
  },
  { slugPrefix: "", hideSlug: false },
  { slugPrefix: "~", hideSlug: true },
  { logo: { size: 128 } },
  { logo: { enabled: false, size: 0 } }
])(
  "saves a non-active organization with options %j without changing active selection",
  verifyProfileEdits,
  40_000
)

async function verifyContextNavigation(
  page: Page,
  {
    settingsPath,
    peoplePath,
    listPath
  }: { settingsPath: string; peoplePath: string; listPath: string }
) {
  const nav = page.getByRole("navigation", {
    name: "Organization",
    exact: true
  })
  const settings = nav.getByRole("link", { name: "Settings", exact: true })
  const people = nav.getByRole("link", { name: "People", exact: true })
  const back = page.getByRole("link", { name: "Organizations", exact: true })
  const identity = page.getByRole("heading", {
    name: "North Profile",
    exact: true
  })
  const heading = page.getByRole("heading", {
    name: "Organization profile",
    exact: true
  })
  expect(
    await page.getByText("~profile-north", { exact: true }).first().isVisible()
  ).toBe(true)
  expect(await settings.getAttribute("href")).toBe(settingsPath)
  expect(await people.getAttribute("href")).toBe(peoplePath)
  expect(await back.getAttribute("href")).toBe(listPath)
  expect(await settings.getAttribute("aria-current")).toBe("page")
  expect(await people.getAttribute("aria-current")).toBeNull()
  for (const [width, gap] of [
    [390, 16],
    [1280, 24]
  ] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const [navBox, backBox, identityBox, headingBox] = await Promise.all([
      nav.boundingBox(),
      back.boundingBox(),
      identity.boundingBox(),
      heading.boundingBox()
    ])
    if (!navBox || !backBox || !identityBox || !headingBox)
      throw new Error("Missing shell geometry")
    expect(navBox.height).toBe(32)
    expect(navBox.width).toBeLessThan(185)
    expect(navBox.width).toBeGreaterThan(160)
    expect(headingBox.y - navBox.y - navBox.height).toBe(gap)
    expect(identityBox.x).toBeGreaterThan(backBox.x + backBox.width)
    expect(identityBox.y).toBeGreaterThanOrEqual(backBox.y - 2)
    expect(navBox.y - backBox.y).toBeLessThanOrEqual(48)
    for (const link of [settings, people]) {
      expect(
        (await link.locator('svg[aria-hidden="true"]').boundingBox())?.width
      ).toBe(16)
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth
      )
    ).toBe(0)
  }
  await back.focus()
  await page.keyboard.press("Tab")
  expect(
    await settings.evaluate(
      (el) => el === document.activeElement && el.matches(":focus-visible")
    )
  ).toBe(true)
  await page.keyboard.press("Tab")
  expect(
    await people.evaluate(
      (el) => el === document.activeElement && el.matches(":focus-visible")
    )
  ).toBe(true)
  await Promise.all([
    page.waitForURL((url) => url.pathname === peoplePath),
    page.keyboard.press("Enter")
  ])
  await nav.waitFor()
  expect(await people.getAttribute("aria-current")).toBe("page")
  expect(await settings.getAttribute("aria-current")).toBeNull()
  await identity.waitFor()
  await page.getByRole("region", { name: "Members", exact: true }).waitFor()
  await Promise.all([
    page.waitForURL((url) => url.pathname === settingsPath),
    settings.press("Enter")
  ])
  await heading.waitFor()
  expect(await settings.getAttribute("aria-current")).toBe("page")
  await Promise.all([
    page.waitForURL((url) => url.pathname === listPath),
    back.press("Enter")
  ])
  const manage = page.getByRole("link", {
    name: "Manage North Profile",
    exact: true
  })
  await Promise.all([
    page.waitForURL((url) => url.pathname === settingsPath),
    manage.press("Enter")
  ])
  await heading.waitFor()
  expect(await settings.getAttribute("aria-current")).toBe("page")
  await page.setViewportSize({ width: 390, height: 844 })
}

async function verifyProfileEdits(organizationOptions: {
  readonly slugPrefix?: string
  readonly viewPaths?: OrganizationViewPaths
  readonly hideSlug?: boolean
  readonly logo?: { readonly enabled?: boolean; readonly size?: number }
}) {
  const { slugPrefix = "@", hideSlug = false } = organizationOptions
  const logoDisabled = organizationOptions.logo?.enabled === false
  const initialBillingCode = "NORTH-42"
  const expectedLogoSide = organizationOptions.logo?.size === 128 ? 128 : 256
  const { viewPaths } = organizationOptions
  const settingsSegment = viewPaths?.organization?.settings ?? "settings"
  const peopleSegment = viewPaths?.organization?.people ?? "people"
  const listPath = `/settings/${viewPaths?.settings?.organizations ?? "organizations"}`
  const north = `/organization/${slugPrefix}profile-north/${settingsSegment}`
  const renamed = `/organization/${slugPrefix}profile-north-hq/${settingsSegment}`
  const viteCacheDir = await mkdtemp(
    join(tmpdir(), "effectcn-organization-profile-browser-")
  )
  try {
    const site = await startExampleSite({
      port: await availablePort(),
      dev: true,
      inspect: false,
      database: "fixture",
      enableOrganizationSettings: true,
      ...(logoDisabled && { organizationBillingCode: "writable" }),
      organizationOptions: {
        ...organizationOptions,
        ...(logoDisabled && {
          modelFields: {
            organization: [
              {
                name: "billingCode",
                type: "string",
                label: "Billing code",
                defaultValue: null
              }
            ]
          }
        })
      },
      viteCacheDir
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 }
        })
        await signUp(page, site.origin, "owner")
        for (const [name, slug] of [
          ["North Profile", "profile-north"],
          ["South Profile", "profile-south"]
        ]) {
          const created = await page.request.post(`${site.origin}${endpoint}`, {
            headers: { Origin: site.origin },
            data: {
              action: "create",
              name,
              slug,
              ...(logoDisabled &&
                slug === "profile-north" && { billingCode: initialBillingCode })
            }
          })
          expect(created.status()).toBe(200)
        }
        const readMemberships = async () => {
          const response = await page.request.get(`${site.origin}${endpoint}`)
          expect(response.status()).toBe(200)
          return response.json() as Promise<{
            activeOrganizationId: string
            organizations: { id: string; slug: string }[]
          }>
        }
        const before = await readMemberships()
        const target = before.organizations.find(
          ({ slug }) => slug === "profile-north"
        )
        if (!target) throw new Error("Expected North Profile membership")
        expect(before.activeOrganizationId).not.toBe(target.id)
        const profileApi = `${endpoint}/profile/${target.id}`
        const storedLogo = logoDisabled
          ? await seedLogo(page, { origin: site.origin, path: profileApi })
          : undefined
        const existingFullSizeLogo =
          organizationOptions.logo?.size === 128
            ? await seedLogo(page, {
                origin: site.origin,
                path: profileApi,
                side: 256
              })
            : undefined
        const post = () =>
          page.waitForResponse(
            (response) =>
              new URL(response.url()).pathname === profileApi &&
              response.request().method() === "POST"
          )
        const header = page.getByRole("button", {
          name: "Switch organization: North Profile"
        })
        await page.goto(`${site.origin}${listPath}`)
        const manageNorth = page.getByRole("link", {
          name: "Manage North Profile"
        })
        const rowSlug = manageNorth
          .locator("..")
          .getByText(`${slugPrefix}profile-north`, { exact: true })
        expect(await manageNorth.getAttribute("href")).toBe(north)
        expect.soft(await rowSlug.count()).toBe(hideSlug ? 0 : 1)
        await manageNorth.click()
        expect(new URL(page.url()).pathname).toBe(north)
        await page
          .getByRole("heading", { name: "Organization profile", exact: true })
          .waitFor({ timeout: 5000 })
        await header.waitFor()
        if (viewPaths) {
          await verifyContextNavigation(page, {
            settingsPath: north,
            peoplePath: `/organization/${slugPrefix}profile-north/${peopleSegment}`,
            listPath
          })
        }
        expect((await readMemberships()).activeOrganizationId).toBe(
          before.activeOrganizationId
        )

        const name = page.getByRole("textbox", { name: "Name", exact: true })
        const slug = page.getByRole("textbox", { name: "Slug", exact: true })
        await expect.poll(() => name.inputValue()).toBe("North Profile")
        const renameWithoutSlug = async () => {
          expect.soft(await slug.count()).toBe(0)
          const banner = page
            .getByRole("heading", { name: "North Profile", exact: true })
            .locator("..")
          expect(
            await banner
              .getByText(`${slugPrefix}profile-north`, { exact: true })
              .count()
          ).toBe(0)
          await name.fill("North Profile HQ")
          const saved = post()
          await name.press("Enter")
          const response = await saved
          expect(response.status()).toBe(200)
          expect.soft(response.request().postDataJSON()).toEqual({
            action: "update",
            name: "North Profile HQ"
          })
          await page
            .getByRole("heading", { name: "North Profile HQ", exact: true })
            .waitFor()
          expect(page.url()).toBe(`${site.origin}${north}`)
          expect((await readMemberships()).organizations).toContainEqual(
            expect.objectContaining({ id: target.id, slug: "profile-north" })
          )
          expect((await readMemberships()).activeOrganizationId).toBe(
            before.activeOrganizationId
          )
        }
        if (hideSlug) {
          await renameWithoutSlug()
          return
        }
        expect(await slug.inputValue()).toBe("")
        expect(await slug.getAttribute("placeholder")).toBe("organization-slug")
        expect(
          await slug.evaluate((input) =>
            input.matches(":placeholder-shown:optional")
          )
        ).toBe(true)
        expect(await slug.locator("..").innerText()).toBe("")
        const checkHiddenLogo = async (expectedLogo: string) => {
          await verifyHiddenLogo(page, { header, storedLogo: expectedLogo })
          const billing = page.getByRole("textbox", {
            name: "Billing code",
            exact: true
          })
          expect(await billing.inputValue()).toBe(initialBillingCode)
          await billing.fill("NORTH-43")
          const saved = post()
          await name.fill("North Profile HQ")
          await name.press("Enter")
          const response = await saved
          expect(response.status()).toBe(200)
          expect(response.request().postDataJSON()).toStrictEqual({
            action: "update",
            name: "North Profile HQ",
            billingCode: "NORTH-43"
          })
          expect(await slug.inputValue()).toBe("")
          const read = await page.request.get(`${site.origin}${profileApi}`)
          expect(read.status()).toBe(200)
          expect(await read.json()).toMatchObject({
            id: target.id,
            name: "North Profile HQ",
            slug: "profile-north",
            logo: expectedLogo,
            billingCode: "NORTH-43"
          })
          expect((await readMemberships()).activeOrganizationId).toBe(
            before.activeOrganizationId
          )
          const outsider = await browser.newPage()
          await signUp(outsider, site.origin, "outsider")
          const denied = await outsider.request.post(
            `${site.origin}${profileApi}`,
            {
              headers: { Origin: site.origin },
              data: { action: "logo", logo: null }
            }
          )
          expect(denied.status()).toBe(404)
          expect(
            await (await page.request.get(`${site.origin}${profileApi}`)).json()
          ).toMatchObject({ logo: expectedLogo })
        }
        if (storedLogo !== undefined) {
          await checkHiddenLogo(storedLogo)
          return
        }
        const checkOriginalLogo = async () => {
          const existingImage = page.getByRole("img", {
            name: "North Profile logo",
            exact: true
          })
          expect(await existingImage.getAttribute("src")).toBe(
            existingFullSizeLogo
          )
          await expect
            .poll(() =>
              existingImage.evaluate(
                (element: HTMLImageElement) => element.naturalWidth
              )
            )
            .toBe(256)
          const unchanged = await page.request.get(
            `${site.origin}${profileApi}`
          )
          expect(unchanged.status()).toBe(200)
          expect(await unchanged.json()).toMatchObject({
            logo: existingFullSizeLogo
          })
        }
        if (existingFullSizeLogo !== undefined) await checkOriginalLogo()
        const logo = page.getByRole("button", {
          name: "Change logo",
          exact: true
        })
        const save = page.getByRole("button", {
          name: "Save changes",
          exact: true
        })
        expect(await page.getByText("Logo", { exact: true }).isVisible()).toBe(
          true
        )
        await verifyProfileFieldStyles(page, { name, slug, save })
        for (const width of [390, 960]) {
          await page.setViewportSize({ width, height: 844 })
          const button = { height: "28px", radius: "8px", text: "12.8px" }
          expect(await size(logo)).toStrictEqual(button)
          expect(await size(save)).toStrictEqual(button)
        }
        await name.fill("North Profile HQ")
        const checkSlugConflict = async () => {
          await slug.fill("profile-south")
          const conflict = post()
          await slug.press("Enter")
          expect((await conflict).status()).toBe(409)
          await page
            .getByRole("alert")
            .filter({ hasText: "That slug is already in use." })
            .waitFor()
          expect(await slug.inputValue()).toBe("profile-south")
          expect(await name.inputValue()).toBe("North Profile HQ")
          expect(new URL(page.url()).pathname).toBe(north)
        }
        if (viewPaths) await checkSlugConflict()
        await slug.fill("profile-north-hq")
        const rename = post()
        await slug.press("Enter")
        const renamedResponse = await rename
        expect(renamedResponse.status()).toBe(200)
        expect(renamedResponse.request().postDataJSON()).toStrictEqual({
          action: "update",
          name: "North Profile HQ",
          slug: "profile-north-hq"
        })
        expect((await readMemberships()).organizations).toContainEqual(
          expect.objectContaining({ id: target.id, slug: "profile-north-hq" })
        )
        await page.waitForURL(`${site.origin}${renamed}`)
        await expect.poll(() => slug.inputValue()).toBe("")
        await page.reload()
        await expect.poll(() => name.inputValue()).toBe("North Profile HQ")
        expect(await slug.inputValue()).toBe("")
        expect(
          await slug.evaluate((input) => input.matches(":placeholder-shown"))
        ).toBe(true)
        await page
          .getByRole("heading", { name: "North Profile HQ", exact: true })
          .waitFor()
        const checkRenamedNavigation = async () => {
          const nav = page.getByRole("navigation", {
            name: "Organization",
            exact: true
          })
          expect(
            await nav
              .getByRole("link", { name: "Settings", exact: true })
              .getAttribute("href")
          ).toBe(renamed)
          expect(
            await nav
              .getByRole("link", { name: "People", exact: true })
              .getAttribute("href")
          ).toBe(`/organization/${slugPrefix}profile-north-hq/${peopleSegment}`)
        }
        if (viewPaths) await checkRenamedNavigation()
        const openedHeader = page.getByRole("button", {
          name: "Switch organization: North Profile HQ"
        })
        await openedHeader.press("ArrowDown")
        const menu = page.getByRole("menuitem", {
          name: "South Profile",
          exact: true
        })
        await menu.waitFor()
        await menu.press("Escape")
        expect((await readMemberships()).activeOrganizationId).toBe(
          before.activeOrganizationId
        )

        const picker = page.waitForEvent("filechooser")
        if (existingFullSizeLogo !== undefined) {
          await page
            .getByRole("button", { name: "Upload logo", exact: true })
            .press("Enter")
        } else {
          await logo.press("ArrowDown")
          await page
            .getByRole("menuitem", { name: "Upload logo", exact: true })
            .press("Enter")
        }
        const uploaded = post()
        await (
          await picker
        ).setFiles(
          await syntheticPng(page, {
            width: 384,
            height: 300,
            centeredCrop: true
          })
        )
        const uploadResponse = await uploaded
        expect(uploadResponse.status()).toBe(200)
        const confirmedLogo: unknown = await uploadResponse.json()
        expect(confirmedLogo).toMatchObject({
          id: target.id,
          logo: expect.stringMatching(/^data:image\/png;base64,/u)
        })
        const image = page.getByRole("img", {
          name: "North Profile HQ logo",
          exact: true
        })
        const pixels = () =>
          image.evaluate((element: HTMLImageElement) => [
            element.naturalWidth,
            element.naturalHeight
          ])
        await page.reload()
        await expect.poll(pixels).toEqual([expectedLogoSide, expectedLogoSide])
        expect(confirmedLogo).toMatchObject({
          logo: await image.getAttribute("src")
        })
        expect(
          await image.evaluate((element: HTMLImageElement) => {
            const canvas = document.createElement("canvas")
            canvas.width = element.naturalWidth
            canvas.height = element.naturalHeight
            const context = canvas.getContext("2d")
            if (!context) throw new Error("Canvas unavailable")
            context.drawImage(element, 0, 0)
            return [2, canvas.width - 3].map((x) =>
              globalThis.Array.from(context.getImageData(x, 2, 1, 1).data)
            )
          })
        ).toStrictEqual([
          [255, 0, 0, 255],
          [0, 255, 0, 255]
        ])
        expect(await size(image)).toMatchObject({ height: "48px" })
        const stored = await image.getAttribute("src")
        expect(stored).toMatch(/^data:image\/png;base64,/u)
        expect(
          await page
            .locator("#app h1")
            .locator("xpath=../..")
            .locator("img")
            .getAttribute("src")
        ).toBe(stored)
        await openedHeader.press("ArrowDown")
        expect(await openedHeader.locator("img").getAttribute("src")).toBe(
          stored
        )
        expect(await menu.locator("img").count()).toBe(0)
        await menu.press("Escape")
        await page
          .getByRole("link", { name: "Organizations", exact: true })
          .click()
        const manage = page.getByRole("link", {
          name: "Manage North Profile HQ",
          exact: true
        })
        expect(
          await manage.locator("..").locator("img").getAttribute("src")
        ).toBe(stored)
        expect(
          await page
            .getByRole("link", { name: "Manage South Profile" })
            .locator("..")
            .locator("img")
            .count()
        ).toBe(0)
        await manage.click()
        await expect.poll(pixels).toEqual([expectedLogoSide, expectedLogoSide])
        await logo.press("ArrowDown")
        const removed = post()
        await page
          .getByRole("menuitem", { name: "Delete logo", exact: true })
          .press("Enter")
        expect((await removed).status()).toBe(200)
        await image.waitFor({ state: "hidden" })
        await openedHeader.waitFor()
        expect(await openedHeader.locator("img").count()).toBe(0)
        expect(
          await page
            .locator("#app h1")
            .locator("xpath=../..")
            .locator("img")
            .count()
        ).toBe(0)
        await openedHeader.press("ArrowDown")
        await menu.waitFor()
        expect(await menu.locator("img").count()).toBe(0)
        await menu.press("Escape")
        expect((await readMemberships()).activeOrganizationId).toBe(
          before.activeOrganizationId
        )

        const outsider = await browser.newPage()
        await signUp(outsider, site.origin, "outsider")
        const deniedPage = await outsider.request.get(
          `${site.origin}${renamed}`,
          { headers: { Accept: "text/html" } }
        )
        expect(deniedPage.status()).toBe(404)
        expect(await deniedPage.text()).toBe("")
        expect(
          (await outsider.request.get(`${site.origin}${profileApi}`)).status()
        ).toBe(404)

        const activate = await page.request.post(`${site.origin}${endpoint}`, {
          headers: { Origin: site.origin },
          data: { action: "switch", organizationId: target.id }
        })
        expect(activate.status()).toBe(200)
        await openedHeader.waitFor()
        expect((await readMemberships()).activeOrganizationId).toBe(target.id)
        expect(new URL(page.url()).pathname).toBe(renamed)
        const updatedActiveLogo = post()
        await page
          .getByLabel("Organization logo file", { exact: true })
          .setInputFiles(await syntheticPng(page, { width: 24, height: 16 }))
        expect((await updatedActiveLogo).status()).toBe(200)
        await expect.poll(pixels).toEqual([16, 16])
        await expect
          .poll(() => openedHeader.locator("img").getAttribute("src"))
          .toMatch(/^data:image\/png;base64,/u)
        expect(await openedHeader.locator("img").getAttribute("src")).toBe(
          await image.getAttribute("src")
        )
        expect((await readMemberships()).activeOrganizationId).toBe(target.id)

        const requests: string[] = []
        page.on("request", (request) => {
          if (
            new URL(request.url()).pathname.startsWith(`${endpoint}/profile/`)
          )
            requests.push(request.url())
        })
        const preview = page.locator("[data-logo-preview]")
        await page.addScriptTag({
          type: "module",
          content:
            organizationOptions.logo?.size === 128
              ? `import { BrowserHost } from "/@id/effect/ui/html";
          import { ChangeOrganizationLogo } from "/src/components/auth/organization/change-organization-logo.ts";
          import { renderProfileCanvas } from "/src/stories/organization/profile-canvas.ts";
          const canvas = renderProfileCanvas((host) =>
            BrowserHost.mountEffect(ChangeOrganizationLogo, {
              organizationId: "preview-acme",
              organizationOptions: { logo: { size: 128 } }
            }, host)
          );
          canvas.dataset.logoPreview = "";
          document.body.append(canvas);`
              : `import { renderChangeOrganizationLogoPreview } from "/src/stories/organization/change-organization-logo-preview.ts";
          const canvas = renderChangeOrganizationLogoPreview();
          canvas.dataset.logoPreview = "";
          document.body.append(canvas);`
        })
        const standaloneChange = preview.getByRole("button", {
          name: "Change logo"
        })
        await standaloneChange.press("ArrowDown")
        const standalonePicker = page.waitForEvent("filechooser")
        await preview
          .getByRole("menuitem", { name: "Upload logo" })
          .press("Enter")
        await (
          await standalonePicker
        ).setFiles(await syntheticPng(page, { width: 24, height: 16 }))
        const standaloneImage = preview.getByRole("img", {
          name: "Acme Labs logo"
        })
        await expect
          .poll(() =>
            standaloneImage.evaluate((element: HTMLImageElement) => [
              element.naturalWidth,
              element.naturalHeight
            ])
          )
          .toEqual([16, 16])
        if (organizationOptions.logo?.size === 128) {
          await preview
            .getByLabel("Organization logo file", { exact: true })
            .setInputFiles(
              await syntheticPng(page, { width: 384, height: 300 })
            )
        }
        await expect
          .poll(() =>
            standaloneImage.evaluate((element: HTMLImageElement) => [
              element.naturalWidth,
              element.naturalHeight
            ])
          )
          .toEqual(
            organizationOptions.logo?.size === 128 ? [128, 128] : [16, 16]
          )
        const standaloneSource = await standaloneImage.getAttribute("src")
        await preview
          .getByLabel("Organization logo file", { exact: true })
          .setInputFiles({
            name: "not-a-raster.png",
            mimeType: "image/png",
            buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
          })
        const rejected = preview.getByRole("alert")
        await rejected.waitFor()
        expect(await rejected.textContent()).toBe(
          "Choose a supported raster image that can fit as a logo."
        )
        expect(await standaloneImage.getAttribute("src")).toBe(standaloneSource)
        expect(requests).toStrictEqual([])
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  } finally {
    await rm(viteCacheDir, { recursive: true, force: true })
  }
}
