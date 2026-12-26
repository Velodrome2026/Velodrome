import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Graph, MetricInfo, View } from '../../../api'
import type { Metrics } from '../../../charts/useMetrics'
import { Button } from '../../../components/Button'
import { Checkbox } from '../../../components/Checkbox'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { IconButton } from '../../../components/IconButton'
import { ChevronDownIcon, CloseIcon, DeleteIcon, EditIcon, PlusIcon } from '../../../components/icons'
import { ErrorState, LoadingState } from '../../../components/States'
import { useModalDialog } from '../../../components/useModalDialog'
import { useSavedItems } from '../../../saved/savedItems'
import { CHARTS, chartsOfView, graphKey, isAvailable, type ShownId } from '../charts'
import { chartDetails, graphDetails, type Detail } from './details'
import styles from './ManageGraphs.module.css'

type Props = {
  /** The charts and graphs on the page. */
  shown: ShownId[]
  metrics: Metrics
  /** The graph builder is open above it. */
  isCovered: boolean
  onToggleChart: (id: ShownId) => void
  onNewGraph: () => void
  onEditGraph: (graph: Graph) => void
  /** Also runs on Escape. */
  onClose: () => void
}

/** A drawer with the user's own graphs and the ready-made ones: show, hide, look into, edit and delete. */
export function ManageGraphs({ shown, metrics, isCovered, onToggleChart, onNewGraph, onEditGraph, onClose }: Props) {
  const { graphs, views } = useSavedItems()
  const titleId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  /** The graph that the user is asked about. */
  const [asking, setAsking] = useState<Graph | null>(null)
  const [isDeleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { close, dialogProps } = useModalDialog(isDeleting, onClose)

  // A window above it gives the focus back to its button. That is gone when the graph was deleted, here or elsewhere.
  const isOnTop = !isCovered && asking === null
  useEffect(() => {
    if (isOnTop && document.activeElement === document.body) title.current!.focus()
  }, [isOnTop])

  async function remove(graph: Graph) {
    setAsking(null)
    setError(null)
    setDeleting(true)
    try {
      await graphs.remove(graph.graph_id)
    } catch (failure) {
      setError(`"${graph.name}" was not deleted. ${(failure as Error).message}`)
    } finally {
      setDeleting(false)
    }
  }

  const row = (id: ShownId, name: string, describe: (metrics: MetricInfo[]) => Detail[] | null, rest?: RowExtras) => (
    <GraphRow
      key={id}
      name={name}
      isShown={shown.includes(id)}
      onToggle={() => onToggleChart(id)}
      metrics={metrics}
      describe={describe}
      {...rest}
    />
  )

  return (
    <>
      <dialog className={styles.drawer} aria-labelledby={titleId} {...dialogProps}>
        <div className={styles.top}>
          <h2 ref={title} id={titleId} className={styles.title} tabIndex={-1}>
            Manage graphs
          </h2>
          <Button icon={<PlusIcon />} disabled={!graphs.items} onClick={onNewGraph}>
            New graph
          </Button>
          <IconButton label="Close" disabled={isDeleting} onClick={close}>
            <CloseIcon />
          </IconButton>
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.lists}>
          <h3 className={styles.listTitle}>My Graphs</h3>
          {graphs.error !== null ? (
            <ErrorState onRetry={graphs.retryLoad}>{graphs.error}</ErrorState>
          ) : graphs.items === null ? (
            <LoadingState />
          ) : graphs.items.length === 0 ? (
            <p className={styles.hint}>You have no graphs of your own yet. Choose "New graph" to make one.</p>
          ) : (
            <ul className={styles.list} aria-label="My Graphs">
              {graphs.items.map((graph) =>
                row(graphKey(graph.graph_id), graph.name, (items) => graphDetails(graph.definition, items), {
                  actions: (
                    <>
                      <IconButton label={`Edit: ${graph.name}`} disabled={isDeleting} onClick={() => onEditGraph(graph)}>
                        <EditIcon />
                      </IconButton>
                      <IconButton label={`Delete: ${graph.name}`} disabled={isDeleting} onClick={() => setAsking(graph)}>
                        <DeleteIcon />
                      </IconButton>
                    </>
                  ),
                }),
              )}
            </ul>
          )}
          <h3 className={styles.listTitle}>Basic Graphs</h3>
          <ul className={styles.list} aria-label="Basic Graphs">
            {CHARTS.map(({ id, name }) =>
              row(id, name, (items) => chartDetails(id, items), { isAvailable: isAvailable(id) }),
            )}
          </ul>
        </div>
      </dialog>
      {/* Beside the drawer, not in it: React would tell the drawer too that this one closed. */}
      {asking && (
        <ConfirmDialog
          title="Delete this graph?"
          confirmLabel="Delete"
          onCancel={() => setAsking(null)}
          onConfirm={() => void remove(asking)}
        >
          "{asking.name}" will be deleted. This can't be undone. {viewsText(asking, views.items)}
        </ConfirmDialog>
      )}
    </>
  )
}

/** What happens to the saved views that show the graph. `views` is null when they aren't known. */
function viewsText(graph: Graph, views: View[] | null): string {
  if (views === null) return 'Saved views that use it stay, without this graph.'
  const names = views.filter((view) => chartsOfView(view).includes(graphKey(graph.graph_id))).map(({ name }) => `"${name}"`)
  if (names.length === 0) return 'No saved view uses it.'
  if (names.length === 1) return `The saved view ${names[0]} uses it. The view stays, without this graph.`
  return `The saved views ${names.slice(0, -1).join(', ')} and ${names.at(-1)} use it. The views stay, without this graph.`
}

type RowExtras = { isAvailable?: boolean; actions?: ReactNode }

type RowProps = RowExtras & {
  name: string
  isShown: boolean
  onToggle: () => void
  metrics: Metrics
  /** null: there is nothing to describe yet. */
  describe: (metrics: MetricInfo[]) => Detail[] | null
}

function GraphRow({ name, isShown, onToggle, metrics, describe, isAvailable: canShow = true, actions }: RowProps) {
  const [isOpen, setOpen] = useState(false)
  const detailsId = useId()
  return (
    <li className={styles.item}>
      <div className={styles.row}>
        <div className={styles.name}>
          <Checkbox
            label={canShow ? name : `${name} · Not available yet`}
            checked={isShown}
            // One that is already on, from the browser's storage or a view, can still be switched off.
            isOff={!canShow && !isShown}
            onChange={onToggle}
          />
        </div>
        {actions}
        <IconButton
          label={`Details: ${name}`}
          aria-expanded={isOpen}
          aria-controls={isOpen ? detailsId : undefined}
          onClick={() => setOpen(!isOpen)}
        >
          <ChevronDownIcon />
        </IconButton>
      </div>
      {isOpen && (
        <div id={detailsId} className={styles.details}>
          {canShow ? (
            <Details metrics={metrics} describe={describe} />
          ) : (
            <p>From the riders' questionnaire. The app can't show its answers yet.</p>
          )}
        </div>
      )}
    </li>
  )
}

function Details({ metrics, describe }: Pick<RowProps, 'metrics' | 'describe'>) {
  if (metrics.error !== null) return <ErrorState onRetry={metrics.retry}>{metrics.error}</ErrorState>
  if (!metrics.items) return <LoadingState />
  return (
    <dl>
      {describe(metrics.items)?.map(({ label, values }) => (
        <div key={label}>
          <dt>{label}</dt>
          {values.map((value, i) => (
            <dd key={i}>{value}</dd>
          ))}
        </div>
      ))}
    </dl>
  )
}
