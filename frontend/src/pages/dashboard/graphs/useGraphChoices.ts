import { useMemo, useState } from 'react'
import type { ChartSetting } from '../../../charts/ChartCard'
import type { ChartRider } from '../../../riders/riders'
import { PERIOD_TYPES, type PeriodType } from '../periodTypes'
import { useOneRider } from '../useOneRider'
import type { GraphDefinition } from './definition'
import { isAboutOneRider, type GraphView } from './graphData'

export const THRESHOLD_HINT = "0% keeps only each rider's highest value, 100% keeps all values"

/** What the user can change in a graph's settings. Nothing of it is saved: the graph starts as it was made. */
export function useGraphChoices(definition: GraphDefinition, riders: ChartRider[]) {
  // The choices are about this definition only: the preview's changes all the time.
  const key = JSON.stringify(definition)
  const [changed, setChanged] = useState<{ key: string; view: Partial<GraphView> }>({ key, view: {} })
  const view = changed.key === key ? changed.view : {}
  const change = (next: Partial<GraphView>) => setChanged({ key, view: { ...view, ...next } })
  const { rider, setting: riderSetting } = useOneRider(riders)

  const isOne = isAboutOneRider(definition)
  const granularity = view.granularity ?? (definition.type === 'bar_total' ? 'day' : definition.granularity)
  const threshold = view.threshold ?? (definition.type === 'scatter' ? definition.threshold_pct : 100)

  const settings: ChartSetting[] = []
  if (isOne) settings.push(riderSetting)
  if (definition.type !== 'bar_total' && definition.granularity_configurable) {
    settings.push({
      label: 'Granularity',
      value: granularity,
      choices: PERIOD_TYPES,
      onChange: (value) => change({ granularity: value as PeriodType }),
    })
  }
  if (definition.type === 'scatter' && definition.threshold_configurable) {
    settings.push({
      label: 'Keep highest results',
      percent: threshold,
      hint: THRESHOLD_HINT,
      onChange: (percent) => change({ threshold: percent }),
    })
  }

  return {
    view: useMemo(() => ({ granularity, threshold }), [granularity, threshold]),
    /** The riders to ask for: the selected ones, or the one that the chart is about. */
    riders: useMemo(() => (isOne ? (rider ? [rider] : []) : riders), [isOne, rider, riders]),
    settings,
  }
}
