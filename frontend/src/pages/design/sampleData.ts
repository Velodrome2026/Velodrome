// Made-up numbers for the design reference page. Not rider data: generated from a fixed seed so
// the page looks the same every time.

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type LoadDay = { date: string; tss: number; fitness: number; fatigue: number; form: number }

/**
 * Daily training load for a made-up season: a weekly pattern, build blocks with an easier week
 * after every three, then a taper before a race. Fitness and fatigue are exponentially weighted averages of
 * daily TSS over 42 and 7 days; form is yesterday's fitness minus yesterday's fatigue.
 */
export function sampleTrainingLoad(days = 140, end = new Date('2024-06-30')): LoadDay[] {
  const random = seeded(7)
  const weekly = [0, 95, 70, 125, 65, 210, 150] // Mon..Sun
  const out: LoadDay[] = []
  let fitness = 62
  let fatigue = 58
  const warmup = 60
  for (let i = -warmup; i < days; i++) {
    const date = new Date(end)
    date.setDate(end.getDate() - (days - 1 - i))
    const week = Math.floor((i + warmup) / 7)
    const recoveryWeek = week % 4 === 3
    const taper = i >= days - 7
    const base = weekly[(date.getDay() + 6) % 7]
    let tss = base * (recoveryWeek ? 0.55 : 1 + week * 0.006) * (0.85 + random() * 0.3)
    if (taper) tss = [135, 90, 140, 0, 110, 70, 85][i - (days - 7)]
    const form = fitness - fatigue
    fitness += (tss - fitness) / 42
    fatigue += (tss - fatigue) / 7
    if (i >= 0) {
      out.push({ date: date.toISOString().slice(0, 10), tss: Math.round(tss), fitness, fatigue, form })
    }
  }
  return out
}

export type WeeklyLoad = { week: string; tss: number; hours: number }

export function weeklyTotals(days: LoadDay[]): WeeklyLoad[] {
  const weeks = new Map<string, WeeklyLoad>()
  for (const d of days) {
    const date = new Date(d.date)
    const monday = new Date(date)
    monday.setDate(date.getDate() - ((date.getDay() + 6) % 7))
    const key = monday.toISOString().slice(0, 10)
    const w = weeks.get(key) ?? { week: key, tss: 0, hours: 0 }
    w.tss += d.tss
    w.hours += d.tss / 62 // roughly 62 TSS per hour of endurance riding
    weeks.set(key, w)
  }
  return [...weeks.values()]
}

/** Durations of the power curve, in seconds (the same ones TrainingPeaks stores). */
export const DURATIONS = [5, 10, 30, 60, 120, 300, 600, 1200, 1800, 3600, 5400, 10800]

export const SAMPLE_RIDERS = [
  // A climber: strong for 5 to 60 minutes.
  { name: 'Rider A', weightKg: 62, wkg: [17.6, 16.4, 11.8, 8.9, 7.5, 6.5, 6.0, 5.6, 5.3, 4.9, 4.6, 4.1] },
  // A sprinter: highest at 5 to 30 seconds.
  { name: 'Rider B', weightKg: 75, wkg: [22.4, 20.6, 13.9, 9.5, 7.1, 5.8, 5.3, 4.9, 4.6, 4.2, 3.9, 3.5] },
]

/** Middle half of the (made-up) team: p25 and p75 W/kg at each duration. */
export const TEAM_BAND = {
  p25: [17.0, 15.6, 11.2, 8.4, 6.8, 5.7, 5.2, 4.8, 4.5, 4.1, 3.8, 3.4],
  p75: [20.6, 19.0, 13.2, 9.4, 7.5, 6.3, 5.8, 5.4, 5.1, 4.7, 4.4, 3.9],
}

export type SampleRide = {
  id: number
  date: string
  title: string
  kind: 'Training' | 'Race'
  hours: number
  distanceKm: number
  elevationM: number | null
  tss: number | null
  avgPower: number | null
  normalizedPower: number | null
  avgHr: number | null
}

export const SAMPLE_RIDES: SampleRide[] = [
  { id: 1, date: '2024-06-30', title: 'Stage 3, hilly', kind: 'Race', hours: 4.42, distanceKm: 176.4, elevationM: 3120, tss: 268, avgPower: 252, normalizedPower: 301, avgHr: null },
  { id: 2, date: '2024-06-29', title: 'Stage 2, flat', kind: 'Race', hours: 4.05, distanceKm: 182.9, elevationM: 1240, tss: 214, avgPower: 228, normalizedPower: 281, avgHr: null },
  { id: 3, date: '2024-06-28', title: 'Stage 1, time trial', kind: 'Race', hours: 0.41, distanceKm: 18.2, elevationM: 160, tss: 52, avgPower: 368, normalizedPower: 372, avgHr: null },
  { id: 4, date: '2024-06-26', title: 'Openers, 3 × 1 min', kind: 'Training', hours: 1.25, distanceKm: 38.6, elevationM: 320, tss: 61, avgPower: 198, normalizedPower: 236, avgHr: 128 },
  { id: 5, date: '2024-06-25', title: 'Recovery spin', kind: 'Training', hours: 1.02, distanceKm: 29.8, elevationM: null, tss: null, avgPower: null, normalizedPower: null, avgHr: 112 },
  { id: 6, date: '2024-06-23', title: 'Long ride with climbs', kind: 'Training', hours: 5.61, distanceKm: 162.0, elevationM: 3890, tss: 284, avgPower: 236, normalizedPower: 268, avgHr: 139 },
  { id: 7, date: '2024-06-22', title: 'Threshold, 3 × 15 min', kind: 'Training', hours: 2.85, distanceKm: 89.3, elevationM: 1460, tss: 176, avgPower: 241, normalizedPower: 279, avgHr: 146 },
  { id: 8, date: '2024-06-20', title: 'Endurance, zone 2', kind: 'Training', hours: 3.9, distanceKm: 121.7, elevationM: 1720, tss: 168, avgPower: 214, normalizedPower: 229, avgHr: 131 },
]
