import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getCompare, getRiders, getSeasons, type Compare, type Rider } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, DateField, EmptyState, Panel, SegmentedControl, Select, Skeleton } from '../../components'
import { formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import {
  DURATION_LABELS,
  GROUPS,
  MAX_RIDERS,
  durationsWithoutPlaces,
  parseRiderIds,
  placeShort,
  placeText,
  radarOption,
  radarSummary,
} from './compare'
import {
  MONTHS,
  PERIOD_MODES,
  apiWindow,
  monthOf,
  monthWindow,
  periodLabel,
  readWindow,
  seasonWindow,
  windowParams,
  type PeriodMode,
  type Window,
} from './period'
import styles from './ComparePage.module.css'

/** Rider colour i as a CSS variable (same order as the chart's series colours). */
const colour = (i: number) => `var(--chart-${i + 1})`

function Picker({ riders, selected, onToggle }: { riders: Rider[]; selected: number[]; onToggle: (id: number) => void }) {
  const full = selected.length >= MAX_RIDERS
  return (
    <div className={styles.picker} role="group" aria-label={`Riders to compare (up to ${MAX_RIDERS})`}>
      {riders.map((r) => {
        const index = selected.indexOf(r.id)
        const on = index >= 0
        return (
          <button
            key={r.id}
            type="button"
            className={styles.chip}
            aria-pressed={on}
            disabled={!on && full}
            onClick={() => onToggle(r.id)}
            style={on ? { borderColor: colour(index) } : undefined}
          >
            {on && <span className={styles.swatch} style={{ background: colour(index) }} aria-hidden="true" />}
            {r.name}
          </button>
        )
      })}
    </div>
  )
}

function PowerTable({ c }: { c: Compare }) {
  const seconds = Object.keys(DURATION_LABELS).map(Number)
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <caption className="visually-hidden">{`Best power in W/kg in ${periodLabel(c.period.start, c.period.end)} and place on the team`}</caption>
        <thead>
          <tr>
            <th scope="col">Rider</th>
            {seconds.map((s) => (
              <th key={s} scope="col" className={styles.num}>
                {DURATION_LABELS[s]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {c.riders.map((r, i) => (
            <tr key={r.id}>
              <th scope="row">
                <span className={styles.swatch} style={{ background: colour(i) }} aria-hidden="true" />
                {r.name}
              </th>
              {r.power.map((p) => {
                // One check for both: the "#2" people see and the "2nd of 29 on the team" screen readers hear.
                const place = placeText(p)
                return (
                  <td key={p.seconds} className={styles.num}>
                    {formatNumber(p.wkg, 2)}
                    {place !== null && (
                      <>
                        <span className={styles.place} aria-hidden="true">
                          {' '}
                          {placeShort(p)}
                        </span>
                        <span className="visually-hidden">, {place}</span>
                      </>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
          <tr className={styles.teamRow}>
            <th scope="row">Team median</th>
            {seconds.map((s) => {
              const t = c.team.find((x) => x.seconds === s)
              return (
                <td key={s} className={styles.num}>
                  {formatNumber(t?.p50_wkg ?? null, 2)}
                </td>
              )
            })}
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function SideBySide({ c }: { c: Compare }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <caption className="visually-hidden">{`Riders side by side in ${periodLabel(c.period.start, c.period.end)}`}</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Measure</span>
            </th>
            {c.riders.map((r, i) => (
              <th key={r.id} scope="col" className={styles.num}>
                <span className={styles.swatch} style={{ background: colour(i) }} aria-hidden="true" />
                <Link to={`/riders/${r.id}?season=${c.season}`} className={styles.riderLink}>
                  {r.name}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        {GROUPS.map((g) => (
          <tbody key={g.title}>
            <tr className={styles.groupRow}>
              <th scope="colgroup" colSpan={c.riders.length + 1}>
                {g.title}
              </th>
            </tr>
            {g.rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" title={row.hint}>
                  {row.label}
                  {row.unit && <span className={styles.unit}> ({row.unit})</span>}
                </th>
                {c.riders.map((r) => (
                  <td key={r.id} className={styles.num}>
                    {row.value(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

/** What the power panel shows, for the season or a window, and which durations have no places. */
function powerDescription(c: Compare): string {
  const label = periodLabel(c.period.start, c.period.end)
  const whole = label === String(c.season)
  // No roster count here: it would clash with the "of 29" in places (riders with power at a duration).
  const against = whole
    ? `Season-best W/kg at four durations against the team riders with power in ${c.season} (the tooltip says how many at each duration).`
    : `Best W/kg at four durations in ${label}, against the team riders with power in that period (the tooltip says how many at each duration).`
  const missing = durationsWithoutPlaces(c)
  const note = missing.length ? ` No places at ${missing.join(', ')}: fewer than five team riders have power there in ${label}.` : ''
  return `${against} Further out is better: the edge is the team's best, the centre its lowest. A rider with no place at a duration is also drawn at the centre: the table shows which. The dashed line is the team median, the shaded ring its middle half.${note}`
}

/** How to read the places, for the season ("season best") or a window ("best in March 2023"). */
function powerFootnote(c: Compare): string {
  const label = periodLabel(c.period.start, c.period.end)
  const second = label === String(c.season) ? 'second-best season best' : `second best in ${label}`
  return `Small numbers next to W/kg in the table are places on the team: #2, for example, is the ${second} among the team riders with power at that duration. #1 is the best; riders with the same W/kg share a place. Places need at least five riders with power at that duration. W/kg uses the TrainingPeaks weigh-in nearest the ride (within 60 days), else the latest one in the 180 days before the ride, else the ProCyclingStats profile weight.`
}

/** Season, Month or Dates, with the month or the two days for the chosen mode. */
function PeriodPicker({ season, value, onChange }: { season: number; value: Window; onChange: (w: Window) => void }) {
  const whole = seasonWindow(season)
  function pickMode(mode: PeriodMode) {
    if (mode === 'season') onChange(whole)
    // A month starts from the window's first month; dates start from the current window.
    else if (mode === 'month') onChange(monthWindow(season, monthOf(value)))
    else onChange({ mode: 'dates', from: value.from, to: value.to })
  }
  return (
    <>
      <SegmentedControl label="Period" options={PERIOD_MODES} value={value.mode} onChange={pickMode} />
      {value.mode === 'month' && (
        <Select
          // The "Month" segment beside it is the visible label; the name says which season.
          label={`Month in ${season}`}
          hideLabel
          options={MONTHS}
          value={String(monthOf(value))}
          onChange={(m) => onChange(monthWindow(season, Number(m)))}
        />
      )}
      {value.mode === 'dates' && (
        <>
          <DateField
            label="From"
            value={value.from}
            min={whole.from}
            max={whole.to}
            // A start after the end moves the end with it, so the window is never backwards.
            onChange={(from) => onChange({ mode: 'dates', from, to: from > value.to ? from : value.to })}
          />
          <DateField
            label="To"
            value={value.to}
            min={whole.from}
            max={whole.to}
            onChange={(to) => onChange({ mode: 'dates', from: to < value.from ? to : value.from, to })}
          />
        </>
      )}
    </>
  )
}

/** Riders side by side in one season, or a month or chosen days of it: power placed on the team, and every other number. */
export function ComparePage() {
  const [params, setParams] = useSearchParams()
  const tokens = useChartTokens()
  const seasons = useApi('seasons', (signal) => getSeasons(signal), (l) => l.length === 0)
  const requested = Number(params.get('season'))
  const season = seasons.data?.find((s) => s.season === requested) ?? seasons.data?.[0]
  const roster = useApi(season ? `riders:${season.season}` : null, (signal) => getRiders(season!.season, signal))
  const riders = useMemo(
    () => (roster.data?.riders ?? []).filter((r) => r.rides > 0).sort((a, b) => a.name.localeCompare(b.name)),
    [roster.data],
  )
  const onRoster = useMemo(() => new Set(riders.map((r) => r.id)), [riders])
  const selected = parseRiderIds(params.get('riders')).filter((id) => !roster.data || onRoster.has(id))
  const span = season ? readWindow(params, season.season) : null
  const asked = span ? apiWindow(span) : null
  const key =
    season && selected.length ? `compare:${season.season}:${selected.join(',')}:${asked ? `${asked.from}..${asked.to}` : 'season'}` : null
  const compare = useApi(key, (signal) => getCompare(season!.season, selected, asked, signal))
  const c = compare.data
  const option = useMemo(() => (c ? radarOption(c, tokens) : null), [c, tokens])

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }
  const toggle = (id: number) =>
    update({ riders: (selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]).join(',') })

  if (seasons.status !== 'ready' || !season) {
    return (
      <DataState status={seasons.status === 'ready' ? 'empty' : seasons.status} height={320} errorText={seasons.error} onRetry={seasons.retry}>
        {null}
      </DataState>
    )
  }

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <Select
          label="Season"
          options={seasons.data!.map((s) => ({ value: String(s.season), label: String(s.season) }))}
          value={String(season.season)}
          // A new season has a new roster: the riders and the window start again.
          onChange={(v) => update({ season: v, riders: null, ...windowParams(seasonWindow(Number(v))) })}
        />
        <PeriodPicker season={season.season} value={span!} onChange={(w) => update(windowParams(w))} />
        {selected.length > 0 && (
          <button type="button" className={styles.clear} onClick={() => update({ riders: null })}>
            Clear riders
          </button>
        )}
      </div>

      <Panel
        title="Riders"
        description={`Pick up to ${MAX_RIDERS} riders with rides in ${season.season}. Each keeps one colour on this page.`}
      >
        {roster.status === 'loading' ? (
          <Skeleton height={96} label="Loading riders" />
        ) : (
          <Picker riders={riders} selected={selected} onToggle={toggle} />
        )}
      </Panel>

      {selected.length === 0 ? (
        <EmptyState title="Pick riders to compare" height={240}>
          Choose two or more riders above. Their power is placed against the team riders with power in{' '}
          {periodLabel(span!.from, span!.to)}, next to their training, racing, wellness and health numbers.
        </EmptyState>
      ) : (
        <DataState status={compare.status} height={360} errorText={compare.error} onRetry={compare.retry}>
          {c && option && (
            <>
              <Panel
                title="Power against the team"
                description={powerDescription(c)}
                footnote={powerFootnote(c)}
              >
                <div className={styles.powerColumns}>
                  <Chart option={option} height={380} summary={radarSummary(c)} />
                  <PowerTable c={c} />
                </div>
              </Panel>
              <Panel
                title="Side by side"
                description={`Every other number for ${periodLabel(c.period.start, c.period.end)}, from the same data as the rider pages. Open a rider for the detail.`}
                flush
                footnote="Typical values are medians over the chosen period. Racing, questionnaire and health come from the team forms (2022–2024) and need the rider's form name matched. HRV isn't compared: riders use apps with different scales."
              >
                <SideBySide c={c} />
              </Panel>
            </>
          )}
        </DataState>
      )}
    </div>
  )
}
