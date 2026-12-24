// Every call to the Velodrome API. Types mirror the backend's response models (src/velodrome/api/*.py).

export type Health = {
  status: string
  database: string
}

export async function getHealth(): Promise<Health> {
  const response = await fetch('/api/health')
  if (!response.ok) {
    // The API explains errors in {"detail": ...}; without a running API the proxy's reply has no such body.
    const body = await response.json().catch(() => null)
    throw new Error(body?.detail ?? `The API isn't answering (HTTP ${response.status})`)
  }
  return response.json()
}
