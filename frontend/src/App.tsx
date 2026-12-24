import { Link, Route, Routes } from 'react-router'
import { AppShell } from './layout/AppShell'
import { RidersLayout } from './layout/RidersLayout'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { MessagePage } from './pages/MessagePage'
import { RidersProvider } from './riders/RidersProvider'
import { useSession } from './session/session'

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
