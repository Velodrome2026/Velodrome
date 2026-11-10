// Calls to the Velodrome API. In development Vite passes /api/... on to localhost:8000.

export type Health = {
  status: string
  database: string
  latest_ride: string | null
}

export async function getHealth(signal?: AbortSignal): Promise<Health> {
  const response = await fetch('/api/health', { signal })
  if (!response.ok) {
    // The API answers 503 with {"detail": ...} when the database is down; the Vite proxy
    // answers 5xx with an empty body when the API itself isn't running.
    const body = await response.json().catch(() => null)
    throw new Error(body?.detail ?? `API not reachable (HTTP ${response.status})`)
  }
  return response.json()
}
