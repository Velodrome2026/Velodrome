import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { getCompare, getRiders, getSeasons, type Compare, type Rider } from '../../api'
import { Chart } from '../../charts/Chart'
import { useChartTokens } from '../../charts/theme'
import { DataState, EmptyState, Panel, Select, Skeleton } from '../../components'
import { formatNumber } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { DURATION_LABELS, GROUPS, MAX_RIDERS, parseRiderIds, placeShort, placeText, radarOption, radarSummary } from './compare'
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
        <caption className="visually-hidden">Season-best power in W/kg and place on the team</caption>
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
        <caption className="visually-hidden">{`Riders side by side in ${c.season}`}</caption>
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

/** Riders side by side in one season: power ranked against the team, and every other number. */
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
  const key = season && selected.length ? `compare:${season.season}:${selected.join(',')}` : null
  const compare = useApi(key, (signal) => getCompare(season!.season, selected, signal))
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
          onChange={(v) => update({ season: v, riders: null })}
        />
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
          Choose two or more riders above. Their power is ranked against the whole team in {season.season}, next to their
          training, racing, wellness and health numbers.
        </EmptyState>
      ) : (
        <DataState status={compare.status} height={360} errorText={compare.error} onRetry={compare.retry}>
          {c && option && (
            <>
              <Panel
                title="Power against the team"
                description={`Season-best W/kg at four durations against the team riders with power in ${c.season} (the tooltip says how many at each duration). Further out is better: the edge is the team's best, the centre its lowest. A rider with no place at a duration is also drawn at the centre: the table shows which. The dashed line is the team median, the shaded ring its middle half.`}
                footnote="Small numbers next to W/kg in the table are places on the team: #2, for example, is the second-best season best among the team riders with power at that duration. #1 is the best; riders with the same W/kg share a place. Places need at least five riders with power at that duration. W/kg uses the TrainingPeaks weigh-in nearest the ride (within 60 days), else the latest one in the 180 days before the ride, else the ProCyclingStats profile weight."
              >
                <div className={styles.powerColumns}>
                  <Chart option={option} height={380} summary={radarSummary(c)} />
                  <PowerTable c={c} />
                </div>
              </Panel>
              <Panel
                title="Side by side"
                description={`Every other number for ${c.season}, from the same data as the rider pages. Open a rider for the detail.`}
                flush
                footnote="Typical values are season medians. Racing, questionnaire and health come from the team forms (2022–2024) and need the rider's form name matched. HRV isn't compared: riders use apps with different scales."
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
