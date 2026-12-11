import {
  type AccountInfoData,
  type AccountInfoParams,
  type AuthClient,
  type InferData,
  accountInfoOptions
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

export type UseAccountInfoOptions<TAuthClient extends AuthClient> = Accessor<
  Omit<QueryOptions<AccountInfoData<TAuthClient>>, "queryKey"> &
    Pick<NonNullable<AccountInfoParams<TAuthClient>>, "fetchOptions" | "query">
>

export function useAccountInfo<TAuthClient extends AuthClient>(
  authClient: TAuthClient,
  options: UseAccountInfoOptions<TAuthClient>,
  queryClient?: Accessor<QueryClient>
): UseQueryResult<InferData<TAuthClient["accountInfo"]>> {
  const session = useSession(authClient, undefined, queryClient)
  const userId = () => session.data?.user.id

  return useQuery(() => {
    const { query, fetchOptions, initialData, ...queryOptions } = options()

    return {
      ...accountInfoOptions(authClient, userId(), {
        query,
        fetchOptions
      }),
      ...queryOptions,
      ...passInitialData(initialData)
    }
  }, queryClient)
}
