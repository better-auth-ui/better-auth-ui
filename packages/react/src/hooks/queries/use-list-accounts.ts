import {
  type AuthClient,
  type InferData,
  type ListAccountsData,
  type ListAccountsParams,
  listAccountsOptions
} from "@better-auth-ui/core"
import {
  type QueryClient,
  type UseQueryOptions,
  type UseQueryResult,
  useQuery
} from "@tanstack/react-query"
import { useSession } from "./use-session"

export type UseListAccountsOptions<TAuthClient extends AuthClient> = Omit<
  UseQueryOptions<ListAccountsData<TAuthClient>>,
  "queryKey"
> &
  Pick<NonNullable<ListAccountsParams<TAuthClient>>, "fetchOptions" | "query">

/**
 * Subscribe to the current user's linked social accounts via TanStack Query.
 */
export function useListAccounts<TAuthClient extends AuthClient>(
  authClient: TAuthClient,
  options: UseListAccountsOptions<TAuthClient> = {},
  queryClient?: QueryClient
): UseQueryResult<NoInfer<InferData<TAuthClient["listAccounts"]>>> {
  const { data: session } = useSession(authClient, undefined, queryClient)
  const userId = session?.user.id

  const { query, fetchOptions, ...queryOptions } = options

  return useQuery(
    {
      ...listAccountsOptions(authClient, userId, {
        query,
        fetchOptions
      }),
      ...queryOptions
    },
    queryClient
  )
}
