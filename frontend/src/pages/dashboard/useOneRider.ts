import { useState } from 'react'
import type { ChartSetting } from '../../charts/ChartCard'
import type { ChartRider } from '../../riders/riders'

/**
 * For a chart about one of the selected riders: which one, and the setting that changes it. `riderId` stays while the
 * roster loads, when there is no `rider`.
 */
export function useOneRider(riders: ChartRider[]) {
  const [riderId, setRiderId] = useState<number | null>(null)
  // The rider stays until they leave the selection, then the first one who is still selected follows.
  if (riders.length > 0 && !riders.some((r) => r.riderId === riderId)) setRiderId(riders[0].riderId)
  const setting: ChartSetting = {
    label: 'Select Cyclist',
    value: String(riderId ?? ''),
    choices: riders.map((r) => ({ value: String(r.riderId), label: r.name })),
    onChange: (value) => setRiderId(Number(value)),
  }
  return { riderId, rider: riders.find((r) => r.riderId === riderId), setting }
}
