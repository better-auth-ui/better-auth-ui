import type { AdditionalFieldFormValue } from "@better-auth-ui/core"
import { QueryClient } from "@tanstack/react-query"
import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { AuthProvider } from "../src/components/auth/auth-provider"
import { SignInUsername } from "../src/components/auth/username/sign-in-username"
import { UsernameField } from "../src/components/auth/username/username-field"
import { usernamePlugin } from "../src/lib/auth/username-plugin"

// Each render gets its own QueryClient so the React Query cache doesn't
// leak across tests.
function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  })
}

// `useDebouncer({ wait: 500 })` is real-time, so availability assertions
// need to outlast the debounce window plus the mocked mutation tick.
const DEBOUNCE_TIMEOUT = 2500

/** Sleep for `ms` while still letting React flush state updates within `act`. */
async function sleep(ms: number) {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms)
    })
  })
}

// ---------------------------------------------------------------------------
// usernamePlugin (heroui) factory
// ---------------------------------------------------------------------------

describe("usernamePlugin (heroui)", () => {
  it("registers SignInUsername as the auth signIn view", () => {
    const plugin = usernamePlugin()
    expect(plugin.views.auth.signIn).toBe(SignInUsername)
  })

  it("registers UsernameField as the username additional field renderer", () => {
    const plugin = usernamePlugin()
    const usernameField = plugin.additionalFields.find(
      (field) => field.name === "username"
    )
    expect(usernameField).toHaveProperty("render", UsernameField)
  })
})

// ---------------------------------------------------------------------------
// <SignInUsername />
// ---------------------------------------------------------------------------

/**
 * Minimal `authClient` shape required by `<SignInUsername>`. The component
 * decides between `signIn.email` and `signIn.username` based on whether the
 * input looks like an email, so both surfaces are mocked.
 */
function createSignInAuthClient() {
  const username = vi.fn<
    () => Promise<{ data: Record<string, never>; error: null }>
  >(() => Promise.resolve({ data: {}, error: null }))
  const email = vi.fn<
    () => Promise<{ data: Record<string, never>; error: null }>
  >(() =>
    Promise.resolve({
      data: {},
      error: null
    })
  )

  return {
    signIn: { username, email },
    useSession: () => ({ data: null, isPending: false, error: null })
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"] & {
    signIn: { username: typeof username; email: typeof email }
  }
}

function renderSignInUsername(authClient = createSignInAuthClient()) {
  return {
    authClient,
    ...render(
      <AuthProvider
        authClient={authClient}
        navigate={() => {}}
        plugins={[usernamePlugin()]}
        queryClient={createTestQueryClient()}
      >
        <SignInUsername />
      </AuthProvider>
    )
  }
}

describe("<SignInUsername />", () => {
  it("renders the username/email and password fields", () => {
    renderSignInUsername()

    expect(screen.getByLabelText("Username")).toBeInTheDocument()
    expect(screen.getByLabelText("Password")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /sign in/iu })
    ).toBeInTheDocument()
  })

  it("uses the plugin's username/email placeholder", () => {
    renderSignInUsername()

    expect(screen.getByPlaceholderText("Username or email")).toBeInTheDocument()
  })

  it("lets the user reveal and mask the password without clearing it", async () => {
    const user = userEvent.setup()
    renderSignInUsername()

    const password = screen.getByLabelText("Password")
    await user.type(password, "password123")

    expect(password).toHaveAttribute("type", "password")
    await user.click(screen.getByRole("button", { name: "Show password" }))
    expect(password).toHaveAttribute("type", "text")
    expect(password).toHaveValue("password123")

    await user.click(screen.getByRole("button", { name: "Hide password" }))
    expect(password).toHaveAttribute("type", "password")
    expect(password).toHaveValue("password123")
  })

  it("routes non-email input to authClient.signIn.username", async () => {
    const user = userEvent.setup()
    const { authClient } = renderSignInUsername()

    await user.type(screen.getByLabelText("Username"), "alice")
    await user.type(screen.getByLabelText("Password"), "password123")
    await user.click(screen.getByRole("button", { name: /sign in/iu }))

    await waitFor(() => {
      expect(authClient.signIn.username).toHaveBeenCalledTimes(1)
    })

    expect(authClient.signIn.email).not.toHaveBeenCalled()
    expect(authClient.signIn.username).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "alice",
        password: "password123",
        fetchOptions: expect.objectContaining({ throw: true })
      })
    )
  })

  it("routes email-format input to authClient.signIn.email", async () => {
    const user = userEvent.setup()
    const { authClient } = renderSignInUsername()

    await user.type(screen.getByLabelText("Username"), "alice@example.com")
    await user.type(screen.getByLabelText("Password"), "password123")
    await user.click(screen.getByRole("button", { name: /sign in/iu }))

    await waitFor(() => {
      expect(authClient.signIn.email).toHaveBeenCalledTimes(1)
    })

    expect(authClient.signIn.username).not.toHaveBeenCalled()
    expect(authClient.signIn.email).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "alice@example.com",
        password: "password123",
        fetchOptions: expect.objectContaining({ throw: true })
      })
    )
  })
})

// ---------------------------------------------------------------------------
// <UsernameField />
// ---------------------------------------------------------------------------

/**
 * Minimal `authClient` shape required by `<UsernameField>`. The field calls
 * `authClient.isUsernameAvailable` (debounced) when the plugin is configured
 * with `isUsernameAvailable: true`.
 */
function createUsernameFieldAuthClient(
  impl: (params: {
    username: string
  }) => Promise<{ available: boolean }> = () =>
    Promise.resolve({ available: true })
) {
  const isUsernameAvailable =
    vi.fn<(params: { username: string }) => Promise<{ available: boolean }>>(
      impl
    )
  return {
    isUsernameAvailable,
    useSession: () => ({ data: null, isPending: false, error: null })
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"] & {
    isUsernameAvailable: typeof isUsernameAvailable
  }
}

function renderUsernameField(
  options: {
    authClient?: ReturnType<typeof createUsernameFieldAuthClient>
    pluginOptions?: Parameters<typeof usernamePlugin>[0]
    defaultValue?: string
  } = {}
) {
  const authClient = options.authClient ?? createUsernameFieldAuthClient()

  function ControlledUsernameField() {
    const [value, setValue] = useState<AdditionalFieldFormValue>(
      options.defaultValue ?? null
    )

    return (
      <UsernameField
        name="username"
        field={{
          name: "username",
          type: "string",
          label: "Username",
          placeholder: "Enter your username",
          inputType: "input",
          required: true,
          ...(options.defaultValue !== undefined && {
            defaultValue: options.defaultValue
          })
        }}
        value={value}
        onBlur={() => {}}
        onChange={setValue}
      />
    )
  }

  return {
    authClient,
    ...render(
      <AuthProvider
        authClient={authClient}
        navigate={() => {}}
        plugins={[usernamePlugin(options.pluginOptions)]}
        queryClient={createTestQueryClient()}
      >
        <ControlledUsernameField />
      </AuthProvider>
    )
  }
}

describe("<UsernameField />", () => {
  it("renders no availability indicator before any input", () => {
    renderUsernameField({ pluginOptions: { isUsernameAvailable: true } })

    expect(
      screen.queryByLabelText("Username is available")
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText(/username is already taken/iu)
    ).not.toBeInTheDocument()
  })

  it("seeds the input from `field.defaultValue` (user-profile case)", () => {
    renderUsernameField({
      pluginOptions: { isUsernameAvailable: true },
      defaultValue: "alice"
    })

    expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe(
      "alice"
    )
  })

  it("shows the 'available' indicator after typing a free username", async () => {
    const user = userEvent.setup()
    const { authClient } = renderUsernameField({
      authClient: createUsernameFieldAuthClient(() =>
        Promise.resolve({
          available: true
        })
      ),
      pluginOptions: { isUsernameAvailable: true }
    })

    await user.type(screen.getByLabelText("Username"), "alice")

    await waitFor(
      () => {
        expect(authClient.isUsernameAvailable).toHaveBeenCalledTimes(1)
      },
      { timeout: DEBOUNCE_TIMEOUT }
    )

    expect(authClient.isUsernameAvailable).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "alice",
        fetchOptions: expect.objectContaining({ throw: true })
      })
    )

    await waitFor(() => {
      expect(screen.getByLabelText("Username is available")).toBeInTheDocument()
    })
  })

  it("shows the 'taken' indicator when the username is unavailable", async () => {
    const user = userEvent.setup()
    renderUsernameField({
      authClient: createUsernameFieldAuthClient(() =>
        Promise.resolve({
          available: false
        })
      ),
      pluginOptions: { isUsernameAvailable: true }
    })

    await user.type(screen.getByLabelText("Username"), "taken")

    await waitFor(
      () => {
        expect(
          screen.getByLabelText(/username is already taken/iu)
        ).toBeInTheDocument()
      },
      { timeout: DEBOUNCE_TIMEOUT }
    )
  })

  it("does not call isUsernameAvailable when the option is disabled", async () => {
    const user = userEvent.setup()
    const { authClient } = renderUsernameField({
      pluginOptions: { isUsernameAvailable: false }
    })

    await user.type(screen.getByLabelText("Username"), "alice")
    // Outlast the debounce window so we know the call would have fired.
    await sleep(700)

    expect(authClient.isUsernameAvailable).not.toHaveBeenCalled()
    expect(
      screen.queryByLabelText("Username is available")
    ).not.toBeInTheDocument()
  })

  it("skips the availability check when the value matches the user's current username", async () => {
    const user = userEvent.setup()
    const { authClient } = renderUsernameField({
      pluginOptions: { isUsernameAvailable: true },
      defaultValue: "alice"
    })

    const input = screen.getByLabelText<HTMLInputElement>("Username")
    await user.click(input)
    await user.type(input, "x")
    expect(input.value).toBe("alicex")

    await waitFor(
      () => {
        expect(authClient.isUsernameAvailable).toHaveBeenCalledTimes(1)
      },
      { timeout: DEBOUNCE_TIMEOUT }
    )
    expect(authClient.isUsernameAvailable).toHaveBeenLastCalledWith(
      expect.objectContaining({ username: "alicex" })
    )

    // Revert to the original value: the suffix should disappear and no
    // additional availability check should fire.
    await user.type(input, "{Backspace}")
    expect(input.value).toBe("alice")

    await sleep(700)
    expect(authClient.isUsernameAvailable).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByLabelText("Username is available")
    ).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText(/username is already taken/iu)
    ).not.toBeInTheDocument()
  })
})
