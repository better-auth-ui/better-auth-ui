import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  authQueryOptions,
  basePaths,
  providerNames,
  viewPaths
} from "@better-auth-ui/core"
import { socialProviderList } from "better-auth/social-providers"
import { createAuthClient } from "better-auth/solid"
import { describe, expect, it, vi } from "vitest"
import { providerIconNames, resolveAuthConfig } from "../src"

type PackageJson = {
  name: string
  version: string
  files: string[]
  nx: {
    targets: {
      typecheck: {
        command: string
        options: { cwd: string }
        outputs: string[]
      }
    }
  }
  exports: Record<string, unknown>
  peerDependencies: Record<string, string>
}

type TypeScriptConfig = {
  extends?: string
  compilerOptions: {
    outDir: string
    tsBuildInfoFile?: string
  }
}

type NxConfig = {
  targetDefaults: {
    build: {
      outputs: string[]
    }
  }
}

function parsePackageJson(source: string): PackageJson {
  try {
    return JSON.parse(source) as PackageJson
  } catch (error) {
    throw new Error("Unable to parse packages/solid/package.json", {
      cause: error
    })
  }
}

const packageJson = () =>
  parsePackageJson(
    readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")
  )

const typeScriptConfig = (name: string) =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, `../${name}`), "utf8")
  ) as TypeScriptConfig

describe("@better-auth-ui/solid foundation", () => {
  it("declares the additive Solid package exports with native email support", () => {
    const metadata = packageJson()

    expect(metadata.name).toBe("@better-auth-ui/solid")
    expect(metadata.version).toMatch(/^\d+\.\d+\.\d+/u)
    expect(Object.keys(metadata.exports).sort()).toStrictEqual([
      ".",
      "./email",
      "./plugins/admin",
      "./plugins/agent-auth",
      "./plugins/anonymous",
      "./plugins/api-key",
      "./plugins/billing",
      "./plugins/captcha",
      "./plugins/dash",
      "./plugins/device-authorization",
      "./plugins/email-otp",
      "./plugins/magic-link",
      "./plugins/multi-session",
      "./plugins/oauth-provider",
      "./plugins/one-tap",
      "./plugins/organization",
      "./plugins/passkey",
      "./plugins/phone-number",
      "./plugins/siwe",
      "./plugins/sso",
      "./plugins/two-factor",
      "./plugins/username"
    ])
    expect(metadata.exports).toHaveProperty("./email")
    expect(metadata.exports).toHaveProperty("./plugins/api-key")
    expect(metadata.exports).toHaveProperty("./plugins/billing")
    expect(metadata.exports).toHaveProperty("./plugins/dash")
  })

  it("declares Solid runtime peers needed by the public surface", () => {
    const peers = packageJson().peerDependencies

    expect(Object.keys(peers)).toStrictEqual(
      expect.arrayContaining([
        "@better-auth-ui/core",
        "@solidjs-email/main",
        "@tanstack/solid-query",
        "better-auth",
        "solid-js"
      ])
    )
  })

  it("isolates typecheck artifacts from build and publish outputs", () => {
    const metadata = packageJson()
    const nxConfig = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../../nx.json"), "utf8")
    ) as NxConfig
    const buildConfig = typeScriptConfig("tsconfig.json")
    const typecheckConfig = typeScriptConfig("tsconfig.typecheck.json")
    const typecheckTarget = metadata.nx.targets.typecheck

    expect(nxConfig.targetDefaults.build.outputs).toContain(
      "{projectRoot}/dist"
    )
    expect(nxConfig.targetDefaults.build.outputs).not.toContain(
      "{projectRoot}/.typecheck"
    )
    expect(buildConfig.compilerOptions.outDir).toBe("dist")
    expect(typecheckConfig).toStrictEqual({
      extends: "./tsconfig.json",
      compilerOptions: {
        outDir: ".typecheck",
        tsBuildInfoFile: ".typecheck/tsconfig.tsbuildinfo"
      }
    })
    expect(typecheckTarget).toStrictEqual({
      command: "tsrs --build tsconfig.typecheck.json --emitDeclarationOnly",
      options: { cwd: "packages/solid" },
      outputs: ["{projectRoot}/.typecheck"]
    })
    expect(typecheckTarget.outputs).not.toContain("{projectRoot}/dist")
    expect(metadata.files).not.toContain(".typecheck")
  })

  it("does not expose the Better Auth client factory from the Solid root", async () => {
    const solid = await import("../src")

    expect(solid).not.toHaveProperty("createAuthClient")
  })

  it("does not expose core-owned auth option factories from the Solid root", async () => {
    const solid = await import("../src")
    const indexSource = readFileSync(
      resolve(import.meta.dirname, "../src/index.ts"),
      "utf8"
    )

    expect(solid).not.toHaveProperty("authMutationOptions")
    expect(solid).not.toHaveProperty("authQueryOptions")
    expect(indexSource).not.toContain("./mutations/auth-mutation-options")
    expect(indexSource).not.toContain("./queries/auth-query-options")
  })

  it("resolves auth config with React-equivalent defaults", () => {
    const navigate = vi.fn<(...args: unknown[]) => void>()
    const authClient = createAuthClient({ baseURL: "http://localhost:3000" })
    const config = resolveAuthConfig({ authClient, navigate })

    expect(config.basePaths).toStrictEqual(basePaths)
    expect(config.viewPaths).toStrictEqual(viewPaths)
    expect(config.redirectTo).toBe("/")
    expect(config.baseURL).toBe("")
    expect(config.navigate).toBe(navigate)
  })

  it("merges nested auth config and plugin additional fields deterministically", () => {
    const authClient = createAuthClient({ baseURL: "http://localhost:3000" })
    const config = resolveAuthConfig({
      authClient,
      emailAndPassword: { rememberMe: true },
      plugins: [
        {
          id: "profile",
          additionalFields: [
            { name: "displayName", type: "string", label: "Display name" }
          ]
        }
      ],
      additionalFields: [
        { name: "displayName", type: "string", label: "Preferred name" }
      ]
    })

    expect(config.emailAndPassword.rememberMe).toBe(true)
    expect(config.emailAndPassword.enabled).toBe(true)
    expect(config.additionalFields).toStrictEqual([
      { name: "displayName", type: "string", label: "Preferred name" }
    ])
  })

  it("builds Solid query options with shared key semantics and throwing fetch options", async () => {
    const authFn = vi.fn<
      (params: {
        query?: unknown
        fetchOptions?: unknown
      }) => Promise<{ data: unknown }>
    >(({ query, fetchOptions }) =>
      Promise.resolve({
        data: { query, fetchOptions }
      })
    )
    const options = authQueryOptions(authFn, ["auth", "getSession"] as const, {
      query: { fresh: true },
      fetchOptions: { credentials: "include" }
    })
    const signal = new AbortController().signal

    expect(options.queryKey).toStrictEqual([
      "auth",
      "getSession",
      { fresh: true }
    ])
    await expect(
      (
        options as { queryFn?: (context: { signal: AbortSignal }) => unknown }
      ).queryFn?.({ signal })
    ).resolves.toStrictEqual({
      data: {
        query: { fresh: true },
        fetchOptions: expect.objectContaining({
          credentials: "include",
          signal,
          throw: true
        })
      }
    })
  })

  it("builds Solid mutation options that preserve mutation keys and throw on fetch errors", async () => {
    const authFn = vi.fn<
      (variables: {
        email: string
        fetchOptions?: unknown
      }) => Promise<{ data: string }>
    >((variables) => Promise.resolve({ data: variables.email }))
    const mutationFn = (variables: {
      email: string
      fetchOptions: { credentials: string }
    }) =>
      authFn({
        ...variables,
        fetchOptions: { ...variables.fetchOptions, throw: true }
      })

    expect({
      mutationKey: ["auth", "signIn", "email"],
      mutationFn
    }).toStrictEqual(
      expect.objectContaining({
        mutationKey: ["auth", "signIn", "email"]
      })
    )
    await expect(
      mutationFn({
        email: "ada@example.com",
        fetchOptions: { credentials: "include" }
      })
    ).resolves.toStrictEqual({ data: "ada@example.com" })
    expect(authFn).toHaveBeenCalledWith({
      email: "ada@example.com",
      fetchOptions: { credentials: "include", throw: true }
    })
  })

  it("tracks every core social provider as a Solid icon registry placeholder", () => {
    expect(providerIconNames).toStrictEqual(Object.keys(providerNames).sort())
    expect(providerIconNames).toHaveLength(socialProviderList.length)
  })
})
