import {
  type AuthClient,
  type InferData,
  type SessionData,
  type SessionParams,
  sessionOptions
} from "@better-auth-ui/core"
import {
  type QueryClient,
  type QueryOptions,
  useQuery,
  type UseQueryResult
} from "@tanstack/solid-query"
import type { Accessor } from "solid-js"
import { passInitialData } from "../../lib/query-initial-data"

export type UseSessionOptions<TAuthClient extends AuthClient> = Accessor<
  Omit<QueryOptions<SessionData<TAuthClient>>, "queryKey"> &
    Pick<NonNullable<SessionParams<TAuthClient>>, "fetchOptions" | "query">
>

export function useSession<TAuthClient extends AuthClient>(
  authClient: TAuthClient,
  options?: UseSessionOptions<TAuthClient>,
  queryClient?: Accessor<QueryClient>
): UseQueryResult<InferData<TAuthClient["getSession"]>> {
  return useQuery(() => {
    const { query, fetchOptions, initialData, ...queryOptions } =
      options?.() ?? {}

    return {
      ...sessionOptions(authClient, { query, fetchOptions }),
      ...queryOptions,
      ...passInitialData(initialData)
    }
  }, queryClient)
}
