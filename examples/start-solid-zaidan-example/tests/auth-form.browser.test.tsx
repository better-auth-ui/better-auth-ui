import type { TablePersistenceAdapters } from "@better-auth-ui/core"
import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { createSignal } from "solid-js"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createAuthForm,
  setAuthFormServerError
} from "../src/components/auth/auth-form"
import {
  createOrganizationColumnHelper,
  createOrganizationTable
} from "../src/components/auth/organization/organization-table"
import { OrganizationTableSelectRow } from "../src/components/auth/organization/organization-table-selection"
import { createOrganizationTableState } from "../src/components/auth/organization/organization-table-state"
import { createServerTableState } from "../src/components/auth/server-table-state"
import { OrganizationTableRenderer } from "./organization-table-renderer"

afterEach(cleanup)

type TestRow = {
  group: string
  id: string
  name: string
}

const tableColumnHelper = createOrganizationColumnHelper<TestRow>()
const tableColumns = tableColumnHelper.columns([
  tableColumnHelper.accessor("group", {
    cell: ({ getValue }) => getValue(),
    filterFn: "includesString",
    header: "Group"
  }),
  tableColumnHelper.accessor("name", {
    cell: ({ getValue }) => getValue(),
    filterFn: "includesString",
    header: "Name"
  })
])
const tableRows: TestRow[] = [
  { group: "b", id: "1", name: "Ada" },
  { group: "a", id: "2", name: "Charlie" },
  { group: "a", id: "3", name: "Bea" }
]

function NativeValidationForm() {
  const form = createAuthForm(() => ({
    defaultValues: {},
    onSubmit: vi.fn<(...args: unknown[]) => unknown>()
  }))

  return (
    <form.AppForm>
      <form.AuthFormRoot>
        <input aria-label="First" required />
        <input aria-label="Second" required />
        <form.AuthFormSubmitButton>Submit</form.AuthFormSubmitButton>
      </form.AuthFormRoot>
    </form.AppForm>
  )
}

function PendingAuthForm(props: {
  onSubmit: () => Promise<void>
  isPending?: boolean
}) {
  const form = createAuthForm(() => ({
    defaultValues: {},
    onSubmit: props.onSubmit
  }))

  return (
    <form.AppForm>
      <form.AuthFormRoot>
        <form.AuthFormSubmitButton isPending={props.isPending}>
          Submit
        </form.AuthFormSubmitButton>
      </form.AuthFormRoot>
    </form.AppForm>
  )
}

function ValidatedAuthForm() {
  const form = createAuthForm(() => ({
    defaultValues: { email: "" },
    onSubmit: () => {
      setAuthFormServerError(
        form,
        {
          fields: { email: "This email is already registered" },
          message: "Account creation failed"
        },
        "Fallback submission error"
      )
      return Promise.reject(new Error("Mutation rejected"))
    }
  }))

  return (
    <form.AppForm>
      <form.AuthFormRoot>
        <form.AppField
          name="email"
          validators={{
            onChange: ({ value }) => (value ? undefined : "Email is required")
          }}
        >
          {(field) => <field.AuthFormTextField label="Email" type="email" />}
        </form.AppField>
        <form.AuthFormSubmitButton>Submit</form.AuthFormSubmitButton>
        <form.AuthFormServerError />
      </form.AuthFormRoot>
    </form.AppForm>
  )
}

function AsyncValidatedAuthForm(props: { validate: () => Promise<undefined> }) {
  const form = createAuthForm(() => ({ defaultValues: { handle: "" } }))

  return (
    <form.AppForm>
      <form.AppField
        name="handle"
        validators={{
          onChangeAsync: props.validate,
          onChangeAsyncDebounceMs: 0
        }}
      >
        {(field) => <field.AuthFormTextField label="Handle" />}
      </form.AppField>
    </form.AppForm>
  )
}

function MultiFieldServerErrorForm() {
  const form = createAuthForm(() => ({
    defaultValues: { email: "", password: "" },
    onSubmit: () => {
      setAuthFormServerError(
        form,
        {
          fields: {
            email: "Email is unavailable",
            password: "Password is compromised"
          },
          message: "Update the highlighted fields"
        },
        "Fallback submission error"
      )
      return Promise.resolve()
    }
  }))

  return (
    <form.AppForm>
      <form.AuthFormRoot>
        <form.AppField name="email">
          {(field) => <field.AuthFormTextField label="Email" />}
        </form.AppField>
        <form.AppField name="password">
          {(field) => <field.AuthFormTextField label="Password" />}
        </form.AppField>
        <form.AuthFormServerError />
        <form.AuthFormSubmitButton>Continue</form.AuthFormSubmitButton>
      </form.AuthFormRoot>
    </form.AppForm>
  )
}

function ServerTableStateFixture() {
  const state = createServerTableState({ pageSize: 10 })

  return (
    <>
      <button
        onClick={() => {
          state.setPagination({ pageIndex: 2, pageSize: 10 })
        }}
        type="button"
      >
        Go to page three
      </button>
      <button
        onClick={() => {
          state.atoms.columnFilters.set([{ id: "status", value: "active" }])
        }}
        type="button"
      >
        Filter users
      </button>
      <output aria-label="Server table state">
        {state.columnFilters().length}|{state.pagination().pageIndex}
      </output>
    </>
  )
}

function OrganizationTableFixture() {
  const table = createOrganizationTable({
    columns: tableColumns,
    data: tableRows,
    getRowId: (row) => row.id,
    initialState: { pagination: { pageIndex: 0, pageSize: 2 } }
  })

  return (
    <>
      <button
        onClick={() => table.getColumn("group")?.setFilterValue("a")}
        type="button"
      >
        Filter group
      </button>
      <button
        onClick={() => table.getColumn("name")?.toggleSorting(true)}
        type="button"
      >
        Sort names
      </button>
      <button
        onClick={() => {
          table.nextPage()
        }}
        type="button"
      >
        Next page
      </button>
      <button
        onClick={() => {
          table.getRow("1").toggleSelected(true)
        }}
        type="button"
      >
        Select Ada
      </button>
      <output aria-label="Selected rows">
        {table
          .getSelectedRowModel()
          .rows.map((row) => row.id)
          .join(",")}
      </output>
      <OrganizationTableRenderer empty="No people" table={table} />
    </>
  )
}

function RouterTableStateFixture(props: {
  adapters: TablePersistenceAdapters
}) {
  const state = createOrganizationTableState(
    "router",
    10,
    ["group", "name"],
    props.adapters
  )

  return (
    <>
      <button
        onClick={() => {
          state.setGlobalFilter("local")
        }}
        type="button"
      >
        Set table search
      </button>
      <output aria-label="Restored table state">
        {state.ready()
          ? `${state.globalFilter()}|${state.sorting()[0]?.id ?? ""}|${state.pagination().pageIndex}`
          : "loading"}
      </output>
    </>
  )
}

describe("Solid auth form", () => {
  it("captures native invalid events and focuses the first invalid control", async () => {
    const view = render(() => <NativeValidationForm />)
    const formElement = view.container.querySelector("form")
    const firstControl = view.getByLabelText("First")
    const focus = vi.spyOn(firstControl, "focus")

    expect(formElement).not.toBeNull()
    formElement?.requestSubmit()

    await vi.waitFor(() => {
      expect(focus).toHaveBeenCalled()
    })
    expect(document.activeElement).toBe(firstControl)
  })

  it("shares one loading indicator across form and external pending transitions", async () => {
    let resolve!: () => void
    const promise = new Promise<void>((finish) => {
      resolve = finish
    })
    const onSubmit = vi.fn<() => Promise<void>>(() => promise)
    const [isPending, setIsPending] = createSignal(true)
    const view = render(() => (
      <PendingAuthForm onSubmit={onSubmit} isPending={isPending()} />
    ))
    const button = view.getByRole("button", { name: /Submit/u })
    const spinners = () => button.querySelectorAll('[role="status"]')

    expect(spinners()).toHaveLength(1)
    expect(button).toBeDisabled()
    setIsPending(false)
    expect(spinners()).toHaveLength(0)
    expect(button).toBeEnabled()

    fireEvent.click(button)
    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalledOnce()
    })
    expect(spinners()).toHaveLength(1)

    setIsPending(true)
    expect(spinners()).toHaveLength(1)
    expect(button).toBeDisabled()

    setIsPending(false)
    expect(spinners()).toHaveLength(1)
    expect(button).toBeDisabled()

    resolve()
    await vi.waitFor(() => expect(button).toBeEnabled())
    expect(spinners()).toHaveLength(0)
  })

  it("rejects concurrent submission and exposes its pending state", async () => {
    let finishSubmission!: () => void
    const submission = new Promise<void>((resolve) => {
      finishSubmission = resolve
    })
    const onSubmit = vi.fn<() => Promise<void>>(() => submission)
    const view = render(() => <PendingAuthForm onSubmit={onSubmit} />)
    const formElement = view.container.querySelector("form")
    const submitButton = view.getByRole("button", { name: /Submit/u })

    expect(formElement).not.toBeNull()
    fireEvent.submit(formElement as HTMLFormElement)
    fireEvent.submit(formElement as HTMLFormElement)

    await vi.waitFor(() => {
      expect(onSubmit).toHaveBeenCalledOnce()
    })
    await vi.waitFor(() => expect(submitButton).toBeDisabled())
    expect(view.getByRole("status", { name: "Loading" })).toBeInTheDocument()

    finishSubmission()
    await vi.waitFor(() => expect(submitButton).toBeEnabled())
  })

  it("owns field validation and maps rejected server errors", async () => {
    const view = render(() => <ValidatedAuthForm />)
    const email = view.getByRole("textbox", { name: "Email" })
    const submit = view.getByRole("button", { name: "Submit" })

    fireEvent.input(email, { target: { value: "" } })
    fireEvent.blur(email)
    await vi.waitFor(() =>
      expect(view.getByText("Email is required")).toBeVisible()
    )

    fireEvent.input(email, { target: { value: "ada@example.com" } })
    fireEvent.click(submit)

    await vi.waitFor(() =>
      expect(view.getByText("This email is already registered")).toBeVisible()
    )
    expect(view.getByText("Account creation failed")).toBeVisible()

    fireEvent.input(email, { target: { value: "grace@example.com" } })
    await vi.waitFor(() => {
      expect(view.queryByText("Account creation failed")).toBeNull()
    })
  })

  it("keeps an invalid submit action reachable so TanStack can reveal errors", async () => {
    const view = render(() => <ValidatedAuthForm />)
    const email = view.getByRole("textbox", { name: "Email" })
    const submit = view.getByRole("button", { name: "Submit" })

    fireEvent.input(email, { target: { value: "ada@example.com" } })
    fireEvent.input(email, { target: { value: "" } })

    await vi.waitFor(() => expect(submit).not.toHaveAttribute("aria-disabled"))
    expect(submit).not.toHaveAttribute("disabled")

    fireEvent.click(submit)

    await vi.waitFor(() =>
      expect(view.getByText("Email is required")).toBeVisible()
    )
    await vi.waitFor(() => expect(email).toHaveFocus())
  })

  it("announces asynchronous field validation without blocking input", async () => {
    let finishValidation!: () => void
    const validate = vi.fn<() => Promise<undefined>>(
      () =>
        new Promise<undefined>((resolve) => {
          finishValidation = () => {
            resolve(undefined)
          }
        })
    )
    const view = render(() => <AsyncValidatedAuthForm validate={validate} />)
    const input = view.getByRole("textbox", { name: "Handle" })

    fireEvent.input(input, { target: { value: "ada" } })
    await vi.waitFor(() => expect(input).toHaveAttribute("aria-busy", "true"))
    expect(input).toHaveValue("ada")

    finishValidation()
    await vi.waitFor(() => expect(input).not.toHaveAttribute("aria-busy"))
  })

  it("preserves unrelated server field errors while editing", async () => {
    const view = render(() => <MultiFieldServerErrorForm />)
    const email = view.getByRole("textbox", { name: "Email" })
    const password = view.getByRole("textbox", { name: "Password" })

    fireEvent.input(email, { target: { value: "ada@example.com" } })
    fireEvent.input(password, { target: { value: "password" } })
    fireEvent.click(view.getByRole("button", { name: /Continue/u }))

    await vi.waitFor(() =>
      expect(view.getByText("Email is unavailable")).toBeVisible()
    )
    expect(view.getByText("Password is compromised")).toBeVisible()
    expect(view.getByText("Update the highlighted fields")).toBeVisible()

    fireEvent.input(password, { target: { value: "safer password" } })

    await vi.waitFor(() => {
      expect(view.queryByText("Password is compromised")).toBeNull()
    })
    expect(view.getByText("Email is unavailable")).toBeVisible()
    expect(view.queryByText("Update the highlighted fields")).toBeNull()
  })
})

describe("Solid TanStack server table state", () => {
  it("returns to the first page when a filter changes", async () => {
    const view = render(() => <ServerTableStateFixture />)

    fireEvent.click(view.getByRole("button", { name: "Go to page three" }))
    expect(view.getByLabelText("Server table state")).toHaveTextContent("0|2")

    fireEvent.click(view.getByRole("button", { name: "Filter users" }))
    await vi.waitFor(() =>
      expect(view.getByLabelText("Server table state")).toHaveTextContent("1|0")
    )
  })
})

describe("Solid organization table selection", () => {
  it("preserves Shift for keyboard range selection", () => {
    const toggleSelected = vi.fn<(...args: unknown[]) => void>()
    const view = render(() => (
      <OrganizationTableSelectRow
        localization={{ selectRow: "Select row" }}
        row={{
          getCanSelect: () => true,
          getIsSelected: () => false,
          getToggleSelectedHandler: () => toggleSelected
        }}
      />
    ))
    const checkboxGroup = view.getByRole("group", { name: "Select row" })
    const checkbox = view.container.querySelector<HTMLInputElement>(
      '[data-slot="checkbox-input"]'
    )

    expect(checkbox).not.toBeNull()
    fireEvent.keyDown(checkboxGroup, { key: " ", shiftKey: true })
    fireEvent.click(checkbox as HTMLInputElement)

    expect(toggleSelected).toHaveBeenCalledWith({
      shiftKey: true,
      target: { checked: true }
    })
  })

  it("renders columns and composes filtering, sorting, pagination, and selection", async () => {
    const view = render(() => <OrganizationTableFixture />)

    expect(view.getByRole("columnheader", { name: "Group" })).toBeVisible()
    expect(view.getByRole("columnheader", { name: "Name" })).toBeVisible()
    expect(view.getByRole("cell", { name: "Ada" })).toBeVisible()
    expect(view.getByRole("cell", { name: "Charlie" })).toBeVisible()
    expect(view.queryByRole("cell", { name: "Bea" })).not.toBeInTheDocument()

    fireEvent.click(view.getByRole("button", { name: "Select Ada" }))
    expect(
      view.getByRole("status", { name: "Selected rows" })
    ).toHaveTextContent("1")

    fireEvent.click(view.getByRole("button", { name: "Next page" }))
    await vi.waitFor(() =>
      expect(view.getByRole("cell", { name: "Bea" })).toBeVisible()
    )

    fireEvent.click(view.getByRole("button", { name: "Filter group" }))
    await vi.waitFor(() => {
      expect(view.queryByRole("cell", { name: "Ada" })).not.toBeInTheDocument()
      expect(view.getByRole("cell", { name: "Charlie" })).toBeVisible()
      expect(view.getByRole("cell", { name: "Bea" })).toBeVisible()
    })

    fireEvent.click(view.getByRole("button", { name: "Sort names" }))
    await vi.waitFor(() => {
      const names = view
        .getAllByRole("cell")
        .map((cell) => cell.textContent)
        .filter((value) => value === "Bea" || value === "Charlie")
      expect(names).toStrictEqual(["Charlie", "Bea"])
    })
  })

  it("restores URL state when a router adapter reports navigation", async () => {
    let params = new URLSearchParams("router.search=first")
    let notifyNavigation: () => void = () => undefined
    const adapters: TablePersistenceAdapters = {
      search: {
        read: () => new URLSearchParams(params),
        replace: (next) => {
          params = new URLSearchParams(next)
        },
        subscribe: (listener) => {
          notifyNavigation = listener
          return () => {
            notifyNavigation = () => undefined
          }
        }
      }
    }
    const view = render(() => <RouterTableStateFixture adapters={adapters} />)

    await vi.waitFor(() =>
      expect(
        view.getByRole("status", { name: "Restored table state" })
      ).toHaveTextContent("first||0")
    )

    params = new URLSearchParams(
      "router.search=restored&router.sort=name.desc&router.page=2"
    )
    notifyNavigation()

    await vi.waitFor(() =>
      expect(
        view.getByRole("status", { name: "Restored table state" })
      ).toHaveTextContent("restored|name|1")
    )
  })

  it("bounds URL replacements when the adapter notifies synchronously", async () => {
    let params = new URLSearchParams("router.search=first")
    let replacements = 0
    const listeners = new Set<() => void>()
    const adapters: TablePersistenceAdapters = {
      search: {
        read: () => new URLSearchParams(params),
        replace: (next) => {
          replacements += 1
          params = new URLSearchParams(next)
          for (const listener of listeners) listener()
        },
        subscribe: (listener) => {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        }
      }
    }
    const view = render(() => <RouterTableStateFixture adapters={adapters} />)

    await vi.waitFor(() =>
      expect(
        view.getByRole("status", { name: "Restored table state" })
      ).toHaveTextContent("first||0")
    )
    fireEvent.click(view.getByRole("button", { name: "Set table search" }))

    await vi.waitFor(() =>
      expect(
        view.getByRole("status", { name: "Restored table state" })
      ).toHaveTextContent("local||0")
    )
    expect(replacements).toBe(1)
    expect(params.get("router.search")).toBe("local")
  })
})
