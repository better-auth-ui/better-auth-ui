import type { ListedApiKey } from "@better-auth-ui/core/plugins/api-key"
import { useAuth, useAuthPlugin } from "@better-auth-ui/react"
import { Key, Xmark } from "@gravity-ui/icons"
import { Button } from "@heroui/react"
import { useState, type JSX } from "react"

import { apiKeyPlugin } from "@better-auth-ui/core/plugins/api-key"
import { DeleteApiKeyDialog } from "./delete-api-key-dialog"
import { EditApiKeyDialog } from "./edit-api-key-dialog"

export type ApiKeyProps = {
  apiKey: ListedApiKey
  /** Hide the row's delete button (e.g., when caller lacks `apiKey:delete`). */
  hideDelete?: boolean | undefined
  /** Hide the row's edit button (e.g., when caller lacks `apiKey:update`). */
  hideUpdate?: boolean | undefined
  /** Scope the delete payload to an organization (sets `configId`). */
  organizationId?: string | undefined
}

export function ApiKey({
  apiKey,
  hideDelete,
  hideUpdate,
  organizationId
}: ApiKeyProps): JSX.Element {
  const { locale, localization } = useAuth()
  const { localization: apiKeyLocalization } = useAuthPlugin(apiKeyPlugin)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)

  const preview = `${apiKey.start}${"*".repeat(16)}`

  return (
    <div className="flex items-center gap-3">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-secondary">
        <Key className="size-4.5" />
      </div>

      <div className="flex flex-col min-w-0">
        <span className="text-sm font-medium leading-tight truncate">
          {apiKey.name || apiKeyLocalization.apiKey}
        </span>

        <span className="text-xs text-muted font-mono truncate">{preview}</span>

        <span className="text-xs text-muted">
          {apiKeyLocalization.created}{" "}
          {new Date(apiKey.createdAt).toLocaleString(locale.languageTag, {
            dateStyle: "medium",
            timeStyle: "short"
          })}
        </span>

        <span className="text-xs text-muted">
          {apiKey.expiresAt
            ? `${apiKeyLocalization.expires} ${new Date(
                apiKey.expiresAt
              ).toLocaleString(locale.languageTag, {
                dateStyle: "medium",
                timeStyle: "short"
              })}`
            : apiKeyLocalization.neverExpires}
        </span>
        <span className="text-xs text-muted">
          {apiKey.enabled
            ? apiKeyLocalization.enabled
            : apiKeyLocalization.disabled}
          {` · ${apiKeyLocalization.requests}: ${apiKey.requestCount}`}
          {apiKey.remaining === null
            ? ""
            : ` · ${apiKeyLocalization.remaining}: ${apiKey.remaining}`}
        </span>
        <span className="text-xs text-muted">
          {apiKeyLocalization.lastRequest}:{" "}
          {apiKey.lastRequest
            ? new Date(apiKey.lastRequest).toLocaleString(locale.languageTag)
            : apiKeyLocalization.neverRequested}
        </span>
      </div>

      {!hideUpdate && (
        <>
          <Button
            className="ml-auto shrink-0"
            variant="outline"
            size="sm"
            onPress={() => {
              setEditOpen(true)
            }}
          >
            {apiKeyLocalization.editApiKey}
          </Button>
          <EditApiKeyDialog
            apiKey={apiKey}
            isOpen={editOpen}
            onOpenChange={setEditOpen}
          />
        </>
      )}

      {!hideDelete && (
        <>
          <Button
            className={hideUpdate ? "ml-auto shrink-0" : "shrink-0"}
            variant="outline"
            size="sm"
            onPress={() => {
              setDeleteOpen(true)
            }}
            aria-label={apiKeyLocalization.deleteApiKey}
          >
            <Xmark />

            {localization.settings.delete}
          </Button>

          <DeleteApiKeyDialog
            isOpen={deleteOpen}
            onOpenChange={setDeleteOpen}
            apiKey={apiKey}
            organizationId={organizationId}
          />
        </>
      )}
    </div>
  )
}
