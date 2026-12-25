/** The durations of the benchmark table, for the team radar and the power filter. */
export const POWER_DURATIONS = [
  ['5s', '5 s'],
  ['10s', '10 s'],
  ['30s', '30 s'],
  ['1min', '1 min'],
  ['5min', '5 min'],
  ['10min', '10 min'],
  ['20min', '20 min'],
  ['30min', '30 min'],
  ['60min', '1 h'],
  ['180min', '3 h'],
] as const

/** The benchmark levels, lowest first. */
export const PERCENTILES = ['10', '25', '50', '75', '90'] as const
