import { describe, expect, it, vi } from "vitest"
import {
  readPeopleColumns,
  writePeopleColumns
} from "./people-table-preferences"
import {
  nextPeopleSort,
  peopleSortHeader,
  sortPeopleRows,
  type PeopleSort
} from "./people-table-sort"

const row = (id: string, role: string, created: string) => ({
  id,
  role,
  created,
  primary: id,
  status: "pending"
})

const read = (value: string) =>
  readPeopleColumns("invitations", { read: () => value, write: () => {} })

const denied = () => {
  throw new Error("Storage disabled")
}

describe("People table sorting", () => {
  it("cycles through ascending, descending, then original order; the header has priority only while sorted", () => {
    let state: PeopleSort = []
    for (const expected of ["ascending", "descending", "none"] as const) {
      state = nextPeopleSort(state, "primary", false)
      expect(peopleSortHeader(state, "primary")).toStrictEqual({
        ariaSort: expected,
        priority: expected === "none" ? null : 1
      })
    }
    expect(state).toStrictEqual([])
  })

  it("Shift adds, reverses and removes a secondary key without changing the first key", () => {
    const role = nextPeopleSort([], "role", false)
    const two = nextPeopleSort(role, "primary", true)
    expect(peopleSortHeader(two, "primary")).toStrictEqual({
      ariaSort: "ascending",
      priority: 2
    })
    const descending = nextPeopleSort(two, "primary", true)
    expect(peopleSortHeader(descending, "primary")).toStrictEqual({
      ariaSort: "descending",
      priority: 2
    })
    expect(nextPeopleSort(descending, "primary", true)).toStrictEqual(role)
    expect(nextPeopleSort(two, "primary", false)).toStrictEqual([
      { column: "primary", direction: "desc" }
    ])
    expect(nextPeopleSort(two, "status", false)).toStrictEqual([
      { column: "status", direction: "asc" }
    ])
    const onlyName = nextPeopleSort(
      nextPeopleSort(two, "role", true),
      "role",
      true
    )
    expect(peopleSortHeader(onlyName, "primary").priority).toBe(1)
  })

  it("compares all active keys in priority order, uses invitation instants, and preserves source order for ties or no sort", () => {
    const rows = [
      row("b", "member", "2026-01-01T01:10:00+01:00"),
      row("c", "admin", "2026-01-01T02:00:00Z"),
      row("a", "member", "2026-01-01T00:30:00Z"),
      row("d", "member", "2026-01-01T00:10:00Z")
    ]
    const state = nextPeopleSort(
      nextPeopleSort([], "role", false),
      "created",
      true
    )
    expect(sortPeopleRows(rows, state).map((r) => r.id)).toStrictEqual([
      "c",
      "b",
      "d",
      "a"
    ])
    expect(
      sortPeopleRows(rows, nextPeopleSort(state, "created", true)).map(
        (r) => r.id
      )
    ).toStrictEqual(["c", "a", "b", "d"])
    expect(sortPeopleRows(rows, []).map((r) => r.id)).toStrictEqual([
      "b",
      "c",
      "a",
      "d"
    ])
  })
})

const defaults = { showRole: true, showCreated: true, showStatus: true }

describe("People column preferences", () => {
  it("restores the same kind on remount, with independent member and invitation preferences", () => {
    const data = new Map<string, string>()
    const storage = {
      read: (key: string) => data.get(key) ?? null,
      write: (key: string, value: string) => {
        data.set(key, value)
      }
    }
    writePeopleColumns(
      "members",
      { showRole: false, showCreated: false, showStatus: false },
      storage
    )
    expect(readPeopleColumns("invitations", storage)).toStrictEqual(defaults)
    writePeopleColumns(
      "invitations",
      { ...defaults, showCreated: false, showStatus: false },
      storage
    )
    expect(readPeopleColumns("members", storage)).toStrictEqual({
      ...defaults,
      showRole: false
    })
    expect(readPeopleColumns("invitations", storage)).toStrictEqual({
      ...defaults,
      showCreated: false,
      showStatus: false
    })
    expect(
      JSON.parse(
        data.get(
          "better-auth-ui:organization-table:organizationMembers:columns"
        ) ?? "null"
      )
    ).toStrictEqual({ version: 1, columns: { role: false } })
  })
  it("uses browser storage across independent mounts without erasing another consumer's Teams preference", () => {
    const values = new Map([
      [
        "better-auth-ui:organization-table:organizationMembers:columns",
        JSON.stringify({ version: 1, columns: { teams: false } })
      ]
    ])
    const localStorage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value)
      }
    }
    vi.stubGlobal("window", { localStorage })
    try {
      writePeopleColumns("members", { ...defaults, showRole: false })
      expect(readPeopleColumns("members")).toStrictEqual({
        ...defaults,
        showRole: false
      })
      expect(readPeopleColumns("invitations")).toStrictEqual(defaults)
      expect(
        JSON.parse(
          localStorage.getItem(
            "better-auth-ui:organization-table:organizationMembers:columns"
          ) ?? "null"
        )
      ).toStrictEqual({ version: 1, columns: { role: false, teams: false } })
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it("ignores corrupt values and non-hideable columns; disabled storage never blocks the table", () => {
    expect(read("invalid")).toStrictEqual(defaults)
    expect(
      read(
        JSON.stringify({
          columns: { role: 0, createdAt: false, email: false, actions: false },
          version: 1
        })
      )
    ).toStrictEqual({ ...defaults, showCreated: false })

    expect(
      readPeopleColumns("members", { read: denied, write: denied })
    ).toStrictEqual(defaults)
    expect(() => {
      writePeopleColumns("members", defaults, { read: denied, write: denied })
    }).not.toThrow()
  })
})
