import { useMemo, useState } from 'react'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import {
  Badge,
  Button,
  DataState,
  DataTable,
  Panel,
  SegmentedControl,
  Select,
  Stat,
  StatStrip,
  type BadgeTone,
  type Column,
} from '../../components'
import { formatDate, formatDuration, formatNumber } from '../../lib/format'
import { powerCurveOption, trainingLoadOption, weeklyLoadOption } from './charts'
import { SAMPLE_RIDERS, SAMPLE_RIDES, TEAM_BAND, sampleTrainingLoad, weeklyTotals, type SampleRide } from './sampleData'
import styles from './DesignPage.module.css'

const SEASONS = [
  { value: '2024', label: '2024' },
  { value: '2023', label: '2023' },
  { value: '2022', label: '2022' },
] as const

const UNITS = [
  { value: 'wkg', label: 'W/kg' },
  { value: 'w', label: 'Watts' },
] as const

const RIDE_COLUMNS: Column<SampleRide>[] = [
  { key: 'date', header: 'Date', value: (r) => r.date, render: (r) => formatDate(r.date), width: '120px' },
  {
    key: 'title',
    header: 'Ride',
    value: (r) => r.title,
    render: (r) => (
      <span className={styles.rideTitle}>
        {r.title}
        {r.kind === 'Race' && <Badge tone="info">Race</Badge>}
      </span>
    ),
  },
  { key: 'time', header: 'Time', value: (r) => r.hours, render: (r) => formatDuration(r.hours), numeric: true },
  { key: 'distance', header: 'Distance', unit: 'km', value: (r) => r.distanceKm, render: (r) => formatNumber(r.distanceKm, 1), numeric: true },
  { key: 'elevation', header: 'Climbing', unit: 'm', value: (r) => r.elevationM, render: (r) => formatNumber(r.elevationM), numeric: true },
  { key: 'tss', header: 'TSS', value: (r) => r.tss, numeric: true },
  { key: 'avgPower', header: 'Avg power', unit: 'W', value: (r) => r.avgPower, numeric: true },
  { key: 'np', header: 'NP', unit: 'W', value: (r) => r.normalizedPower, numeric: true },
  { key: 'hr', header: 'Avg HR', unit: 'bpm', value: (r) => r.avgHr, numeric: true },
]

/** Plain words for a form value (yesterday's fitness minus fatigue). Thresholds are a first draft. */
function describeForm(value: number): { label: string; tone: BadgeTone } {
  if (value < -30) return { label: 'Very tired', tone: 'danger' }
  if (value < -10) return { label: 'Building fitness', tone: 'success' }
  if (value <= 5) return { label: 'Neutral', tone: 'neutral' }
  if (value <= 25) return { label: 'Fresh', tone: 'info' }
  return { label: 'Losing fitness', tone: 'warning' }
}

/** Reference page: every component with made-up numbers, laid out like a real rider page. */
export function DesignPage() {
  const tokens = useChartTokens()
  const [season, setSeason] = useState<(typeof SEASONS)[number]['value']>('2024')
  const [unit, setUnit] = useState<(typeof UNITS)[number]['value']>('wkg')

  const load = useMemo(() => sampleTrainingLoad(), [])
  const weeks = useMemo(() => weeklyTotals(load).slice(-12), [load])
  const today = load[load.length - 1]
  const weekAgo = load[load.length - 8]

  const loadOption = useMemo(() => trainingLoadOption(load, tokens), [load, tokens])
  const weeklyOption = useMemo(() => weeklyLoadOption(weeks, tokens), [weeks, tokens])
  const curveOption = useMemo(() => powerCurveOption(SAMPLE_RIDERS, TEAM_BAND, unit, tokens), [unit, tokens])

  const form = describeForm(today.form)
  const hours = (from: number, to?: number) => load.slice(from, to).reduce((sum, d) => sum + d.tss, 0) / 62
  const last7 = hours(-7)
  const previous7 = hours(-14, -7)

  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <p>
          Every component, filled with made-up numbers and laid out the way a rider page will be. Use it to check the
          look in light and dark mode before building with real data.
        </p>
        <Badge>Sample data</Badge>
      </div>

      <div className={styles.toolbar}>
        <Select label="Season" options={[...SEASONS]} value={season} onChange={setSeason} />
        <span className={styles.toolbarNote}>Rider A, as of {formatDate(today.date)}</span>
      </div>

      <StatStrip label="Key numbers">
        <Stat
          label="Fitness"
          metric="fitness"
          value={Math.round(today.fitness)}
          delta={{ value: Math.round(today.fitness - weekAgo.fitness), period: 'in 7 days', better: 'up' }}
        />
        <Stat
          label="Fatigue"
          metric="fatigue"
          value={Math.round(today.fatigue)}
          delta={{ value: Math.round(today.fatigue - weekAgo.fatigue), period: 'in 7 days', better: 'neither' }}
        />
        <Stat
          label="Form"
          metric="form"
          value={Math.round(today.form)}
          hint={<Badge tone={form.tone}>{form.label}</Badge>}
        />
        <Stat
          label="Last 7 days"
          value={last7}
          decimals={1}
          unit="h"
          delta={{ value: +(last7 - previous7).toFixed(1), period: 'vs the week before', better: 'neither' }}
        />
        <Stat label="Heart rate" value={null} unit="bpm" hint="Not recorded in 2023 and 2024" />
      </StatStrip>

      <Panel
        title="Training load"
        description="Fitness, fatigue and form in TSS per day, last 20 weeks"
        footnote="Fitness is the 42-day weighted average of daily TSS, fatigue the 7-day one. Form is yesterday's fitness minus yesterday's fatigue: below zero means carrying fatigue."
      >
        <Chart
          option={loadOption}
          height={300}
          summary={`Training load chart. Fitness rose from ${formatNumber(load[0].fitness)} to ${formatNumber(today.fitness)}; form is ${formatNumber(today.form)} on the last day.`}
        />
      </Panel>

      <div className={styles.columns}>
        <Panel
          title="Power curve"
          description={unit === 'wkg' ? 'Best power for each duration this season, in W/kg' : 'Best power for each duration this season, in watts'}
          actions={<SegmentedControl label="Power unit" options={[...UNITS]} value={unit} onChange={setUnit} />}
          footnote={unit === 'wkg' ? 'Shaded: the middle half of the team (25th to 75th percentile).' : 'Team range shown in W/kg only.'}
        >
          <Chart
            option={curveOption}
            height={280}
            summary="Power curve for Rider A and Rider B. Rider B is stronger up to 1 minute, Rider A from 2 minutes on."
          />
        </Panel>

        <Panel title="Weekly load" description="TSS per week, last 12 weeks" footnote="The lighter bar is the current week, still in progress.">
          <Chart
            option={weeklyOption}
            height={280}
            summary="Weekly training stress for the last 12 weeks, with an easier week after every three."
          />
        </Panel>
      </div>

      <Panel
        title="Recent rides"
        description="Click a column to sort"
        flush
        footnote="– means not recorded. Heart rate is missing for races in this sample, as in the 2023–2024 data."
      >
        <DataTable
          caption="Recent rides for Rider A"
          columns={RIDE_COLUMNS}
          rows={SAMPLE_RIDES}
          getRowKey={(r) => r.id}
          initialSort={{ key: 'date', direction: 'desc' }}
        />
      </Panel>

      <h2 className={styles.sectionTitle}>States</h2>
      <div className={styles.states}>
        <Panel title="Loading" description="While data is on its way">
          <DataState status="loading" height={150}>
            {null}
          </DataState>
        </Panel>
        <Panel title="Empty" description="The selection has no data">
          <DataState status="empty" height={150} emptyText="No rides with power in 2019. Try another season.">
            {null}
          </DataState>
        </Panel>
        <Panel title="Error" description="The data could not be loaded">
          <DataState
            status="error"
            height={150}
            errorText="The database didn't answer. Check that the database container is running."
            onRetry={() => undefined}
          >
            {null}
          </DataState>
        </Panel>
      </div>

      <h2 className={styles.sectionTitle}>Controls and labels</h2>
      <Panel>
        <div className={styles.specimens}>
          <div className={styles.specimenRow}>
            <Button variant="primary">Save view</Button>
            <Button>Export CSV</Button>
            <Button variant="ghost">Reset</Button>
            <Button variant="primary" loading>
              Saving
            </Button>
            <Button disabled>Compare</Button>
            <Button size="sm">Small</Button>
          </div>
          <div className={styles.specimenRow}>
            <Badge>Neutral</Badge>
            <Badge tone="info">Race</Badge>
            <Badge tone="success">Complete</Badge>
            <Badge tone="warning">Partial data</Badge>
            <Badge tone="danger">Missing</Badge>
          </div>
        </div>
      </Panel>
    </div>
  )
}
