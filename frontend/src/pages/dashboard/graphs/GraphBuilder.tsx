import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ApiError, type Graph, type MetricInfo } from '../../../api'
import type { Metrics } from '../../../charts/useMetrics'
import { Button } from '../../../components/Button'
import { IconButton } from '../../../components/IconButton'
import { ChartIcon, CloseIcon, PlusIcon } from '../../../components/icons'
import { SegmentedControl } from '../../../components/SegmentedControl'
import { Select } from '../../../components/Select'
import { Slider } from '../../../components/Slider'
import { EmptyState, ErrorState, LoadingState } from '../../../components/States'
import { TextField } from '../../../components/TextField'
import { useSavedItems } from '../../../saved/savedItems'
import { PERIOD_TYPES, type PeriodType } from '../periodTypes'
import {
  allowsManyMetrics,
  canAddMetric,
  canCompare,
  canHaveBand,
  EMPTY_FORM,
  GRAPH_TYPES,
  hasPeriodSummary,
  isAvailable,
  MAX_COMPARED,
  MAX_METRICS,
  newCompare,
  newSeries,
  periodSummariesFor,
  periodSummaryOf,
  repeats,
  SUMMARY_NAMES,
  summariesFor,
  summaryOf,
  toDefinition,
  usedSeries,
  type CompareForm,
  type GraphForm,
  type SeriesForm,
  type Summary,
  type TotalSummary,
} from './definition'
import styles from './GraphBuilder.module.css'
import { GraphPreview } from './GraphPreview'
import { THRESHOLD_HINT } from './useGraphChoices'

type Props = {
  metrics: Metrics
  onSaved: (graph: Graph) => void
  /** Also runs on Escape, and after a graph is saved. */
  onClose: () => void
}

/** The window for a new graph. Show it only while it is open: then it always starts empty. */
export function GraphBuilder({ metrics, onSaved, onClose }: Props) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [isSaving, setSaving] = useState(false)
  const isDone = useRef(false)
  // Before the form's own effect, which puts the cursor in the name.
  useLayoutEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])
  // While it saves the window stays open, or a save that fails would have nowhere to say so. Chrome lets a page refuse
  // `cancel` only once, so Escape is stopped before it gets there. The focus is on no field then: all are off.
  useEffect(() => {
    if (!isSaving) return
    const stopEscape = (e: KeyboardEvent) => e.key === 'Escape' && e.preventDefault()
    document.addEventListener('keydown', stopEscape, true)
    return () => document.removeEventListener('keydown', stopEscape, true)
  }, [isSaving])

  /** Not every way to close it is a key: a phone has a gesture. */
  function handleClose() {
    if (isSaving && !isDone.current) dialog.current!.showModal()
    else onClose()
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => isSaving && e.preventDefault()}
      onClose={handleClose}
    >
      <div className={styles.top}>
        <h2 id={titleId} className={styles.title}>
          New graph
        </h2>
        <IconButton label="Close" disabled={isSaving} onClick={() => dialog.current!.close()}>
          <CloseIcon />
        </IconButton>
      </div>
      {metrics.items ? (
        <Form
          metrics={metrics.items}
          isSaving={isSaving}
          onSaving={setSaving}
          onSaved={(graph) => {
            onSaved(graph)
            isDone.current = true
            dialog.current!.close() // gives the focus back to the button that opened it
          }}
        />
      ) : metrics.error !== null ? (
        <ErrorState onRetry={metrics.retry}>{metrics.error}</ErrorState>
      ) : (
        <LoadingState />
      )}
    </dialog>
  )
}

type FormProps = {
  metrics: MetricInfo[]
  isSaving: boolean
  onSaving: (isSaving: boolean) => void
  onSaved: (graph: Graph) => void
}

function Form({ metrics, isSaving, onSaving, onSaved }: FormProps) {
  const { graphs } = useSavedItems()
  const [name, setName] = useState('')
  const [form, setForm] = useState<GraphForm>(EMPTY_FORM)
  const [nameError, setNameError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const nameField = useRef<HTMLInputElement>(null)
  // When the window opens, and when the name was refused.
  useEffect(() => nameField.current!.focus(), [nameError])
  // While it saved the button was off, and that took the focus away.
  const saveButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (error !== null) saveButton.current!.focus()
  }, [error])

  const change = (next: Partial<GraphForm>) => setForm((last) => ({ ...last, ...next }))
  const definition = useMemo(() => toDefinition(form, metrics), [form, metrics])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!definition) return
    setNameError(null)
    setError(null)
    onSaving(true)
    try {
      onSaved(await graphs.create({ name: name.trim(), definition }))
    } catch (failure) {
      onSaving(false)
      const { message } = failure as Error
      if (failure instanceof ApiError && failure.status === 409) setNameError(message)
      else setError(`The graph was not saved. ${message}`)
    }
  }

  return (
    <div className={styles.columns}>
      <form className={styles.form} onSubmit={save}>
        <fieldset className={styles.fields} disabled={isSaving}>
          <SegmentedControl
            label="Type of graph"
            options={GRAPH_TYPES}
            value={form.type}
            onChange={(type) => change({ type })}
          />
          <TextField
            ref={nameField}
            label="Name"
            value={name}
            error={nameError}
            maxLength={100}
            pattern=".*\S.*"
            title="A name with at least one letter or number"
            autoComplete="off"
            required
            onChange={(e) => setName(e.target.value)}
          />
          <MetricFields form={form} metrics={metrics} onChange={change} />
          {form.type !== 'bar_total' && <TimeFields form={form} metrics={metrics} onChange={change} />}
          {form.type === 'line' && <CompareFields form={form} onChange={change} />}
          {form.type === 'scatter' && (
            <div className={styles.group}>
              <Slider
                label="Keep highest results"
                value={form.threshold}
                hint={THRESHOLD_HINT}
                onChange={(threshold) => change({ threshold })}
              />
              <Checkbox
                label="Threshold configurable in the chart's settings"
                checked={form.thresholdConfigurable}
                onChange={(thresholdConfigurable) => change({ thresholdConfigurable })}
              />
            </div>
          )}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div>
            <Button ref={saveButton} type="submit" variant="primary">
              {isSaving ? 'Saving...' : 'Save graph'}
            </Button>
          </div>
        </fieldset>
      </form>
      <section className={styles.preview} aria-label="Preview">
        <h3 className={styles.previewTitle}>Preview with made-up data</h3>
        {definition ? (
          <GraphPreview key={form.type} name={name.trim() || 'New graph'} definition={definition} metrics={metrics} />
        ) : (
          <EmptyState title="Choose a metric" icon={<ChartIcon />}>
            The graph appears here while you build it
          </EmptyState>
        )}
      </section>
    </div>
  )
}

type PartProps = { form: GraphForm; metrics: MetricInfo[]; onChange: (next: Partial<GraphForm>) => void }

/** The lowest number that no line of the form has had. */
const nextId = (lines: { id: number }[]) => Math.max(-1, ...lines.map((line) => line.id)) + 1

const METRIC_GROUPS: { group: MetricInfo['group']; label: string }[] = [
  { group: 'training', label: 'Training' },
  { group: 'power', label: 'Power' },
  { group: 'weight', label: 'Weight' },
  { group: 'wellness', label: 'Questionnaire' },
]

/** "Best power 5 s [W/kg]": watts and W/kg have the same name. */
function metricLabel(metric: MetricInfo): string {
  const name = metric.unit && metric.unit !== metric.name ? `${metric.name} [${metric.unit}]` : metric.name
  return isAvailable(metric) ? name : `${name} - Not available yet`
}

function MetricFields({ form, metrics, onChange }: PartProps) {
  const lines = usedSeries(form)
  const isMany = allowsManyMetrics(form.type)
  const changeLine = (id: number, next: Partial<SeriesForm>) =>
    onChange({ series: form.series.map((line) => (line.id === id ? { ...line, ...next } : line)) })
  return (
    <div className={styles.group} role="group" aria-label="Metrics">
      {lines.map((line, i) => {
        const number = lines.length > 1 ? ` ${i + 1}` : ''
        const hasBand = canHaveBand(form, line, metrics)
        return (
          <div key={line.id} className={styles.group}>
            <div className={styles.line}>
              <div className={styles.wide}>
                <Select
                  label={`Metric${number}`}
                  value={line.metric}
                  required
                  onChange={(e) => changeLine(line.id, { metric: e.target.value })}
                >
                  <option value="" disabled>
                    Choose a metric
                  </option>
                  {METRIC_GROUPS.map(({ group, label }) => (
                    <optgroup key={group} label={label}>
                      {metrics
                        .filter((metric) => metric.group === group)
                        .map((metric) => (
                          <option key={metric.key} value={metric.key} disabled={!isAvailable(metric)}>
                            {metricLabel(metric)}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </Select>
              </div>
              <div className={styles.narrow}>
                <Select
                  label={`Summary${number}`}
                  value={summaryOf(form.type, line, metrics)}
                  disabled={!line.metric}
                  onChange={(e) => changeLine(line.id, { summary: e.target.value as TotalSummary })}
                >
                  {summariesFor(form.type, line, metrics).map((summary) => (
                    <option key={summary} value={summary}>
                      {SUMMARY_NAMES[summary]}
                    </option>
                  ))}
                </Select>
              </div>
              {lines.length > 1 && (
                <IconButton
                  label={`Remove metric ${i + 1}`}
                  onClick={() => onChange({ series: form.series.filter((other) => other.id !== line.id) })}
                >
                  <CloseIcon />
                </IconButton>
              )}
            </div>
            {hasBand && (
              <Checkbox
                label="Add range, from the lowest to the highest ride"
                checked={line.band}
                onChange={(band) => changeLine(line.id, { band })}
              />
            )}
          </div>
        )
      })}
      {isMany && (
        <div>
          <Button
            icon={<PlusIcon />}
            disabled={!canAddMetric(form)}
            onClick={() => onChange({ series: [...form.series, newSeries(nextId(form.series))] })}
          >
            Add metric
          </Button>
        </div>
      )}
      {form.type === 'line' && (
        <p className={styles.hint}>
          {canCompare(form) && form.compare.length > 0
            ? 'To add a metric, remove the periods to compare with.'
            : `One metric: a line for each cyclist. Up to ${MAX_METRICS} metrics: one cyclist, with an axis for each metric.`}
        </p>
      )}
      {form.type === 'bar_time' && <p className={styles.hint}>One cyclist, chosen in the chart's settings.</p>}
    </div>
  )
}

function TimeFields({ form, metrics, onChange }: PartProps) {
  return (
    <div className={styles.group}>
      <SegmentedControl
        label="Granularity"
        options={PERIOD_TYPES}
        value={form.granularity}
        onChange={(granularity) => onChange({ granularity })}
      />
      <Checkbox
        label="Granularity configurable in the chart's settings"
        checked={form.granularityConfigurable}
        onChange={(granularityConfigurable) => onChange({ granularityConfigurable })}
      />
      {hasPeriodSummary(form) && (
        <Select
          label="Combine the days of a period by"
          value={periodSummaryOf(form, metrics)}
          onChange={(e) => onChange({ periodSummary: e.target.value as Summary })}
        >
          {periodSummariesFor(form, metrics).map((summary) => (
            <option key={summary} value={summary}>
              {SUMMARY_NAMES[summary]}
            </option>
          ))}
        </Select>
      )}
    </div>
  )
}

function CompareFields({ form, onChange }: Omit<PartProps, 'metrics'>) {
  const { compare } = form
  const formId = useId()
  // With more metrics they stay, but don't count.
  const isUsed = canCompare(form)
  const changeLine = (id: number, next: Partial<CompareForm>) =>
    onChange({ compare: compare.map((line) => (line.id === id ? { ...line, ...next } : line)) })
  return (
    <div className={styles.group} role="group" aria-label="Compare time periods">
      <h3 className={styles.groupTitle}>Compare time periods</h3>
      {compare.map((line, i) => {
        const same = isUsed ? repeats(compare, line) : -1
        const error = same === -1 ? '' : `The same dates as "Go back ${same + 1}". Choose another period, or remove this one.`
        const errorId = `${formId}-${line.id}`
        return (
          <div key={line.id} className={styles.group}>
            <div className={styles.line}>
              <div className={styles.narrow}>
                <TextField
                  ref={(input) => input?.setCustomValidity(error)} // so the browser doesn't save it
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  disabled={!isUsed}
                  label={`Go back ${i + 1}`}
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  required
                  value={line.amount}
                  onChange={(e) => changeLine(line.id, { amount: e.target.value })}
                />
              </div>
              <div className={styles.wide}>
                <Select
                  label={`Unit ${i + 1}`}
                  value={line.unit}
                  disabled={!isUsed}
                  onChange={(e) => changeLine(line.id, { unit: e.target.value as PeriodType })}
                >
                  {PERIOD_TYPES.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {`${label.toLowerCase()}${line.amount === '1' ? '' : 's'} earlier`}
                    </option>
                  ))}
                </Select>
              </div>
              <IconButton
                label={`Remove period ${i + 1}`}
                onClick={() => onChange({ compare: compare.filter((other) => other.id !== line.id) })}
              >
                <CloseIcon />
              </IconButton>
            </div>
            {error && (
              <p id={errorId} className={styles.error} role="alert">
                {error}
              </p>
            )}
          </div>
        )
      })}
      <div>
        <Button
          icon={<PlusIcon />}
          disabled={!isUsed || compare.length >= MAX_COMPARED}
          onClick={() => onChange({ compare: [...compare, newCompare(compare, nextId(compare))] })}
        >
          Add period
        </Button>
      </div>
      <p className={styles.hint}>
        {isUsed
          ? 'One cyclist, with a line for each period. "1 year earlier" is the same dates a year before.'
          : compare.length > 0
            ? 'Not used: only a graph with one metric can compare periods.'
            : 'Only for a graph with one metric.'}
      </p>
    </div>
  )
}

type CheckboxProps = { label: string; checked: boolean; onChange: (checked: boolean) => void }

const Checkbox = ({ label, checked, onChange }: CheckboxProps) => (
  <label className={styles.checkbox}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
)
