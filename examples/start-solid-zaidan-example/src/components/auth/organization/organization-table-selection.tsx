import type { OrganizationLocalization } from "@better-auth-ui/core/plugins/organization"
import type { Row, RowData } from "@tanstack/solid-table"
import { createUniqueId } from "solid-js"
import { Checkbox } from "@/components/ui/checkbox"
import type { organizationTableFeatures } from "./organization-table"

export type OrganizationSelectableRow<TData extends RowData = RowData> = Pick<
  Row<typeof organizationTableFeatures, TData>,
  "getCanSelect" | "getIsSelected" | "getToggleSelectedHandler"
>

export function OrganizationTableSelectAll(props: {
  allSelected: boolean
  disabled?: boolean
  localization: Pick<OrganizationLocalization, "selectAllRows">
  onCheckedChange: (checked: boolean) => void
  someSelected: boolean
}) {
  const id = createUniqueId()

  return (
    <>
      <Checkbox
        checked={props.allSelected}
        disabled={props.disabled}
        id={id}
        indeterminate={props.someSelected && !props.allSelected}
        onChange={props.onCheckedChange}
      />
      <label class="sr-only" for={id}>
        {props.localization.selectAllRows}
      </label>
    </>
  )
}

export function OrganizationTableSelectRow<TData extends RowData>(props: {
  disabled?: boolean
  localization: Pick<OrganizationLocalization, "selectRow">
  row: OrganizationSelectableRow<TData>
}) {
  const id = createUniqueId()
  let shiftKey = false

  return (
    <>
      <Checkbox
        checked={props.row.getIsSelected()}
        disabled={props.disabled || !props.row.getCanSelect()}
        id={id}
        onChange={(checked) => {
          props.row.getToggleSelectedHandler()({
            shiftKey,
            target: { checked }
          })
          shiftKey = false
        }}
        onKeyDown={(event) => {
          shiftKey = event.shiftKey
        }}
        onPointerDown={(event) => {
          shiftKey = event.shiftKey
        }}
      />
      <label class="sr-only" for={id}>
        {props.localization.selectRow}
      </label>
    </>
  )
}
