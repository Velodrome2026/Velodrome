import { useEffect, useState } from 'react'
import { getHealth } from './api'

/** The empty app: one page that says whether the API and its database answer. */
export default function App() {
  const [status, setStatus] = useState('Checking connection…')

  useEffect(() => {
    getHealth()
      .then((health) => setStatus(`Connected to ${health.database}`))
      .catch((error: Error) => setStatus(`Not connected: ${error.message}`))
  }, [])

  return (
    <main>
      <h1>Velodrome</h1>
      <p role="status">{status}</p>
    </main>
  )
}
