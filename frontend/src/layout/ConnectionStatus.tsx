import { useEffect, useState } from 'react'
import { getHealth } from '../api'
import styles from './ConnectionStatus.module.css'

type Status = { kind: 'checking' } | { kind: 'ok'; label: string } | { kind: 'error'; label: string }

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Small "is the data reachable?" line for the sidebar footer. */
export function ConnectionStatus() {
  const [status, setStatus] = useState<Status>({ kind: 'checking' })

  useEffect(() => {
    const controller = new AbortController()
    getHealth(controller.signal)
      .then((h) =>
        setStatus({
          kind: 'ok',
          label: h.latest_ride ? `Data to ${formatDate(h.latest_ride)}` : h.database,
        }),
      )
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setStatus({ kind: 'error', label: error instanceof Error ? error.message : 'Not connected' })
      })
    return () => controller.abort()
  }, [])

  const text = status.kind === 'checking' ? 'Checking connection…' : status.label
  const title =
    status.kind === 'error'
      ? 'Start the API (python -m velodrome.api) and the database container, then reload.'
      : undefined

  return (
    <p className={styles.status} data-kind={status.kind} role="status" title={title}>
      <span className={styles.dot} aria-hidden="true" />
      <span className="visually-hidden">{status.kind === 'error' ? 'Not connected: ' : 'Connected: '}</span>
      {text}
    </p>
  )
}
