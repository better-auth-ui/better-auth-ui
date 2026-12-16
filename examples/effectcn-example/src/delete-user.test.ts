import { describe } from "vitest"

// Run the isolated SQLite contracts with the standard example suite.
describe("Delete User", async () => {
  await import("../tests/security-delete-account-api.test")
  await import("../tests/security-delete-cleanup.test")
})
