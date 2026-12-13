import { expect, test } from "vitest"
import {
  requireFixtureOptIn,
  verifyActiveSessionAtDeviceCapacity,
  verifyAvatarRasterValidation,
  verifyProfileAndEmailChanges,
  verifySessionMembership,
  verifyTrustedProxyOrigin
} from "./account-settings-api.test"

test("account settings accepts the configured proxy origin, not forwarded client origins", async () => {
  await expect(verifyTrustedProxyOrigin()).resolves.toBeUndefined()
})

test("profile changes decode supported avatar formats and reject broken bytes atomically", async () => {
  await expect(verifyAvatarRasterValidation()).resolves.toBeUndefined()
})

test("the current session can be removed at device capacity without revoking other accounts", async () => {
  await expect(verifyActiveSessionAtDeviceCapacity()).resolves.toBeUndefined()
})

test("account operations require explicit local fixture opt-in", async () => {
  await expect(requireFixtureOptIn()).resolves.toBeUndefined()
})

test("profile and new-email ownership are bounded, private, and persisted by Better Auth", async () => {
  await expect(verifyProfileAndEmailChanges()).resolves.toBeUndefined()
})

test("switch and remove require a current session and a Better Auth device membership", async () => {
  await expect(verifySessionMembership()).resolves.toBeUndefined()
})
