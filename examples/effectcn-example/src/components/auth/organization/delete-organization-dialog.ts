import { makeLifecycleDialog } from "./lifecycle-dialog"

export {
  OrganizationLifecycleDialogEvent as DeleteOrganizationDialogEvent,
  type OrganizationLifecycleDialogProps as DeleteOrganizationDialogProps
} from "./lifecycle-dialog"

export const DeleteOrganizationDialog = makeLifecycleDialog(
  "DeleteOrganizationDialog",
  "delete"
)
