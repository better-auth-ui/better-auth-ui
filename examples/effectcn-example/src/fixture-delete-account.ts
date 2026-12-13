import { Layer } from "effect"
import { DeleteTransport } from "./components/auth/delete-user-plugin"
import { deleteAccountPath } from "./components/auth/security-delete-account/contract"
import type { DeleteProgress } from "./components/auth/security-delete-account/delete-form"

type Progress = typeof DeleteProgress.Type

async function deleteAccount(
  password: string | undefined,
  signal: AbortSignal
): Promise<Progress> {
  const response = await fetch(deleteAccountPath, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(password === undefined ? {} : { password }),
    signal
  })
  if (response.status === 401) {
    await response.body?.cancel()
    return "reauthentication-required"
  }
  const body: unknown = await response.json()
  if (!body || typeof body !== "object") return "failed"
  if (
    response.status === 403 &&
    "reason" in body &&
    body.reason === "reauthentication-required"
  ) {
    return "reauthentication-required"
  }
  if (
    response.status === 200 &&
    "confirmed" in body &&
    body.confirmed === false &&
    "verificationSent" in body &&
    body.verificationSent === true
  )
    return "verification-sent"
  return response.status === 200 &&
    "confirmed" in body &&
    body.confirmed === true
    ? "deleted"
    : "failed"
}

export const fixtureDeleteLayer = Layer.succeed(DeleteTransport, {
  async read(signal, verification) {
    const response = await fetch(deleteAccountPath, {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal
    })
    if (response.status === 401) return "signed-out"
    if (response.status !== 200) throw new Error("Account unavailable")
    const body: unknown = await response.json()
    if (
      !body ||
      typeof body !== "object" ||
      !("needsPassword" in body) ||
      typeof body.needsPassword !== "boolean" ||
      ("verification" in body && body.verification === true) !== verification
    )
      throw new Error("Unexpected account status")
    return body.needsPassword
  },
  submit: deleteAccount
})
