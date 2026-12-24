import { lazy, Suspense } from 'react'
import { Link, Route, Routes } from 'react-router'
import { LoadingState } from './components/States'
import { AppShell } from './layout/AppShell'
import { RidersLayout } from './layout/RidersLayout'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { MessagePage } from './pages/MessagePage'
import { RidersProvider } from './riders/RidersProvider'
import { useSession } from './session/session'

// Every kind of chart on made-up numbers. A build has no such page.
const ChartSamplesPage = import.meta.env.DEV
  ? lazy(() => import('./pages/dev/ChartSamplesPage').then((m) => ({ default: m.ChartSamplesPage })))
  : null

const NOT_READY = 'This page is not ready yet.'

export default function App() {
  return (
    <Routes>
      <Route
        element={
          <RidersProvider>
            <AppShell />
          </RidersProvider>
        }
      >
        <Route element={<RidersLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="maps" element={<MessagePage title="Maps">{NOT_READY}</MessagePage>} />
          {ChartSamplesPage && (
            <Route
              path="dev/charts"
              element={
                <Suspense fallback={<LoadingState />}>
                  <ChartSamplesPage />
                </Suspense>
              }
            />
          )}
        </Route>
        <Route path="help" element={<MessagePage title="Help">{NOT_READY}</MessagePage>} />
        <Route path="admin/users" element={<UsersPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

// Hiding the page is a convenience, not protection: the server checks the role on every request (#24).
function UsersPage() {
  const { user } = useSession()
  return <MessagePage title="Users">{user?.role === 'admin' ? NOT_READY : 'Only admins can open this page.'}</MessagePage>
}

function NotFoundPage() {
  return (
    <MessagePage title="Page not found">
      There is no page at this address. Go to the <Link to="/">Dashboard</Link>.
    </MessagePage>
  )
}
