import tailwindcss from "@tailwindcss/vite"
import { Array, Predicate } from "effect"
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile
} from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { delimiter, join, resolve as resolvePath } from "node:path"
import { chromium, type Browser, type Locator } from "playwright"
import { build, preview } from "vite"

const example = resolvePath(import.meta.dirname, "..")
const workspace = resolvePath(example, "../..")
const modules = join(workspace, "node_modules")
const namespacePath = "/r/effectcn/namespace/"
const tailwindEntry = "src/index.css"
const baseCss = '@import "tailwindcss";\n'
const cases = [
  { item: "organization-plugin", profile: true, danger: true },
  { item: "organization-profile", profile: true, danger: false },
  { item: "organization-danger-zone", profile: false, danger: true }
] as const
type Install = (typeof cases)[number]
type Mode = "light" | "dark"

function object(value: unknown) {
  assert.ok(Predicate.isObjectKeyword(value))
  return value
}
function field<K extends string>(value: unknown, key: K) {
  assert.ok(Predicate.hasProperty(value, key), `Missing ${key}`)
  return value[key]
}
const json = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, "utf8"))
const writeJson = (path: string, value: unknown) =>
  writeFile(path, `${JSON.stringify(value, null, 2)}\n`)

async function buildRegistry(scratch: string) {
  // Use the production named output of the same builder as the organization install check.
  const staged = join(scratch, "examples/effectcn-example")
  await mkdir(join(staged, "scripts"), { recursive: true })
  await mkdir(join(staged, "src"), { recursive: true })
  await Promise.all([
    copyFile(
      join(example, "scripts/build-registry.ts"),
      join(staged, "scripts/build-registry.ts")
    ),
    symlink(modules, join(staged, "node_modules"), "junction"),
    cp(join(example, "src/components"), join(staged, "src/components"), {
      recursive: true
    }),
    cp(join(example, "src/ui"), join(staged, "src/ui"), { recursive: true }),
    cp(join(example, "src/lib"), join(staged, "src/lib"), { recursive: true }),
    cp(
      join(example, "src/styles/registry"),
      join(staged, "src/styles/registry"),
      { recursive: true }
    ),
    copyFile(
      join(example, "src/organization-route-config.ts"),
      join(staged, "src/organization-route-config.ts")
    )
  ])
  execFileSync("node", ["scripts/build-registry.ts"], {
    cwd: staged,
    timeout: 20_000
  })
}

// shadcn re-requests explicit npm versions even for preinstalled modules.
// Match the existing organization install check: verify pinned local versions and reject network installs.
async function prepareOfflineNpm(scratch: string) {
  const bin = join(scratch, "bin")
  await mkdir(bin)
  await writeJson(join(bin, "package.json"), { type: "commonjs" })
  await writeFile(
    join(bin, "npm"),
    `#!/usr/bin/env node
const assert = require("node:assert/strict")
const path = require("node:path")
const cwd = process.cwd()
const { dependencies } = require(path.join(cwd, "package.json"))
const [command, delimiter, ...specs] = process.argv.slice(2)
assert.equal(command, "install")
assert.equal(delimiter, "--")
for (const spec of specs) {
  const separator = spec.lastIndexOf("@")
  assert.ok(separator > 0, spec)
  const name = spec.slice(0, separator)
  const version = spec.slice(separator + 1)
  assert.equal(dependencies[name], version, spec)
  assert.equal(require(path.join(cwd, "node_modules", name, "package.json")).version, version, spec)
}
`,
    { mode: 0o755 }
  )
  return bin
}

async function registryMirror(scratch: string) {
  const registry = join(scratch, "apps/docs/public", namespacePath)
  const requested = new Set<string>()
  const server = createServer((request, response) => {
    const path = request.url ?? ""
    if (request.method !== "GET") {
      response.writeHead(405).end()
      return
    }
    if (path === "/r/colors/neutral.json") {
      response.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({
          inlineColors: { light: {}, dark: {} },
          cssVars: {},
          inlineColorsTemplate: "",
          cssVarsTemplate: ""
        })
      )
      return
    }
    const file = path.startsWith(namespacePath)
      ? path.slice(namespacePath.length)
      : ""
    if (!/^[a-z-]+\.json$/u.test(file)) {
      response.writeHead(404).end()
      return
    }
    void readFile(join(registry, file)).then(
      (content) => {
        requested.add(file.slice(0, -5))
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(content)
      },
      () => response.writeHead(404).end()
    )
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  assert.ok(address && typeof address === "object")
  return { server, requested, origin: `http://127.0.0.1:${address.port}` }
}

async function installConsumer(
  install: Install,
  {
    scratch,
    origin,
    bin,
    fixture
  }: {
    readonly scratch: string
    readonly origin: string
    readonly bin: string
    readonly fixture: string
  }
) {
  const root = join(scratch, install.item)
  await mkdir(join(root, "src"), { recursive: true })
  const exampleConfig = object(await json(join(example, "components.json")))
  const publishedNamespace = field(
    field(exampleConfig, "registries"),
    "@better-auth-ui"
  )
  assert.ok(typeof publishedNamespace === "string")
  assert.equal(
    publishedNamespace,
    `https://better-auth-ui.com${namespacePath}{name}.json`
  )
  const aliases = {
    components: "@/components",
    ui: "@/components/ui",
    utils: "@/lib/utils",
    lib: "@/lib",
    hooks: "@/hooks"
  }
  const dependencies = {
    effect: "4.2.0",
    "tailwind-merge": "3.4.0",
    tailwindcss: "4.3.2",
    "@fontsource-variable/geist": "5.3.0"
  }
  for (const [name, version] of Object.entries(dependencies)) {
    const source =
      name === "tailwindcss" || name === "tailwind-merge"
        ? join(example, "node_modules", name)
        : join(modules, name)
    assert.equal(
      field(await json(join(source, "package.json")), "version"),
      version,
      name
    )
    const target = join(root, "node_modules", name)
    await mkdir(resolvePath(target, ".."), { recursive: true })
    await symlink(source, target, "junction")
  }
  await Promise.all([
    writeJson(join(root, "package.json"), {
      name: `installed-${install.item}`,
      private: true,
      type: "module",
      packageManager: "npm@11.0.0",
      dependencies
    }),
    writeJson(join(root, "components.json"), {
      ...exampleConfig,
      aliases,
      tailwind: {
        ...object(field(exampleConfig, "tailwind")),
        css: tailwindEntry
      },
      registries: {
        "@better-auth-ui": publishedNamespace.replace(
          "https://better-auth-ui.com",
          origin
        )
      }
    }),
    writeJson(join(root, "tsconfig.json"), {
      compilerOptions: { paths: { "@/*": ["./src/*"] } }
    }),
    writeFile(join(root, tailwindEntry), baseCss)
  ])
  const name = `@better-auth-ui/${install.item}`
  const cli = join(modules, "shadcn/dist/index.js")
  const child = spawn("node", [cli, "add", name, "--yes"], {
    cwd: root,
    stdio: "inherit",
    signal: AbortSignal.timeout(30_000),
    env: {
      PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
      HOME: scratch,
      TMPDIR: scratch,
      REGISTRY_URL: `${origin}/r`,
      NO_COLOR: "1"
    }
  })
  await checkedExit(child, `shadcn add ${name}`)
  console.log(`shadcn add ${name} --yes (exit 0)`)
  await Promise.all([
    writeFile(
      join(root, "index.html"),
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>Installed Organization Settings</title><script>document.documentElement.dataset.mode = new URLSearchParams(location.search).get("mode")</script><main class="mx-auto grid w-full max-w-3xl gap-4 p-4 md:gap-6 md:p-6">${install.profile ? '<div id="profile"></div>' : ""}${install.danger ? '<div id="danger"></div>' : ""}</main><script type="module" src="/src/main.ts"></script></html>`
    ),
    writeFile(
      join(root, "src/main.ts"),
      fixture
        .replace(
          /\/\/ PROFILE\n([\s\S]*?)\/\/ END PROFILE/u,
          install.profile ? "$1" : ""
        )
        .replace(
          /\/\/ DANGER\n([\s\S]*?)\/\/ END DANGER/u,
          install.danger ? "$1" : ""
        )
    )
  ])
  return root
}

function checkedExit(child: ReturnType<typeof spawn>, label: string) {
  return new Promise<void>((resolve, reject) => {
    child.once("error", reject)
    child.once("close", (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${label}: ${code ?? signal}`))
    })
  })
}

function measure(locator: Locator) {
  return locator.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    const css = getComputedStyle(element)
    return {
      x,
      y,
      width,
      height,
      display: css.display,
      direction: css.flexDirection,
      gap: css.gap,
      padding: [
        css.paddingTop,
        css.paddingRight,
        css.paddingBottom,
        css.paddingLeft
      ],
      margin: [css.marginTop, css.marginBottom],
      color: css.color,
      background: css.backgroundColor,
      border: css.borderTopColor,
      borderWidth: css.borderTopWidth,
      radius: css.borderTopLeftRadius,
      fontSize: css.fontSize,
      lineHeight: css.lineHeight,
      shadow: css.boxShadow
    }
  })
}

async function observe(
  browser: Browser,
  {
    origin,
    install,
    width,
    mode
  }: {
    readonly origin: string
    readonly install: Install
    readonly width: number
    readonly mode: Mode
  }
) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    colorScheme: mode,
    serviceWorkers: "block"
  })
  const errors: string[] = []
  const blocked: string[] = []
  try {
    await context.route("**/*", (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (
        request.method() === "GET" &&
        url.origin === origin &&
        (url.pathname === "/" || url.pathname.startsWith("/assets/"))
      )
        return route.continue()
      blocked.push(`${request.method()} ${url.origin}${url.pathname}`)
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    page.on("pageerror", (error) => errors.push(error.message))
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    await page.goto(`${origin}/?mode=${mode}`)
    if (install.profile)
      await page
        .getByRole("button", { name: "Save changes", exact: true })
        .waitFor()
    if (install.danger)
      await page
        .getByRole("button", { name: "Delete organization", exact: true })
        .waitFor()
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    const theme = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement)
      return {
        mode: document.documentElement.dataset["mode"],
        scheme: css.colorScheme,
        card: css.getPropertyValue("--card").trim(),
        input: css.getPropertyValue("--input").trim(),
        destructive: css.getPropertyValue("--destructive").trim(),
        overflow: document.documentElement.scrollWidth - window.innerWidth
      }
    })
    assert.equal(theme.mode, mode)
    assert.equal(theme.overflow, 0)
    const body = await measure(page.locator("body"))
    const profile = install.profile
      ? await (async () => {
          const host = page.locator("#profile")
          const heading = host.getByRole("heading", {
            name: "Organization profile",
            exact: true
          })
          const form = host.getByRole("form", { name: "Organization profile" })
          const name = form.getByRole("textbox", { name: "Name", exact: true })
          const slug = form.getByRole("textbox", { name: "Slug", exact: true })
          const save = form.getByRole("button", {
            name: "Save changes",
            exact: true
          })
          const logo = host.getByRole("button", {
            name: "Change logo",
            exact: true
          })
          const slugLabel = form.locator("label").filter({ hasText: /^Slug$/u })
          const slugField = slug.locator(
            "xpath=ancestor::*[.//label[normalize-space(.)='Slug'] or self::label][1]"
          )
          assert.equal(await name.inputValue(), "North Studio")
          assert.deepEqual(
            {
              value: await slug.inputValue(),
              placeholder: await slug.getAttribute("placeholder"),
              placeholderShown: await slug.evaluate((el) =>
                el.matches(":placeholder-shown")
              ),
              visibleFieldText: (await slugField.innerText()).trim()
            },
            {
              value: "",
              placeholder: "organization-slug",
              placeholderShown: true,
              visibleFieldText: "Slug"
            },
            "Initial Slug must show only its placeholder, with no visible prefix or addon"
          )
          const slugControl = await measure(slug)
          const slugFrame =
            slugControl.borderWidth === "0px"
              ? await measure(slug.locator(".."))
              : slugControl
          for (const control of [name, slug, save, logo]) {
            await control.waitFor()
            assert.ok(await control.isEnabled())
          }
          return {
            heading: await measure(heading),
            card: await measure(host.locator('[data-slot="card"]')),
            content: await measure(host.locator('[data-slot="card-content"]')),
            name: await measure(name),
            slug: slugControl,
            nameLabel: await measure(
              form.locator("label").filter({ hasText: /^Name$/u })
            ),
            slugLabel: await measure(slugLabel),
            slugFrame,
            save: await measure(save),
            logo: await measure(logo)
          }
        })()
      : undefined
    const danger = install.danger
      ? await (async () => {
          const host = page.locator("#danger")
          const heading = host.getByRole("heading", {
            name: "Danger zone",
            exact: true
          })
          const leave = host.getByRole("button", {
            name: "Leave organization",
            exact: true
          })
          const remove = host.getByRole("button", {
            name: "Delete organization",
            exact: true
          })
          for (const button of [leave, remove]) {
            await button.waitFor()
            assert.ok(await button.isEnabled())
          }
          return {
            heading: await measure(heading),
            card: await measure(host.locator('[data-slot="card"]')),
            content: await measure(host.locator('[data-slot="card-content"]')),
            leave: await measure(leave),
            remove: await measure(remove),
            leaveRow: await measure(leave.locator("..")),
            removeRow: await measure(remove.locator("..")),
            separator: await measure(
              host.locator('[data-orientation="horizontal"]')
            )
          }
        })()
      : undefined
    assert.deepEqual(errors, [], "Browser errors")
    assert.deepEqual(blocked, [], "Non-asset browser requests")
    return { width, mode, theme, body, profile, danger }
  } catch (cause) {
    throw new Error(
      JSON.stringify({ item: install.item, width, mode, errors, blocked }),
      { cause }
    )
  } finally {
    await context.close()
  }
}

async function render(
  root: string,
  browser: Browser,
  install: Install,
  injectedOnly: boolean
) {
  await build({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "warn",
    plugins: [tailwindcss()]
  })
  const server = await preview({
    root,
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "warn",
    preview: { host: "127.0.0.1", port: 0 }
  })
  try {
    const address = server.httpServer.address()
    assert.ok(address && typeof address === "object")
    const origin = `http://127.0.0.1:${address.port}`
    if (injectedOnly)
      return [
        await observe(browser, { origin, install, width: 390, mode: "dark" })
      ]
    const observations = []
    for (const width of [390, 1280]) {
      for (const mode of ["light", "dark"] as const) {
        observations.push(
          await observe(browser, { origin, install, width, mode })
        )
      }
    }
    return observations
  } finally {
    await server.close()
  }
}

type Observation = Awaited<ReturnType<typeof observe>>
type Box = Awaited<ReturnType<typeof measure>>
const geometry = (box: Box) => {
  const {
    color: _color,
    background: _background,
    border: _border,
    shadow: _shadow,
    ...rest
  } = box
  return rest
}
const sectionGeometry = (
  section:
    | NonNullable<Observation["profile"] | Observation["danger"]>
    | undefined
) =>
  section &&
  Object.fromEntries(
    Array.map(Object.entries(section), ([key, box]) => [key, geometry(box)])
  )

function assertStyles(observations: readonly Observation[]) {
  const [mobileLight, mobileDark, wideLight, wideDark] = observations
  assert.ok(mobileLight && mobileDark && wideLight && wideDark)
  for (const [light, dark] of [
    [mobileLight, mobileDark],
    [wideLight, wideDark]
  ] as const) {
    assert.equal(light.theme.scheme, "light")
    assert.equal(dark.theme.scheme, "dark")
    for (const token of ["card", "input", "destructive"] as const) {
      assert.ok(
        light.theme[token] && dark.theme[token],
        `Missing Nova token: ${token}`
      )
      assert.notEqual(
        light.theme[token],
        dark.theme[token],
        `Nova ${token} does not switch modes`
      )
    }
    assert.notEqual(light.body.background, dark.body.background)
    for (const kind of ["profile", "danger"] as const) {
      assert.deepEqual(
        sectionGeometry(light[kind]),
        sectionGeometry(dark[kind]),
        `${kind} geometry should be stable across modes`
      )
      if (light[kind] && dark[kind]) {
        assert.notEqual(light[kind].card.background, dark[kind].card.background)
        assert.notEqual(dark[kind].card.background, dark.body.background)
      }
    }
    if (light.profile && dark.profile) {
      assert.notEqual(light.profile.name.border, dark.profile.name.border)
      assert.notEqual(
        light.profile.slugFrame.border,
        dark.profile.slugFrame.border
      )
      for (const { name, slug, slugFrame } of [light.profile, dark.profile]) {
        assert.ok(slug.width > 0)
        assert.equal(slugFrame.width, name.width)
        assert.equal(slugFrame.borderWidth, name.borderWidth)
        assert.equal(name.height, 32)
        assert.equal(slugFrame.height, 32)
        assert.equal(slug.height, 32)
        assert.equal(name.radius, "10px")
        assert.equal(slugFrame.radius, "10px")
      }
    }
    if (light.danger && dark.danger) {
      assert.notEqual(light.danger.leave.color, dark.danger.leave.color)
      assert.notEqual(light.danger.remove.color, dark.danger.remove.color)
      for (const { leave, remove, separator } of [light.danger, dark.danger]) {
        for (const button of [leave, remove]) {
          assert.equal(button.height, 28)
          assert.equal(button.radius, "8px")
          assert.equal(button.fontSize, "12.8px")
        }
        assert.equal(separator.height, 1)
      }
    }
  }
  if (mobileLight.profile && wideLight.profile) {
    assert.ok(wideLight.profile.name.width > mobileLight.profile.name.width)
    assert.ok(
      wideLight.profile.slugFrame.width > mobileLight.profile.slugFrame.width
    )
  }
  if (mobileLight.danger && wideLight.danger) {
    assert.equal(mobileLight.danger.leaveRow.direction, "column")
    assert.equal(wideLight.danger.leaveRow.direction, "row")
    assert.ok(
      mobileLight.danger.leaveRow.height > wideLight.danger.leaveRow.height
    )
    assert.ok(
      mobileLight.danger.removeRow.height > wideLight.danger.removeRow.height
    )
  }
}

async function documentedNovaImports() {
  const styling = await readFile(
    new URL(
      "../../../apps/docs/content/docs/effectcn/concepts/styling.mdx",
      import.meta.url
    ),
    "utf8"
  )
  const section =
    styling.split(/^## /mu).find((head) => /^Radix Nova\r?\n/u.test(head)) ?? ""
  const imports = /^```css\r?\n([\s\S]*?)^```[ \t]*$/mu.exec(section)?.[1]
  assert.ok(
    imports,
    "Expected a CSS fence in the Styling guide's Radix Nova section"
  )
  assert.match(
    imports,
    /^(?:@import "\.\/styles\/registry\/[a-z-]+\.css";\r?\n)+$/u
  )
  console.log(
    `Nova styling prerequisite (Styling guide → Radix Nova): after Tailwind in ${tailwindEntry}, import the installed CSS:\n${imports.trimEnd()}`
  )
  return imports
}

export async function verifyOrganizationSettingsInstall() {
  const scratch = await mkdtemp(
    join(tmpdir(), "organization-settings-installed-")
  )
  try {
    const shadcn = field(
      await json(join(modules, "shadcn/package.json")),
      "version"
    )
    assert.ok(typeof shadcn === "string")
    assert.equal(
      shadcn,
      field(
        field(await json(join(example, "package.json")), "devDependencies"),
        "shadcn"
      )
    )
    const fixture = await readFile(
      new URL(
        "fixtures/organization-settings-style/mount.ts.template",
        import.meta.url
      ),
      "utf8"
    )
    const novaImports = await documentedNovaImports()
    await buildRegistry(scratch)
    const bin = await prepareOfflineNpm(scratch)
    const mirror = await registryMirror(scratch)
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch({
        ...(executablePath && { executablePath }),
        args: ["--disable-background-networking"]
      })
      try {
        const matrix = new Map<string, Observation[]>()
        console.log(`shadcn ${shadcn}; Chromium ${browser.version()}`)
        for (const install of cases) {
          mirror.requested.clear()
          const root = await installConsumer(install, {
            scratch,
            origin: mirror.origin,
            bin,
            fixture
          })
          for (const item of [
            install.item,
            "nova",
            ...(install.profile ? ["organization-profile"] : []),
            ...(install.danger ? ["organization-danger-zone"] : [])
          ]) {
            assert.ok(
              mirror.requested.has(item),
              `Named install did not fetch ${item}`
            )
          }
          assert.equal(
            mirror.requested.has("organization-plugin"),
            install.item === "organization-plugin"
          )
          const installedCss = await readFile(join(root, tailwindEntry), "utf8")
          const [raw] = await render(root, browser, install, true)
          assert.ok(raw)
          const isInjected =
            raw.theme.scheme === "dark" &&
            !!raw.theme.card &&
            !!raw.theme.input &&
            !!raw.theme.destructive
          console.log(
            JSON.stringify({
              item: install.item,
              registryCss: {
                entryChanged: installedCss !== baseCss,
                tokensApplied: isInjected,
                dark: raw.theme
              }
            })
          )
          if (!isInjected)
            await writeFile(
              join(root, tailwindEntry),
              `${installedCss.trimEnd()}\n${novaImports}`
            )
          const observations = await render(root, browser, install, false)
          console.log(
            JSON.stringify({
              item: install.item,
              styledCss: {
                source: isInjected ? "registry" : "documented imports",
                dark: observations[1]?.theme
              }
            })
          )
          for (const observation of observations) {
            if (install.item !== "organization-plugin") continue
            console.log(JSON.stringify({ item: install.item, ...observation }))
          }
          assertStyles(observations)
          matrix.set(install.item, observations)
        }
        const grouped = matrix.get("organization-plugin") ?? []
        for (const [index, observation] of grouped.entries()) {
          for (const [kind, item] of [
            ["profile", "organization-profile"],
            ["danger", "organization-danger-zone"]
          ] as const) {
            const standalone = matrix.get(item)?.[index]?.[kind]
            const installed = observation[kind]
            assert.ok(standalone && installed)
            const withoutPosition = (section: typeof installed) =>
              Object.fromEntries(
                Array.map(Object.entries(section), ([key, box]) => [
                  key,
                  {
                    ...box,
                    x: box.x - section.heading.x,
                    y: box.y - section.heading.y
                  }
                ])
              )
            assert.deepEqual(
              withoutPosition(standalone),
              withoutPosition(installed),
              `${item}: grouped and standalone style differ at ${observation.width}/${observation.mode}`
            )
          }
        }
        console.log(
          "3 named clean installs; 3 injection probes and 12 styled Chromium observations; grouped/standalone computed styles match"
        )
      } finally {
        await browser.close()
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        mirror.server.close((error) => {
          if (error) reject(error)
          else resolve()
        })
      })
    }
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

async function runBrowserSuite() {
  const runner = await mkdtemp(join(tmpdir(), "organization-settings-vitest-"))
  try {
    const vitest = join(example, "node_modules/vitest")
    await mkdir(join(runner, "node_modules"))
    await mkdir(join(runner, "tests"))
    const config = "vitest.browser.config.ts"
    const testName = "organization-settings-registry.browser.test.ts"
    await Promise.all([
      writeJson(join(runner, "package.json"), {
        private: true,
        type: "module"
      }),
      symlink(vitest, join(runner, "node_modules/vitest"), "junction"),
      copyFile(join(example, config), join(runner, config)),
      writeFile(
        join(runner, "tests", testName),
        `import { it } from "vitest"
import { verifyOrganizationSettingsInstall } from ${JSON.stringify(import.meta.filename)}
it("renders the named organization installs in a clean consumer", verifyOrganizationSettingsInstall)
`
      )
    ])
    const child = spawn(
      "node",
      [
        join(vitest, "vitest.mjs"),
        "run",
        "--config",
        config,
        "--no-cache",
        "--disableConsoleIntercept",
        "--testTimeout",
        "120000",
        testName
      ],
      {
        cwd: runner,
        stdio: "inherit",
        env: {
          PATH: process.env["PATH"],
          HOME: runner,
          TMPDIR: runner,
          CHROMIUM_PATH: process.env["CHROMIUM_PATH"],
          NO_COLOR: "1"
        }
      }
    )
    await checkedExit(child, "EffectCN Vitest browser runner")
  } finally {
    await rm(runner, { recursive: true, force: true })
  }
}

if (import.meta.main) await runBrowserSuite()
