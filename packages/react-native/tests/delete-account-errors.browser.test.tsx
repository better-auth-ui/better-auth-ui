import "@testing-library/jest-dom/vitest"
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, assert, expect, it, vi } from "vitest"
import { DeleteAccount } from "../src/components/auth/delete-user/delete-account"
import { deleteUserPlugin } from "../src/lib/auth/delete-user-plugin"
import { toast } from "../src/primitives/toast"
import { nativeApp } from "./support/native-app"

vi.mock("expo-clipboard", () => ({
  setStringAsync: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock("expo-image-manipulator", () => ({ SaveFormat: { PNG: "png" } }))

const failure = {
  status: 400,
  statusText: "Bad Request",
  message: "Bad Request",
  error: { code: "INVALID_PASSWORD", message: "The password is incorrect" }
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
function setup(verification = false, error: unknown = failure) {
  const deleteUser = vi.fn<() => Promise<never>>(() => {
    return Promise.reject(error)
  })
  const errorToast = vi.spyOn(toast, "danger").mockImplementation(() => {})
  const app = nativeApp({
    authenticated: true,
    plugins: [
      deleteUserPlugin({ sendDeleteAccountVerification: verification })
    ],
    client: {
      deleteUser,
      listAccounts: () => Promise.resolve([{ providerId: "credential" }])
    }
  })
  app.render(<DeleteAccount />)
  return { ...app, deleteUser, errorToast, user: userEvent.setup() }
}
async function openDeletionDialog(verification: boolean) {
  const app = setup(verification)
  const open = screen.getByRole("button", { name: "Delete account" })
  await waitFor(() => expect(open).toBeEnabled())
  await app.user.click(open)
  const heading = await screen.findByRole("heading", {
    name: "Delete account"
  })
  const dialog = heading.closest<HTMLElement>('[role="alert"]')
  assert.exists(dialog)
  const submit = within(dialog).getByRole("button", {
    name: "Delete account"
  })
  return { app, open, dialog, submit }
}

type DeletionDialog = Awaited<ReturnType<typeof openDeletionDialog>>

async function expectInlineDeletionFailure({
  app,
  dialog,
  submit
}: DeletionDialog) {
  await app.user.click(submit)
  expect(await within(dialog).findByText(failure.error.message)).toBeVisible()
  expect(screen.getAllByText(failure.error.message)).toHaveLength(1)
  expect(app.errorToast).not.toHaveBeenCalled()
  expect(app.navigation.push).not.toHaveBeenCalled()
}

async function retryAndReopenDeletion({
  app,
  open,
  dialog,
  submit
}: DeletionDialog) {
  await app.user.click(submit)
  await waitFor(() => {
    expect(app.deleteUser).toHaveBeenCalledTimes(2)
  })
  expect(await within(dialog).findByText(failure.error.message)).toBeVisible()
  await app.user.click(within(dialog).getByRole("button", { name: "Cancel" }))
  await waitFor(() => {
    expect(screen.queryByRole("heading", { name: "Delete account" })).toBeNull()
  })
  await app.user.click(open)
}

it("shows one inline deletion failure and allows retry (verification email: false)", async () => {
  const deletion = await openDeletionDialog(false)
  const { app, dialog } = deletion
  await app.user.type(within(dialog).getByLabelText("Password"), "password123")
  await expectInlineDeletionFailure(deletion)
  const password = within(dialog).getByLabelText("Password")
  expect(password).toHaveValue("password123")
  await app.user.type(password, "-corrected")
  expect(within(dialog).queryByText(failure.error.message)).toBeNull()
  await retryAndReopenDeletion(deletion)
  expect(screen.queryByText(failure.error.message)).toBeNull()
})

it("shows one inline deletion failure and allows retry (verification email: true)", async () => {
  const deletion = await openDeletionDialog(true)
  await expectInlineDeletionFailure(deletion)
  await retryAndReopenDeletion(deletion)
  expect(screen.queryByText(failure.error.message)).toBeNull()
})
it("preserves native reauthentication recovery without duplicating the server error", async () => {
  const app = setup(false, {
    ...failure,
    error: { code: "SESSION_NOT_FRESH", message: "A fresh session is required" }
  })
  const open = screen.getByRole("button", { name: "Delete account" })
  await waitFor(() => expect(open).toBeEnabled())
  await app.user.click(open)
  const heading = await screen.findByRole("heading", { name: "Delete account" })
  const dialog = heading.closest<HTMLElement>('[role="alert"]')
  assert.exists(dialog)
  await app.user.type(within(dialog).getByLabelText("Password"), "password123")
  await app.user.click(
    within(dialog).getByRole("button", { name: "Delete account" })
  )
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeVisible()
  )
  expect(screen.queryByText("A fresh session is required")).toBeNull()
  expect(app.errorToast).not.toHaveBeenCalled()
})

it("keeps a pending deletion open and clears its failure before reopening", async () => {
  const app = setup()
  let rejectDeletion!: (reason: unknown) => void
  const pending = new Promise<never>((_resolve, reject) => {
    rejectDeletion = reject
  })
  app.deleteUser.mockReturnValueOnce(pending)
  const open = screen.getByRole("button", { name: "Delete account" })
  await waitFor(() => expect(open).toBeEnabled())
  await app.user.click(open)
  const heading = await screen.findByRole("heading", { name: "Delete account" })
  const dialog = heading.closest<HTMLElement>('[role="alert"]')
  assert.exists(dialog)
  const password = within(dialog).getByLabelText("Password", { exact: true })
  await app.user.type(password, "password123")
  const submit = within(dialog).getByRole("button", { name: "Delete account" })
  await app.user.click(submit)
  await waitFor(() => {
    expect(app.deleteUser).toHaveBeenCalledOnce()
  })
  try {
    await app.user.click(within(dialog).getByRole("button", { name: "Close" }))
    expect(dialog).toBeVisible()
    expect(password).toHaveValue("password123")
  } finally {
    rejectDeletion(failure)
  }
  expect(await within(dialog).findByText(failure.error.message)).toBeVisible()
  expect(app.errorToast).not.toHaveBeenCalled()
  await app.user.click(within(dialog).getByRole("button", { name: "Cancel" }))
  await waitFor(() => {
    expect(screen.queryByRole("heading", { name: "Delete account" })).toBeNull()
  })
  await app.user.click(open)
  await screen.findByRole("heading", { name: "Delete account" })
  expect(screen.queryByText(failure.error.message)).toBeNull()
})
