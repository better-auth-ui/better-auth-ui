---
name: better-auth-ui-effect-ui
description: "Integrate Better Auth UI with Effect UI Commands, reads, and Layers. Use for @better-auth-ui/effect-ui and copied EffectCN authentication interfaces."
license: MIT
metadata:
  library: "@better-auth-ui/effect-ui"
  framework: effect-ui
---

# Better Auth UI for Effect UI

Use the installed package exports as the authority for the API version. This skill covers the 1.7 package structure.

Use the CSS-free SDK for typed operations. Install editable views from the EffectCN registry rather than importing them from the SDK.

## Configure the application

1. Mount the Better Auth handler on the application's origin.
2. Create the vanilla client with `createAuthClient` from `better-auth/client`.
3. Create shared settings with `const authSettings = AuthSettings.layer({ authClient })`.
4. Select the Command layers required by the component. For email sign-in, use `SignInEmail.layer.pipe(Layer.provideMerge(authSettings))` with `Layer` from `effect`.
5. Provide the resulting Layer to the component before mounting it.

For several Commands, combine their static layers with `Layer.mergeAll` before providing shared settings once. `AuthSettings` supplies configuration, not Command implementations.

## Handle authentication outcomes

Pass redacted email and password values and a boolean `rememberMe` to `SignInEmail`.

Handle `Accepted`, `ChallengeRequired`, and `Rejected` separately. Continue the two-factor flow when challenged. Do not treat a challenge as a completed sign-in.

Use `SessionStatus` to read session status. Do not expect sign-in outcomes to contain a user, token, cookie, or raw server error.

Verify authorization on the server using the incoming request's session. A successful client Command does not authorize access to protected data.
