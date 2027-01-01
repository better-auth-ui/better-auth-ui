import type {
  ManagedOAuthClient,
  OAuthClientManager
} from "@better-auth-ui/core/plugins/oauth-provider"

const dashboard: ManagedOAuthClient = {
  application_type: "web",
  client_id: "storybook-dashboard",
  client_id_issued_at: 1_756_800_000,
  client_name: "Storybook dashboard",
  client_uri: "https://example.com",
  redirect_uris: ["https://example.com/auth/callback"],
  scope: "openid profile email"
}

// Local display fixtures, never accepted by an authorization server.
export const storyClientManager: OAuthClientManager = {
  list: () => Promise.resolve([dashboard]),
  create: (_owner, input) =>
    Promise.resolve({
      ...input,
      client_id: "storybook-new-client",
      client_secret: "storybook-secret"
    }),
  update: (_owner, id, update) =>
    Promise.resolve({ ...dashboard, ...update, client_id: id }),
  delete: () => Promise.resolve(),
  rotateSecret: (_owner, id) =>
    Promise.resolve({
      ...dashboard,
      client_id: id,
      client_secret: "storybook-rotated-secret"
    }),
  setDisabled: (_owner, id, disabled) =>
    Promise.resolve({ ...dashboard, client_id: id, disabled })
}
