import type { RiderLocation, Route } from '../api'

const at = (latitude: number, longitude: number) => ({ latitude, longitude })

/** Riders 1 and 3 have a location. The others have none. */
const LOCATIONS: Record<number, Omit<RiderLocation, 'rider_id'>> = {
  1: { position: at(31.25, 34.75), recorded_at: '2026-12-09T08:51:30' },
  3: { position: at(41.5, 2.25), recorded_at: '2026-12-08T17:05:00' },
}

/** On 9 December rider 1 rode twice, and rider 2 without GPS. On 10 December rider 3 rode. */
const ROUTES: Record<string, Route[]> = {
  '2026-12-09': [
    { ride_id: 11, rider_id: 1, started_at: '2026-12-09T08:51:00', points: [at(31, 34), at(31.1, 34.1), at(31, 34)] },
    { ride_id: 12, rider_id: 1, started_at: '2026-12-09T15:30:00', points: [at(32, 35)] },
    { ride_id: 21, rider_id: 2, started_at: '2026-12-09T09:00:00', points: [] },
  ],
  '2026-12-10': [{ ride_id: 31, rider_id: 3, started_at: '2026-12-10T10:00:00', points: [at(41, 2), at(41.1, 2.1)] }],
}

/** What /api/maps/locations and /api/maps/routes answer. */
export function fakeMaps({ pathname, searchParams }: URL): RiderLocation[] | Route[] {
  const riderIds = searchParams.getAll('rider_ids').map(Number)
  if (pathname === '/api/maps/locations') {
    return riderIds.map((id) => ({ rider_id: id, ...(LOCATIONS[id] ?? { position: null, recorded_at: null }) }))
  }
  return (ROUTES[searchParams.get('day')!] ?? []).filter((route) => riderIds.includes(route.rider_id))
}
