import { useId, useState, type FormEvent } from 'react'
import type { View } from '../../api'
import { Button } from '../../components/Button'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { IconButton } from '../../components/IconButton'
import { CheckIcon, MoreIcon } from '../../components/icons'
import { Popover } from '../../components/Popover'
import popover from '../../components/Popover.module.css'
import { ErrorState } from '../../components/States'
import { TextField } from '../../components/TextField'
import { useSavedItems } from '../../saved/savedItems'
import { chartsOfView, isViewChanged, untickedByView, viewCharts, type ShownId } from './charts'
import styles from './ViewTabs.module.css'

type Props = {
  /** The charts and graphs on the page. */
  shown: ShownId[]
  /** The ones left out of the menu. */
  unticked: ShownId[]
  onShow: (charts: ShownId[], unticked: ShownId[]) => void
  /** The view that was opened last. It may be deleted since. */
  openId: number | null
  onOpenIdChange: (viewId: number | null) => void
}

/** The user's saved views: opening one replaces the charts on the page and the menu, and closing it keeps them. */
export function ViewTabs({ shown, unticked, onShow, openId, onOpenIdChange }: Props) {
  const { views, graphs } = useSavedItems()
  /** The name being typed: for a new view, or the id of the view to rename. */
  const [naming, setNaming] = useState<'new' | number | null>(null)
  const [deleting, setDeleting] = useState<View | null>(null)
  const [isSaving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const find = (viewId: number | null | 'new') => views.items?.find((view) => view.view_id === viewId)
  const open = find(openId)
  const renaming = find(naming)
  const isChanged = open !== undefined && isViewChanged(open, shown, unticked, graphs.items)
  // Without the list of graphs a new view would leave out the ones that aren't known, and opening it would untick them.
  const canCreate = graphs.items !== null
  const whyNotId = useId()
  const whyNot = graphs.error !== null ? 'A new view can be saved once My Graphs has loaded.' : 'My Graphs is still loading.'

  async function save(action: () => Promise<void>, failed = '') {
    setError(null)
    setSaving(true)
    try {
      await action()
    } catch (failure) {
      setError(failed + (failure as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function startNaming(target: 'new' | number | null) {
    setError(null)
    setNaming(target)
  }

  function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    void save(async () => {
      if (renaming) {
        // The view's own charts and menu: changes are saved only by "Update view".
        await views.update(renaming.view_id, { name, shown: renaming.shown, available: renaming.available })
      } else {
        onOpenIdChange((await views.create({ name, ...viewCharts(shown, unticked, graphs.items) })).view_id)
      }
      setNaming(null)
    })
  }

  return (
    <div role="group" aria-label="Views">
      <h2 className={styles.title}>Views</h2>
      {views.error !== null && <ErrorState onRetry={views.retryLoad}>{views.error}</ErrorState>}
      {views.items && (
        <fieldset className={styles.row} disabled={isSaving}>
          {views.items.map((view) => (
            <div key={view.view_id} className={styles.view}>
              <button
                type="button"
                className={styles.tab}
                aria-pressed={view === open}
                title={view.name}
                onClick={() => {
                  setError(null)
                  if (view === open) return onOpenIdChange(null)
                  onShow(chartsOfView(view), untickedByView(view, unticked, graphs.items))
                  onOpenIdChange(view.view_id)
                }}
              >
                {view === open && <CheckIcon />}
                <span className={styles.name}>{view.name}</span>
              </button>
              <Popover
                label={`Options: ${view.name}`}
                closeOnChoice
                button={(props) => (
                  <IconButton label={`Options: ${view.name}`} {...props}>
                    <MoreIcon />
                  </IconButton>
                )}
              >
                <button type="button" className={popover.choice} onClick={() => startNaming(view.view_id)}>
                  Rename
                </button>
                <button type="button" className={popover.choice} onClick={() => setDeleting(view)}>
                  Delete
                </button>
              </Popover>
            </div>
          ))}
          {isChanged && (
            <Button
              onClick={() =>
                save(
                  () => views.update(open.view_id, { name: open.name, ...viewCharts(shown, unticked, graphs.items, open) }),
                  `"${open.name}" was not updated. `,
                )
              }
            >
              Update view
            </Button>
          )}
          <Button
            // Not `disabled`: the keyboard must still reach it, to hear why.
            aria-disabled={!canCreate || undefined}
            aria-describedby={canCreate ? undefined : whyNotId}
            title={canCreate ? undefined : whyNot}
            onClick={() => canCreate && startNaming('new')}
          >
            Save current view
          </Button>
        </fieldset>
      )}
      {/* Loading is short, so a text that comes and goes would only move the page. */}
      {views.items && !canCreate && (
        <p id={whyNotId} className={graphs.error !== null ? styles.hint : 'visually-hidden'}>
          {whyNot}
        </p>
      )}

      {(naming === 'new' || renaming) && (
        <form key={naming} className={styles.form} onSubmit={submitName}>
          <div className={styles.field}>
            <TextField
              label={renaming ? `New name for ${renaming.name}` : 'Name of the new view'}
              name="name"
              defaultValue={renaming?.name}
              maxLength={100}
              pattern=".*\S.*"
              title="A name with at least one letter or number"
              autoComplete="off"
              required
              autoFocus
            />
          </div>
          <Button type="submit" disabled={isSaving || (!renaming && !canCreate)}>
            Save
          </Button>
          <Button disabled={isSaving} onClick={() => startNaming(null)}>
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete this view?"
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null)
            startNaming(null)
            void save(() => views.remove(deleting.view_id), `"${deleting.name}" was not deleted. `)
          }}
        >
          "{deleting.name}" will be deleted. The charts on the page stay.
        </ConfirmDialog>
      )}
    </div>
  )
}
