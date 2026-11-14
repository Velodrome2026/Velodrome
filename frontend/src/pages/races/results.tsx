import { Link } from 'react-router'
import type { RaceResult } from '../../api'
import { Badge, type BadgeTone } from '../../components'
import styles from './Races.module.css'

const STATUS_TEXT: Record<string, string> = { DNF: 'DNF', DNS: 'DNS', OTL: 'OTL' }
const STATUS_HELP: Record<string, string> = {
  DNF: 'Did not finish',
  DNS: 'Did not start',
  OTL: 'Outside the time limit',
}

const EXPECTATION_TONE: Record<string, BadgeTone> = { Above: 'success', Met: 'neutral', Below: 'warning' }

export function Expectation({ value }: { value: RaceResult['ds_expectations'] }) {
  if (!value) return <span className={styles.dim}>–</span>
  return <Badge tone={EXPECTATION_TONE[value]}>{value}</Badge>
}

/** The day's placing, or why there is none. */
export function Placing({ r }: { r: RaceResult }) {
  if (r.rank) return <span className={r.rank <= 3 ? styles.podium : undefined}>{r.rank}</span>
  if (r.status && STATUS_TEXT[r.status])
    return (
      <abbr title={STATUS_HELP[r.status]} className={styles.status}>
        {STATUS_TEXT[r.status]}
      </abbr>
    )
  return <span className={styles.dim}>–</span>
}

export function RiderLink({ id, name }: { id: number | null; name: string }) {
  if (id === null)
    return (
      <span className={styles.unmatched} title="This name in the form isn't matched to a rider yet (rider_names.csv)">
        {name}
      </span>
    )
  return (
    <Link to={`/riders/${id}`} className={styles.link}>
      {name}
    </Link>
  )
}

export function RaceLink({ season, slug, name }: { season: number; slug: string; name: string }) {
  return (
    <Link to={`/races/${season}/${slug}`} className={styles.link}>
      {name}
    </Link>
  )
}

