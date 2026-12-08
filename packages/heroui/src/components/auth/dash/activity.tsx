"use client"

import {
  DEFAULT_TABLE_SEARCH_DEBOUNCE_MS,
  getClampedTablePageIndex
} from "@better-auth-ui/core"
import type {
  DashAuditLog,
  DashAuthClient
} from "@better-auth-ui/core/plugins/dash"
import {
  formatDashEventName,
  getDashEventDetail,
  getDashEventKey,
  getDashEventLocation,
  dashPlugin
} from "@better-auth-ui/core/plugins/dash"
import {
  hasMemberRole,
  type OrganizationAuthClient,
  organizationPlugin
} from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthPlugin } from "@better-auth-ui/react"
import {
  useDashAllAuditLogs,
  useDashAuditLogs,
  useDashUserAuditLogs
} from "@better-auth-ui/react/plugins/dash"
import { useActiveMemberRole } from "@better-auth-ui/react/plugins/organization"
import {
  ChevronLeft,
  ChevronRight,
  DisplayPulse,
  Gear,
  Person,
  Persons,
  Pulse,
  Shield
} from "@gravity-ui/icons"
import {
  Button,
  Card,
  type CardProps,
  Chip,
  cn,
  Label,
  ListBox,
  SearchField,
  Select,
  Skeleton,
  Spinner
} from "@heroui/react"
import { useDebouncedValue } from "@tanstack/react-pacer"
import { keepPreviousData } from "@tanstack/react-query"
import {
  columnFilteringFeature,
  createTableHook,
  globalFilteringFeature,
  rowPaginationFeature,
  tableFeatures
} from "@tanstack/react-table"
import { useEffect, useMemo, type JSX } from "react"
import { useServerTableState } from "../server-table-state"

type ActivityAccess = "admin" | "admin-user" | "organization" | "user"

const { createAppColumnHelper, useAppTable: useActivityTable } =
  createTableHook({
    features: tableFeatures({
      columnFilteringFeature,
      globalFilteringFeature,
      rowPaginationFeature
    })
  })

const activityColumnHelper = createAppColumnHelper<DashAuditLog>()
const activityColumns = activityColumnHelper.columns([
  activityColumnHelper.accessor("eventType", { id: "eventType" })
])
const EMPTY_EVENTS: DashAuditLog[] = []

type ActivityFeedProps = {
  access: ActivityAccess
  organizationId?: string
  ready?: boolean
  className?: string | undefined
  userId?: string
  variant?: CardProps["variant"] | undefined
}

export type AdminUserActivityProps = {
  className?: string | undefined
  userId: string
  variant?: CardProps["variant"] | undefined
}

export type AdminActivityProps = {
  className?: string | undefined
  variant?: CardProps["variant"] | undefined
}

export type UserActivityProps = {
  className?: string | undefined
  variant?: CardProps["variant"] | undefined
}

export type OrganizationActivityProps = {
  className?: string | undefined
  organizationId: string
  organizationSlug: string
  variant?: CardProps["variant"] | undefined
}

const generateN = (count: number) =>
  Array.from(
    { length: Math.max(0, Math.floor(count)) },
    (_, index) => index + 1
  )

const formatRelativeTime = (value: string, languageTag: string) => {
  const date = new Date(value)
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
  if (!Number.isFinite(seconds)) return value

  const formatter = new Intl.RelativeTimeFormat(languageTag, {
    numeric: "auto"
  })
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1]
  ]

  for (const [unit, threshold] of units) {
    if (Math.abs(seconds) >= threshold) {
      return formatter.format(-Math.trunc(seconds / threshold), unit)
    }
  }

  return formatter.format(0, "second")
}

const getEventIcon = (eventType: string) => {
  if (
    eventType.includes("password") ||
    eventType.includes("two_factor") ||
    eventType.includes("banned") ||
    eventType === "user_sign_in_failed"
  ) {
    return Shield
  }
  if (eventType.startsWith("organization_member")) return Persons
  if (eventType.startsWith("organization_")) return Gear
  if (eventType.includes("session") || eventType.includes("signed_")) {
    return DisplayPulse
  }
  if (
    eventType.startsWith("user_") ||
    eventType.startsWith("profile_") ||
    eventType.startsWith("email_") ||
    eventType.startsWith("account_")
  ) {
    return Person
  }
  return Pulse
}

function ActivityRow({ event }: { event: DashAuditLog }) {
  const { locale } = useAuth()
  const { localization, showIpAddress } = useAuthPlugin(dashPlugin)
  const Icon = getEventIcon(event.eventType)
  const title =
    (localization.eventLabels as Record<string, string>)[event.eventType] ??
    formatDashEventName(event.eventType) ??
    localization.unknownEvent
  const detail = getDashEventDetail(event)
  const location = getDashEventLocation(event, showIpAddress)
  const absoluteTime = new Date(event.createdAt).toLocaleString(
    locale.languageTag
  )

  return (
    <li className="flex items-start gap-3 border-b border-dashed py-4 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-secondary">
        <Icon className="size-4 text-muted" />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
          <p className="truncate text-sm font-medium">{title}</p>
          <time
            className="shrink-0 text-xs text-muted"
            dateTime={event.createdAt}
            title={absoluteTime}
          >
            {formatRelativeTime(event.createdAt, locale.languageTag)}
          </time>
        </div>

        {(detail || location) && (
          <p className="truncate text-xs text-muted">
            {[detail, location].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
    </li>
  )
}

function ActivityRowSkeleton() {
  return (
    <li className="flex items-start gap-3 border-b border-dashed py-4 first:pt-0 last:border-b-0 last:pb-0">
      <Skeleton className="size-9 shrink-0 rounded-xl" />
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
        <Skeleton className="h-4 w-36 rounded-lg" />
        <Skeleton className="h-3 w-52 max-w-full rounded-lg" />
      </div>
    </li>
  )
}

function ActivityFeed({
  access,
  organizationId,
  ready = true,
  className,
  userId,
  variant
}: ActivityFeedProps) {
  const { authClient, locale } = useAuth<DashAuthClient>()
  const { localization, pageSize } = useAuthPlugin(dashPlugin)
  const tableState = useServerTableState({ pageSize })
  const { columnFilters, globalFilter, pagination, setPagination } = tableState
  const eventType = toStringValue(
    columnFilters.find((filter) => filter.id === "eventType")?.value,
    "all"
  )
  const [debouncedIdentifier] = useDebouncedValue(globalFilter.trim(), {
    wait: DEFAULT_TABLE_SEARCH_DEBOUNCE_MS
  })
  const eventOptions = useMemo(
    () => Object.entries(localization.eventLabels),
    [localization.eventLabels]
  )
  const numberFormatter = new Intl.NumberFormat(locale.languageTag)
  const offset = pagination.pageIndex * pagination.pageSize
  const params = {
    ...(eventType !== "all" && { eventType }),
    ...(debouncedIdentifier ? { identifier: debouncedIdentifier } : {}),
    limit: pagination.pageSize,
    offset,
    ...(organizationId !== undefined && { organizationId })
  }
  const userQuery = useDashAuditLogs(authClient, {
    enabled: ready && access === "user",
    params,
    placeholderData: keepPreviousData
  })
  const organizationQuery = useDashAllAuditLogs(authClient, {
    enabled: ready && (access === "admin" || access === "organization"),
    params,
    placeholderData: keepPreviousData
  })
  const adminUserQuery = useDashUserAuditLogs(authClient, userId, {
    enabled: ready && access === "admin-user",
    params: {
      ...(params.eventType !== undefined && { eventType: params.eventType }),
      ...(params.identifier !== undefined && { identifier: params.identifier }),
      limit: pagination.pageSize,
      offset
    }
  })
  const query =
    access === "admin" || access === "organization"
      ? organizationQuery
      : access === "admin-user"
        ? adminUserQuery
        : userQuery
  const { data, error, isFetching, isPending } = query
  const showPending = !ready || isPending
  const pageEnd = offset + (data?.events.length ?? 0)

  useEffect(() => {
    if (!ready || !query.isSuccess) return
    const pageIndex = getClampedTablePageIndex(
      pagination.pageIndex,
      pagination.pageSize,
      data?.total ?? 0
    )
    if (pageIndex !== pagination.pageIndex) {
      setPagination((current) => ({ ...current, pageIndex }))
    }
  }, [
    data?.total,
    pagination.pageIndex,
    pagination.pageSize,
    query.isSuccess,
    ready,
    setPagination
  ])
  const table = useActivityTable(
    {
      atoms: tableState.atoms,
      columns: activityColumns,
      data: data?.events ?? EMPTY_EVENTS,
      getRowId: getDashEventKey,
      manualFiltering: true,
      manualPagination: true,
      rowCount: data?.total ?? 0
    },
    () => null
  )

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-sm font-semibold">{localization.activity}</h2>
          <p className="text-sm text-muted">
            {access === "admin"
              ? localization.adminActivityDescription
              : access === "admin-user"
                ? localization.adminUserActivityDescription
                : organizationId
                  ? localization.organizationActivityDescription
                  : localization.activityDescription}
          </p>
        </div>

        {organizationId && (
          <Chip className="shrink-0" size="sm" variant="secondary">
            {access === "organization"
              ? localization.organizationWide
              : localization.personalOnly}
          </Chip>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-[12rem_minmax(14rem,1fr)]">
        <Select
          value={eventType}
          onChange={(value) => {
            const nextEventType = String(value)
            table
              .getColumn("eventType")
              ?.setFilterValue(
                nextEventType === "all" ? undefined : nextEventType
              )
          }}
        >
          <Label>{localization.eventType}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id="all">{localization.allEvents}</ListBox.Item>
              {eventOptions.map(([key, label]) => (
                <ListBox.Item id={key} key={key} textValue={label}>
                  {label}
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
        <SearchField
          aria-label={localization.identifier}
          value={globalFilter}
          onChange={(value) => {
            table.setGlobalFilter(value)
          }}
        >
          <Label>{localization.identifier}</Label>
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input
              placeholder={localization.identifierPlaceholder}
            />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </div>

      <Card variant={variant} aria-busy={showPending || isFetching}>
        <Card.Content>
          {showPending ? (
            <ul>
              {generateN(3).map((skeletonId) => (
                <ActivityRowSkeleton key={skeletonId} />
              ))}
            </ul>
          ) : error ? (
            <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-center">
              <div className="flex size-10 items-center justify-center rounded-xl bg-surface-secondary">
                <Pulse className="size-4 text-muted" />
              </div>
              <div className="flex max-w-sm flex-col gap-1">
                <p className="text-sm font-medium">
                  {localization.activityLoadError}
                </p>
                <p className="text-xs text-muted">
                  {localization.activityLoadErrorDescription}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onPress={() => void query.refetch()}
              >
                {localization.retry}
              </Button>
            </div>
          ) : data.events.length > 0 ? (
            <ul>
              {table.getRowModel().rows.map((row) => (
                <ActivityRow key={row.id} event={row.original} />
              ))}
            </ul>
          ) : (
            <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-center">
              <div className="flex size-10 items-center justify-center rounded-xl bg-surface-secondary">
                <Pulse className="size-4 text-muted" />
              </div>
              <div className="flex max-w-sm flex-col gap-1">
                <p className="text-sm font-medium">{localization.noActivity}</p>
                <p className="text-xs text-muted">
                  {localization.noActivityDescription}
                </p>
              </div>
            </div>
          )}
        </Card.Content>

        {!error && !!data?.total && (
          <Card.Footer className="flex-row items-center justify-between gap-3 border-t border-dashed">
            <div className="flex items-center gap-2">
              <p className="text-xs tabular-nums text-muted">
                {localization.paginationRange
                  .replace("{{from}}", numberFormatter.format(offset + 1))
                  .replace("{{to}}", numberFormatter.format(pageEnd))
                  .replace("{{total}}", numberFormatter.format(data.total))}
              </p>
              {isFetching && <Spinner size="sm" color="current" />}
            </div>

            <div className="flex gap-1">
              <Button
                isIconOnly
                aria-label={localization.previousPage}
                size="sm"
                variant="ghost"
                isDisabled={isFetching || !table.getCanPreviousPage()}
                onPress={() => {
                  table.previousPage()
                }}
              >
                <ChevronLeft />
              </Button>
              <Button
                isIconOnly
                aria-label={localization.nextPage}
                size="sm"
                variant="ghost"
                isDisabled={isFetching || !table.getCanNextPage()}
                onPress={() => {
                  table.nextPage()
                }}
              >
                <ChevronRight />
              </Button>
            </div>
          </Card.Footer>
        )}
      </Card>
    </div>
  )
}

/** Authentication and account activity for a user selected by an administrator. */
export function AdminUserActivity(props: AdminUserActivityProps): JSX.Element {
  return <ActivityFeed key={props.userId} access="admin-user" {...props} />
}

/** Activity across every organization the current owner or administrator can manage. */
export function AdminActivity(props: AdminActivityProps): JSX.Element {
  return <ActivityFeed access="admin" {...props} />
}

/** Personal authentication and account activity. */
export function UserActivity(props: UserActivityProps): JSX.Element {
  return <ActivityFeed access="user" {...props} />
}

/** Activity for an explicit organization. */
export function OrganizationActivity({
  organizationId,
  organizationSlug: _organizationSlug,
  ...props
}: OrganizationActivityProps): JSX.Element {
  const { authClient } = useAuth<OrganizationAuthClient>()
  const { creatorRole } = useAuthPlugin(organizationPlugin)
  const { data: memberRole, isPending } = useActiveMemberRole(authClient, {
    query: { organizationId }
  })
  const canViewOrganization =
    hasMemberRole(memberRole?.role, creatorRole) ||
    hasMemberRole(memberRole?.role, "admin")

  if (isPending) {
    return (
      <ActivityFeed
        key={organizationId}
        access="user"
        organizationId={organizationId}
        ready={false}
        {...props}
      />
    )
  }

  return (
    <ActivityFeed
      key={organizationId}
      access={canViewOrganization ? "organization" : "user"}
      organizationId={organizationId}
      {...props}
    />
  )
}

/** Reads a primitive filter or payload value as a string, or returns the fallback. */
function toStringValue(value: unknown, fallback: string) {
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
    ? String(value)
    : fallback
}
