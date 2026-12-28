import { Outlet } from 'react-router'
import { useSession } from '../../session/session'
import { MessagePage } from '../MessagePage'

/** Every page under /admin. Hiding them is a convenience, not protection: the server checks the role on every request. */
export function AdminArea() {
  const { user } = useSession()
  if (user.role !== 'admin') return <MessagePage title="Admin">Only admins can open this page.</MessagePage>
  return <Outlet />
}
