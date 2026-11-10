import { useEffect, useState } from 'react'
import { getHealth, type Health } from './api'

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; health: Health }
  | { kind: 'error'; message: string }

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    getHealth(controller.signal)
      .then((health) => setState({ kind: 'ok', health }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [])

  return (
    <main>
      <h1>Velodrome</h1>
      {state.kind === 'loading' && <p>Checking the connection…</p>}
      {state.kind === 'ok' && (
        <p role="status">
          Connected to <strong>{state.health.database}</strong>
          {state.health.latest_ride && <>, latest ride {formatDate(state.health.latest_ride)}</>}
        </p>
      )}
      {state.kind === 'error' && (
        <p role="alert">
          Not connected: {state.message}. Is the API running (<code>python -m velodrome.api</code>) and the
          database container up?
        </p>
      )}
    </main>
  )
}
