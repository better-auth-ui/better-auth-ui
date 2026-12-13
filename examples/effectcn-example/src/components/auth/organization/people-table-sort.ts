export const peopleSortColumns = [
  "primary",
  "role",
  "created",
  "status"
] as const
export type PeopleSortColumn = (typeof peopleSortColumns)[number]
export type PeopleSort = readonly {
  readonly column: PeopleSortColumn
  readonly direction: "asc" | "desc"
}[]

export function nextPeopleSort(
  current: PeopleSort,
  column: PeopleSortColumn,
  shift: boolean
): PeopleSort {
  const existing = current.find((entry) => entry.column === column)
  if (!existing) {
    const first = { column, direction: "asc" } as const
    return shift ? [...current, first] : [first]
  }
  if (existing.direction === "desc")
    return shift ? current.filter((entry) => entry.column !== column) : []
  const reversed = { column, direction: "desc" } as const
  return shift
    ? current.map((entry) => (entry.column === column ? reversed : entry))
    : [reversed]
}

export function peopleSortHeader(
  current: PeopleSort,
  column: PeopleSortColumn
) {
  const index = current.findIndex((entry) => entry.column === column)
  const entry = current[index]
  if (!entry) return { ariaSort: "none", priority: null } as const
  return {
    ariaSort: entry.direction === "asc" ? "ascending" : "descending",
    priority: index + 1
  } as const
}

export function sortPeopleRows<
  R extends Readonly<Record<PeopleSortColumn, string>>
>(rows: readonly R[], current: PeopleSort): readonly R[] {
  if (current.length === 0) return rows
  return [...rows].sort((left, right) => {
    for (const { column, direction } of current) {
      const order =
        column === "created"
          ? Date.parse(left.created) - Date.parse(right.created)
          : left[column].localeCompare(right[column])
      if (order) return direction === "asc" ? order : -order
    }
    return 0
  })
}
