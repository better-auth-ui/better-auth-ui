import { makeLifecycleDialog } from "./lifecycle-dialog"

export {
  OrganizationLifecycleDialogEvent as LeaveOrganizationDialogEvent,
  type OrganizationLifecycleDialogProps as LeaveOrganizationDialogProps
} from "./lifecycle-dialog"

export const LeaveOrganizationDialog = makeLifecycleDialog(
  "LeaveOrganizationDialog",
  "leave"
)
