import { lazy, Suspense } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router'
import { LoadingState } from './components/States'
import { AppShell } from './layout/AppShell'
import { RidersLayout } from './layout/RidersLayout'
import { AdminArea } from './pages/admin/AdminArea'
import { UsersPage } from './pages/admin/UsersPage'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { HelpPage } from './pages/help/HelpPage'
import { MapsPage } from './pages/maps/MapsPage'
import { MessagePage } from './pages/MessagePage'
import { RidersProvider } from './riders/RidersProvider'
import { SavedItemsProvider } from './saved/SavedItemsProvider'
import { useSession } from './session/session'

// Every kind of chart on made-up numbers. A build has no such page.
const ChartSamplesPage = import.meta.env.DEV
  ? lazy(() => import('./pages/dev/ChartSamplesPage').then((m) => ({ default: m.ChartSamplesPage })))
  : null

export default function App() {
  const { user } = useSession()
  // The server refuses a guest's data requests, so none are sent.
  const isGuest = user.role === 'guest'
  return (
    <Routes>
      <Route element={isGuest ? <AppShell /> : <StaffShell />}>
        <Route element={isGuest ? <NoAccessPage /> : <RidersLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="maps" element={<MapsPage />} />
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
        <Route path="help" element={<HelpPage />} />
        <Route path="admin" element={<AdminArea />}>
          <Route index element={<Navigate to="users" replace />} />
          <Route path="users" element={<UsersPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

function StaffShell() {
  return (
    <SavedItemsProvider>
      <RidersProvider>
        <AppShell />
      </RidersProvider>
    </SavedItemsProvider>
  )
}

function NoAccessPage() {
  return (
    <MessagePage title="No access">
      Your account has no access to rider data. Ask an admin to change your role.
    </MessagePage>
  )
}

function NotFoundPage() {
  return (
    <MessagePage title="Page not found">
      There is no page at this address. Go to the <Link to="/">Dashboard</Link>.
    </MessagePage>
  )
}
