import {
  type AuthClient,
  type InferData,
  type ListAccountsData,
  type ListAccountsParams,
  listAccountsOptions
} from "@better-auth-ui/core"
import {
  type QueryClient,
  type QueryOptions,
  useQuery,
  type UseQueryResult
} from "@tanstack/solid-query"
import type { Accessor } from "solid-js"
import { useSession } from "./use-session"
import { passInitialData } from "../../lib/query-initial-data"

export type UseListAccountsOptions<TAuthClient extends AuthClient> = Accessor<
  Omit<QueryOptions<ListAccountsData<TAuthClient>>, "queryKey"> &
    Pick<NonNullable<ListAccountsParams<TAuthClient>>, "fetchOptions" | "query">
>

export function useListAccounts<TAuthClient extends AuthClient>(
  authClient: TAuthClient,
  options?: UseListAccountsOptions<TAuthClient>,
  queryClient?: Accessor<QueryClient>
): UseQueryResult<InferData<TAuthClient["listAccounts"]>> {
  const session = useSession(authClient, undefined, queryClient)
  const userId = () => session.data?.user.id

  return useQuery(() => {
    const { query, fetchOptions, initialData, ...queryOptions } =
      options?.() ?? {}

    return {
      ...listAccountsOptions(authClient, userId(), {
        query,
        fetchOptions
      }),
      ...queryOptions,
      ...passInitialData(initialData)
    }
  }, queryClient)
}
