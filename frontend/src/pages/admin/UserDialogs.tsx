import { approveUser, updateUser, type ManagedUser, type UserChanges } from '../../api'
import { Select } from '../../components/Select'
import { TextField } from '../../components/TextField'
import { FormDialog } from './FormDialog'
import { displayName, ROLES } from './users'

type Props = {
  user: ManagedUser
  /** Sends the change, then loads the list again. */
  onSave: (request: Promise<void>) => Promise<void>
  onClose: () => void
}

const roleOptions = ROLES.map(({ role, label }) => (
  <option key={role} value={role}>
    {label}
  </option>
))

export function ApproveDialog({ user, onSave, onClose }: Props) {
  return (
    <FormDialog
      title={`Approve ${displayName(user)}?`}
      submitLabel="Approve"
      onClose={onClose}
      onSubmit={(form) => onSave(approveUser(user.user_id, form.get('role') as ManagedUser['role']))}
    >
      <p>{user.email}</p>
      <p>
        Anyone can ask with somebody else's email. First contact the person in a way you already know, and let them try
        to sign in. Approve only if the site tells them that their account is waiting for approval.
      </p>
      <Select label="Role" name="role" defaultValue="" required>
        <option value="" disabled>
          Choose a role
        </option>
        {roleOptions}
      </Select>
    </FormDialog>
  )
}

export function EditDialog({ user, onSave, onClose }: Props) {
  async function save(form: FormData) {
    const changes = changesIn(form, user)
    if (Object.keys(changes).length > 0) await onSave(updateUser(user.user_id, changes))
  }

  return (
    <FormDialog title="Edit user" submitLabel="Save" onClose={onClose} onSubmit={save}>
      <TextField label="Name" name="name" defaultValue={user.name ?? ''} autoComplete="off" />
      {/* Not type="email": the browser would refuse an unusual old address even when only the role changes. */}
      <TextField label="Email, used to sign in" name="email" defaultValue={user.email} autoComplete="off" />
      <Select label="Role" name="role" defaultValue={user.role}>
        {roleOptions}
      </Select>
    </FormDialog>
  )
}

/** Only what is different: the server doesn't check the rest, so an old account without a name can get a new role. */
function changesIn(form: FormData, user: ManagedUser): UserChanges {
  const name = String(form.get('name'))
  const email = String(form.get('email'))
  const role = form.get('role') as ManagedUser['role']
  return {
    ...(name !== (user.name ?? '') && { name: name.trim() }),
    ...(email !== user.email && { email: email.trim() }),
    ...(role !== user.role && { role }),
  }
}
