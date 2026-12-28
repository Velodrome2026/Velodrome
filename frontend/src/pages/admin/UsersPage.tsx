import { useEffect, useRef, useState, type ReactNode } from 'react'
import { activateUser, deactivateUser, getUsers, rejectUser, type ManagedUser } from '../../api'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Select } from '../../components/Select'
import { EmptyState, ErrorState, LoadingState } from '../../components/States'
import { TextField } from '../../components/TextField'
import { formatDay } from '../../lib/dates'
import { load } from '../../lib/load'
import { useSession } from '../../session/session'
import { ApproveDialog, EditDialog } from './UserDialogs'
import { displayName, findAccounts, ROLES, type RoleFilter } from './users'
import styles from './UsersPage.module.css'

const PAGE_SIZE = 20

type Asking = { action: 'approve' | 'reject' | 'edit' | 'deactivate'; user: ManagedUser }

/** All accounts. An admin decides the requests, and edits, deactivates and activates the others. */
export function UsersPage() {
  const { user: me, refresh } = useSession()
  const [users, setUsers] = useState<ManagedUser[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  /** The open window, and the user it is about. */
  const [asking, setAsking] = useState<Asking | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosenPage, setChosenPage] = useState(1)
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<RoleFilter>('all')
  const title = useRef<HTMLHeadingElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const accountsTitle = useRef<HTMLHeadingElement>(null)
  const errorText = useRef<HTMLParagraphElement>(null)

  useEffect(
    () =>
      load(
        getUsers,
        (loaded) => {
          setUsers(loaded)
          setLoadError(null)
        },
        setLoadError,
      ),
    [version],
  )

  // The button that had the focus is gone when its row moved or was deleted.
  useEffect(() => {
    const isLost = asking === null && document.activeElement === document.body
    if (version > 0 && isLost) title.current!.focus({ preventScroll: true })
  }, [users, version, asking])

  // The button may be far down the list.
  useEffect(() => {
    if (error) errorText.current!.scrollIntoView({ block: 'center' })
  }, [error])

  function reload() {
    setLoadError(null)
    setVersion((now) => now + 1)
  }

  /** Loads the list again also after a refusal: somebody else may have changed the account. */
  async function save(user: ManagedUser, request: Promise<void>) {
    setError(null)
    try {
      await request
    } catch (failure) {
      reload()
      throw failure
    }
    if (user.user_id === me.user_id) refresh()
    else reload()
  }

  /** For the changes without a form: what went wrong is shown above the lists. */
  async function change(user: ManagedUser, send: (userId: number) => Promise<void>) {
    setAsking(null)
    try {
      await save(user, send(user.user_id))
    } catch (failure) {
      setError(`${displayName(user)} was not changed. ${(failure as Error).message}`)
    }
  }

  const actionButton = (user: ManagedUser, label: string, onClick: () => void) => (
    <Button aria-label={`${label}: ${displayName(user)}`} onClick={onClick}>
      {label}
    </Button>
  )
  const askButton = (user: ManagedUser, label: string, action: Asking['action']) =>
    actionButton(user, label, () => {
      setError(null)
      setAsking({ action, user })
    })

  const waiting = users?.filter((user) => user.status === 'pending') ?? []
  const accounts = users?.filter((user) => user.status !== 'pending') ?? []
  const found = findAccounts(accounts, search, role)
  const pageCount = Math.max(1, Math.ceil(found.length / PAGE_SIZE))
  const page = Math.min(chosenPage, pageCount) // the list can get shorter
  const dialog = asking && {
    user: asking.user,
    onSave: (request: Promise<void>) => save(asking.user, request),
    onClose: () => setAsking(null),
  }

  return (
    <section className={styles.page}>
      <title>Users - Velodrome</title>
      <h1 ref={title} className={styles.title} tabIndex={-1}>
        Users
      </h1>
      {error && (
        <p ref={errorText} className={styles.error} role="alert">
          {error}
        </p>
      )}
      {loadError !== null ? (
        <ErrorState onRetry={reload}>{loadError}</ErrorState>
      ) : users === null ? (
        <LoadingState />
      ) : (
        <>
          <h2 className={styles.listTitle}>Waiting requests ({waiting.length})</h2>
          {waiting.length === 0 ? (
            <p className={styles.hint}>Nobody is waiting for approval.</p>
          ) : (
            <UserTable label="Waiting requests" columns={['Name', 'Email', 'Asked on']}>
              {waiting.map((user) => (
                <UserRow key={user.user_id} user={user}>
                  <td>{user.created_on ? formatDay(user.created_on.slice(0, 10)) : <NoValue />}</td>
                  <td className={styles.actions}>
                    {askButton(user, 'Approve', 'approve')}
                    {askButton(user, 'Reject', 'reject')}
                  </td>
                </UserRow>
              ))}
            </UserTable>
          )}
          <h2 ref={accountsTitle} className={styles.listTitle}>
            Accounts ({found.length === accounts.length ? accounts.length : `${found.length} of ${accounts.length}`})
          </h2>
          <div className={styles.filters}>
            <TextField
              ref={searchField}
              label="Search by name or email"
              type="search"
              autoComplete="off"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setChosenPage(1)
              }}
            />
            <Select
              label="Role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as RoleFilter)
                setChosenPage(1)
              }}
            >
              <option value="all">All roles</option>
              {ROLES.map((option) => (
                <option key={option.role} value={option.role}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
          {found.length === 0 ? (
            <EmptyState
              title="No accounts were found"
              action={
                <Button
                  onClick={() => {
                    setSearch('')
                    setRole('all')
                    searchField.current!.focus() // this button goes away
                  }}
                >
                  Reset filter
                </Button>
              }
            />
          ) : (
            <UserTable label="Accounts" columns={['Name', 'Email', 'Role', 'Status']}>
              {found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((user) => (
                <UserRow key={user.user_id} user={user}>
                  <td className={styles.word}>{user.role}</td>
                  <td className={styles.word}>{user.status}</td>
                  <td className={styles.actions}>
                    {askButton(user, 'Edit', 'edit')}
                    {user.status === 'active'
                      ? askButton(user, 'Deactivate', 'deactivate')
                      : actionButton(user, 'Activate', () => void change(user, activateUser))}
                  </td>
                </UserRow>
              ))}
            </UserTable>
          )}
          {pageCount > 1 && (
            <Pager
              page={page}
              pageCount={pageCount}
              onChange={(next) => {
                setChosenPage(next)
                accountsTitle.current!.scrollIntoView({ block: 'nearest' })
              }}
            />
          )}
        </>
      )}
      {dialog && asking.action === 'approve' && <ApproveDialog {...dialog} />}
      {dialog && asking.action === 'edit' && <EditDialog {...dialog} />}
      {dialog && asking.action === 'reject' && (
        <ConfirmDialog
          title="Reject this request?"
          confirmLabel="Reject"
          onCancel={dialog.onClose}
          onConfirm={() => void change(asking.user, rejectUser)}
        >
          The request of {displayName(asking.user)} ({asking.user.email}) will be deleted. They can ask again.
        </ConfirmDialog>
      )}
      {dialog && asking.action === 'deactivate' && (
        <ConfirmDialog
          title={asking.user.user_id === me.user_id ? 'Deactivate your own account?' : 'Deactivate this account?'}
          confirmLabel="Deactivate"
          onCancel={dialog.onClose}
          onConfirm={() => void change(asking.user, deactivateUser)}
        >
          {displayName(asking.user)} ({asking.user.email}) will be signed out and can't sign in until an admin activates
          the account again. Their saved views and graphs are kept.
        </ConfirmDialog>
      )}
    </section>
  )
}

type PagerProps = { page: number; pageCount: number; onChange: (page: number) => void }

function Pager({ page, pageCount, onChange }: PagerProps) {
  // Not `disabled`: that would drop the keyboard focus on the first and last page.
  const step = (label: string, next: number) => {
    const isPossible = next >= 1 && next <= pageCount
    return (
      <Button aria-disabled={!isPossible} onClick={() => isPossible && onChange(next)}>
        {label}
      </Button>
    )
  }
  return (
    <nav className={styles.pager} aria-label="Pages of accounts">
      {step('Previous', page - 1)}
      <span role="status">
        Page {page} of {pageCount}
      </span>
      {step('Next', page + 1)}
    </nav>
  )
}

/** The last column has the buttons. */
function UserTable({ label, columns, children }: { label: string; columns: string[]; children: ReactNode }) {
  return (
    <table className={styles.table} aria-label={label}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

function UserRow({ user, children }: { user: ManagedUser; children: ReactNode }) {
  return (
    <tr data-status={user.status}>
      <th scope="row">{user.name || <NoValue />}</th>
      <td>{user.email}</td>
      {children}
    </tr>
  )
}

function NoValue() {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="visually-hidden">No data</span>
    </>
  )
}
