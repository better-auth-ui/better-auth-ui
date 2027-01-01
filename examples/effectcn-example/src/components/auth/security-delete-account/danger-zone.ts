import { makeDeleteCard, type DeleteAccountProps } from "./delete-account"

export { DangerZoneEvent } from "./delete-account"
export type DangerZoneProps = DeleteAccountProps

export const DangerZone = makeDeleteCard(true)
