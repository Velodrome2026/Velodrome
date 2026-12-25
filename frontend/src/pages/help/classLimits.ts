import type { Benchmark, RiderClassKey } from '../../api'

type Limit = { duration: Benchmark['duration']; limit: number; unit: Benchmark['unit'] }

/**
 * A copy of the server's limits (src/velodrome/data/rider_class.py), because the Help page asks for no data.
 * tests/unit/test_help_page.py reads these lines and fails when they differ from the server's.
 */
export const CLASS_LIMITS: Partial<Record<RiderClassKey, Limit>> = {
  sprinter: { duration: '5s', limit: 1344, unit: 'W' },
  puncher: { duration: '5min', limit: 7.34, unit: 'W/kg' },
  climber: { duration: '20min', limit: 6.29, unit: 'W/kg' },
  time_trialist: { duration: '20min', limit: 425, unit: 'W' },
}
