import { createAuthClient } from "better-auth/client"
import { siweClient } from "better-auth/client/plugins"
import { siwePlugin } from "@better-auth-ui/core/plugins/siwe"
import { expect, it, vi } from "vitest"
import { signInSiwe, type SiweClient } from "../src/siwe"

it.each([
  ["matching session", "owner", "proof-session", "SignedIn"],
  ["old session", "owner", "old-session", "Unavailable"],
  ["different owner", "other", "proof-session", "Unavailable"]
] as const)("confirms %s before sign-in", async (_, owner, token, expected) => {
  const wallet = { address: "0xabc", chainId: 1 }
  const connector = {
    id: "local",
    label: "Fixture",
    connect: () => Promise.resolve(wallet),
    signMessage: vi
      .fn<() => Promise<string>>()
      .mockResolvedValue("fixture-signature")
  }
  const options = siwePlugin({
    connector,
    domain: "localhost",
    uri: "http://localhost"
  })
  const client = {
    siwe: {
      nonce: () => Promise.resolve({ nonce: "nonce1234" }),
      verify: vi.fn<SiweClient["siwe"]["verify"]>().mockResolvedValue({
        success: true,
        token: "proof-session",
        user: { id: "owner", walletAddress: wallet.address, chainId: 1 }
      })
    },
    getSession: vi.fn<SiweClient["getSession"]>().mockResolvedValue({
      data: { session: { token, userId: owner }, user: { id: owner } },
      error: null
    })
  }
  const signal = new AbortController().signal
  expect(
    await signInSiwe(client, {
      options,
      email: "  test@localhost.test  ",
      signal
    })
  ).toBe(expected)
  expect(client.siwe.verify).toHaveBeenCalledWith(
    expect.objectContaining({
      email: "test@localhost.test",
      message: expect.stringContaining("Nonce: nonce1234")
    })
  )
  expect(client.getSession).toHaveBeenCalledWith(
    expect.objectContaining({
      query: { disableCookieCache: true, disableRefresh: true }
    })
  )
})

it("does not verify or read a session after wallet rejection", async () => {
  const verify = vi.fn<SiweClient["siwe"]["verify"]>()
  const getSession = vi.fn<SiweClient["getSession"]>()
  const options = siwePlugin({
    domain: "localhost",
    uri: "http://localhost",
    connector: {
      id: "local",
      label: "Local",
      connect: () => Promise.resolve({ address: "0xabc", chainId: 1 }),
      signMessage: () => Promise.reject({ code: 4001 })
    }
  })
  expect(
    await signInSiwe(
      {
        siwe: { nonce: () => Promise.resolve({ nonce: "nonce1234" }), verify },
        getSession
      },
      { options, email: "", signal: new AbortController().signal }
    )
  ).toBe("Cancelled")
  expect(verify).not.toHaveBeenCalled()
  expect(getSession).not.toHaveBeenCalled()
})

it("uses the installed SIWE client and fresh get-session endpoint without network", async () => {
  const paths: string[] = []
  const client = createAuthClient({
    baseURL: "http://localhost",
    plugins: [siweClient()],
    fetchOptions: {
      customFetchImpl(input) {
        const url = new URL(
          input instanceof Request ? input.url : input.toString()
        )
        expect(url.origin).toBe("http://localhost")
        paths.push(url.pathname)
        if (url.pathname.endsWith("/nonce"))
          return Promise.resolve(Response.json({ nonce: "fixture123" }))
        if (url.pathname.endsWith("/verify"))
          return Promise.resolve(
            Response.json({
              success: true,
              token: "fixture-session",
              user: { id: "owner", walletAddress: "0xabc", chainId: 1 }
            })
          )
        expect(url.searchParams.get("disableCookieCache")).toBe("true")
        return Promise.resolve(
          Response.json({
            session: { userId: "owner", token: "fixture-session" },
            user: { id: "owner" }
          })
        )
      }
    }
  })
  const options = siwePlugin({
    domain: "localhost",
    uri: "http://localhost",
    connector: {
      id: "fixture",
      label: "Fixture",
      connect: () => Promise.resolve({ address: "0xabc", chainId: 1 }),
      signMessage: () => Promise.resolve("fixture-signature")
    }
  })
  expect(
    await signInSiwe(client, {
      options,
      email: "",
      signal: new AbortController().signal
    })
  ).toBe("SignedIn")
  expect(paths).toStrictEqual([
    "/api/auth/siwe/nonce",
    "/api/auth/siwe/verify",
    "/api/auth/get-session"
  ])
})
