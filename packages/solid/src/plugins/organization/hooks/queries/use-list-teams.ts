import {
  type ListTeamsData,
  type ListTeamsParams,
  listTeamsOptions,
  type OrganizationTeamsAuthClient
} from "@better-auth-ui/core/plugins/organization"
import {
  type QueryClient,
  type QueryOptions,
  useQuery,
  type UseQueryResult
} from "@tanstack/solid-query"
import type { Accessor } from "solid-js"
import { useSession } from "../../../../hooks/queries/use-session"
import { passInitialData } from "../../../../lib/query-initial-data"
import type { InferData } from "@better-auth-ui/core"

export type UseListTeamsOptions<T extends OrganizationTeamsAuthClient> =
  Accessor<
    Omit<QueryOptions<ListTeamsData<T>>, "queryKey"> &
      Pick<NonNullable<ListTeamsParams<T>>, "fetchOptions" | "query">
  >
export function useListTeams<T extends OrganizationTeamsAuthClient>(
  authClient: T,
  options: UseListTeamsOptions<T>,
  queryClient?: Accessor<QueryClient>
): UseQueryResult<InferData<T["organization"]["listTeams"]>> {
  const session = useSession(authClient, undefined, queryClient)
  return useQuery(() => {
    const { query, fetchOptions, initialData, ...queryOptions } = options()
    return {
      ...listTeamsOptions(authClient, session.data?.user.id, {
        query,
        fetchOptions
      }),
      ...queryOptions,
      ...passInitialData(initialData)
    }
  }, queryClient)
}
