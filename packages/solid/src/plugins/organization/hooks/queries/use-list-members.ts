import {
  type ListOrganizationMembersData,
  type ListOrganizationMembersParams,
  listOrganizationMembersOptions,
  type OrganizationAuthClient
} from "@better-auth-ui/core/plugins/organization"
import {
  type QueryClient,
  type QueryOptions,
  useQuery,
  type UseQueryResult
} from "@tanstack/solid-query"
import type { Accessor } from "solid-js"
import { useSession } from "../../../../hooks/queries/use-session"
import { useActiveOrganization } from "./use-active-organization"
import { passInitialData } from "../../../../lib/query-initial-data"
import type { InferData } from "@better-auth-ui/core"

/**
 * Reactive options accessor for `useListOrganizationMembers`, combining Solid Query options with core query parameters.
 */
export type UseListOrganizationMembersOptions<
  TAuthClient extends OrganizationAuthClient = OrganizationAuthClient
> = Accessor<
  Omit<QueryOptions<ListOrganizationMembersData<TAuthClient>>, "queryKey"> &
    Pick<
      NonNullable<ListOrganizationMembersParams<TAuthClient>>,
      "fetchOptions" | "query"
    >
>

/**
 * Solid query hook for organization members.
 *
 * @param authClient - The Better Auth client.
 * @param options - Reactive core query parameters and Solid Query options.
 * @param queryClient - Optional Solid Query client accessor override.
 */
export function useListOrganizationMembers<
  TAuthClient extends OrganizationAuthClient
>(
  authClient: TAuthClient,
  options?: UseListOrganizationMembersOptions<TAuthClient>,
  queryClient?: Accessor<QueryClient>
): UseQueryResult<InferData<TAuthClient["organization"]["listMembers"]>> {
  const session = useSession(authClient, undefined, queryClient)
  const activeOrganization = useActiveOrganization(
    authClient,
    () => ({ enabled: !options?.().query?.organizationId }),
    queryClient
  )

  return useQuery(() => {
    const userId = session.data?.user.id
    const { query, fetchOptions, initialData, ...queryOptions } =
      options?.() ?? {}
    const organizationId = query?.organizationId ?? activeOrganization.data?.id

    return {
      ...listOrganizationMembersOptions(authClient, userId, {
        query: { ...query, organizationId },
        fetchOptions
      }),
      ...queryOptions,
      ...passInitialData(initialData)
    }
  }, queryClient)
}
