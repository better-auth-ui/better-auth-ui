/**
 * Better Fetch options that reject on error responses and cancel with
 * `signal` when the caller provides one.
 */
export function throwingFetchOptions(signal: AbortSignal | undefined) {
  return { ...(signal && { signal }), throw: true as const }
}
