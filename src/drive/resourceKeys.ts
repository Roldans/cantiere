// Resource keys come from "anyone with the link" shares made before 2021. A link may carry one; it is sent as
// X-Goog-Drive-Resource-Keys for that folder while the page is open. It is never stored.

export const RESOURCE_KEY_HEADER = 'X-Goog-Drive-Resource-Keys'

export function resourceKeyHeaders(keys: ReadonlyMap<string, string>, ids: readonly string[]): Record<string, string> {
  const parts = ids.filter((id) => keys.has(id)).map((id) => `${id}/${keys.get(id)}`)
  return parts.length > 0 ? { [RESOURCE_KEY_HEADER]: parts.join(',') } : {}
}

/**
 * Remembers a pasted link's key while the folder is being checked. The returned function puts back what was
 * there before (nothing, or the earlier key), unless something else has replaced the key since.
 */
export function provisionalKey(keys: Map<string, string>, id: string, key: string): () => void {
  const had = keys.has(id)
  const previous = keys.get(id)
  keys.set(id, key)
  return () => {
    if (keys.get(id) !== key) return
    if (had && previous !== undefined) keys.set(id, previous)
    else keys.delete(id)
  }
}
