import { useMemo, useState, type ReactNode } from 'react'
import { getLocations, getRoutes } from '../../api'
import { DateField } from '../../components/DateField'
import { RidersIcon } from '../../components/icons'
import { SegmentedControl } from '../../components/SegmentedControl'
import { EmptyState, ErrorState, LoadingState } from '../../components/States'
import { FIRST_DAY, formatDay, formatDayTime, formatTime, isoDay, tomorrow } from '../../lib/dates'
import { RiderMark } from '../../riders/RiderMark'
import { useChartRiders, useRiders, type ChartRider } from '../../riders/riders'
import styles from './MapsPage.module.css'
import { MapView, type MapItem } from './MapView'
import { useMapData } from './useMapData'

type Tab = 'locations' | 'routes'

/** Where the selected riders are, and what they rode on one day. */
export function MapsPage() {
  const [tab, setTab] = useState<Tab>('locations')
  const [day, setDay] = useState(() => isoDay())
  return (
    <div className={styles.page}>
      <title>Maps - Velodrome</title>
      <h1 className="visually-hidden">Maps</h1>
      <div className={styles.bar}>
        <SegmentedControl
          label="What the map shows"
          options={[
            { value: 'locations', label: 'Locations' },
            { value: 'routes', label: 'Workout Routes' },
          ]}
          value={tab}
          onChange={setTab}
        />
        {/* Until tomorrow: ride times are local to the rider, who can be ahead of us. */}
        {tab === 'routes' && <DateField label="Day" value={day} min={FIRST_DAY} max={tomorrow()} onChange={setDay} />}
      </div>
      <Riders>
        {(riders) => (tab === 'locations' ? <Locations riders={riders} /> : <Routes riders={riders} day={day} />)}
      </Riders>
    </div>
  )
}

/** The selected riders, or why there are none yet. */
function Riders({ children }: { children: (riders: ChartRider[]) => ReactNode }) {
  const { riders: roster, error } = useRiders()
  const riders = useChartRiders()
  if (riders.length > 0) return children(riders)
  return (
    <div className={styles.empty}>
      {roster || error ? (
        <EmptyState title="Select a cyclist" icon={<RidersIcon />}>
          Choose riders in the Cyclists panel to see them on the map
        </EmptyState>
      ) : (
        <LoadingState />
      )}
    </div>
  )
}

const idsOf = (riders: ChartRider[]) => riders.map((r) => r.riderId)

// --- The two tabs

const requestLocations = (ids: number[], _: string, signal: AbortSignal) => getLocations(ids, signal)

function Locations({ riders }: { riders: ChartRider[] }) {
  const { data, ...status } = useMapData(idsOf(riders), '', requestLocations)
  const items = useMemo(
    () =>
      riders.flatMap((rider): MapItem[] => {
        const found = data?.find((l) => l.rider_id === rider.riderId)
        if (!found?.position || !found.recorded_at) return []
        const detail = formatDayTime(found.recorded_at)
        return [{ kind: 'place', id: rider.riderId, rider, detail, points: [found.position] }]
      }),
    [riders, data],
  )
  return (
    <MapWithList
      label="Last known locations"
      riders={riders}
      items={items}
      status={status}
      hint="The last position recorded in the past 7 days."
      without={(rider) => (data?.some((l) => l.rider_id === rider.riderId && !l.position) ? ['No location'] : [])}
    />
  )
}

function Routes({ riders, day }: { riders: ChartRider[]; day: string }) {
  const { data, ...status } = useMapData(idsOf(riders), day, getRoutes)
  const items = useMemo(
    () =>
      riders.flatMap((rider) =>
        (data ?? [])
          .filter((route) => route.rider_id === rider.riderId && route.points.length > 0)
          .map((route): MapItem => {
            const detail = `Start ${formatTime(route.started_at)}`
            return { kind: 'track', id: route.ride_id, rider, detail, points: route.points }
          }),
      ),
    [riders, data],
  )
  return (
    <MapWithList
      label={`Workout routes of ${formatDay(day)}`}
      riders={riders}
      items={items}
      status={status}
      hint={`Rides of ${formatDay(day)}.`}
      without={(rider) => {
        if (!data || status.isLoading) return []
        const rides = data.filter((route) => route.rider_id === rider.riderId)
        if (rides.length === 0) return ['No ride']
        return rides.filter((r) => r.points.length === 0).map((r) => `Start ${formatTime(r.started_at)}, no GPS`)
      }}
    />
  )
}

// --- The map and its list

type MapWithListProps = {
  label: string
  riders: ChartRider[]
  items: MapItem[]
  status: { error: string | null; isLoading: boolean; retry: () => void }
  hint: string
  /** What to say about a rider besides the rider's items on the map. */
  without: (rider: ChartRider) => string[]
}

function MapWithList({ label, riders, items, status, hint, without }: MapWithListProps) {
  const [target, setTarget] = useState<{ item: MapItem } | null>(null)
  return (
    <div className={styles.content}>
      <MapView label={label} items={items} target={target} />
      <section className={styles.list} aria-labelledby="quick-travel" aria-busy={status.isLoading}>
        <h2 id="quick-travel" className={styles.title}>
          Quick Travel
        </h2>
        <p className={styles.hint}>{hint}</p>
        {status.error ? (
          <ErrorState onRetry={status.retry}>{status.error}</ErrorState>
        ) : (
          <>
            <ul className={styles.riders}>
              {riders.map((rider) => (
                <RiderRow
                  key={rider.riderId}
                  rider={rider}
                  items={items.filter((item) => item.rider.riderId === rider.riderId)}
                  without={without(rider)}
                  onTravel={(item) => setTarget({ item })}
                />
              ))}
            </ul>
            {status.isLoading && <LoadingState />}
          </>
        )}
      </section>
    </div>
  )
}

type RiderRowProps = { rider: ChartRider; items: MapItem[]; without: string[]; onTravel: (item: MapItem) => void }

function RiderRow({ rider, items, without, onTravel }: RiderRowProps) {
  return (
    <li className={styles.rider}>
      <span className={styles.name}>
        <RiderMark color={rider.color} shape={rider.shape} />
        {rider.name}
      </span>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={styles.travel}
          aria-label={`Go to ${rider.name}, ${item.detail}`}
          onClick={() => onTravel(item)}
        >
          {item.detail}
        </button>
      ))}
      {without.map((text, i) => (
        <span key={i} className={styles.without}>
          {text}
        </span>
      ))}
    </li>
  )
}
