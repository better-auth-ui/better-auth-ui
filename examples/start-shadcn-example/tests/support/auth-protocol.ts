// Shared by the browser tests and the Node-side auth backend. Keep this file
// free of server imports, because the browser bundle includes it.
export const AUTH_ORIGIN = "http://localhost:3000"

export type AuthRequest = {
  url: string
  method: string
  headers: [string, string][]
  body: string | null
}

export type AuthResponse = {
  status: number
  statusText: string
  headers: [string, string][]
  body: string
}

export type TestUser = { name: string; email: string; password: string }

/** What Better Auth would email: a one-time code by type, or a reset token. */
export type MailKind =
  | "sign-in"
  | "email-verification"
  | "forget-password"
  | "change-email"
  | "reset-password"

export type SentMail = { to: string; kind: MailKind; value: string }

declare module "vitest/browser" {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- module augmentation needs an interface
  interface BrowserCommands {
    authFetch: (request: AuthRequest) => Promise<AuthResponse>
    resetAuth: () => Promise<void>
    seedUser: (user: TestUser) => Promise<void>
    signInAs: (user: TestUser) => Promise<void>
    sessionEmail: () => Promise<string | null>
    lastMail: (to: string, kind: MailKind) => Promise<string | null>
    passwordWorks: (user: TestUser) => Promise<boolean>
  }
}
