/**
 * The Velodrome mark: a track seen from above, with its measurement line (ink),
 * stayers' line (blue) and sprinters' line (red).
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 20) / 28} viewBox="0 0 28 20" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="26" height="18" rx="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="4.5" y="4.5" width="19" height="11" rx="5.5" fill="none" stroke="var(--metric-fitness)" strokeWidth="1.5" />
      <rect x="7.5" y="7.25" width="13" height="5.5" rx="2.75" fill="none" stroke="var(--metric-fatigue)" strokeWidth="1.5" />
    </svg>
  )
}
