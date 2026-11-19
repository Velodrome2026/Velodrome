import type { ReactNode } from 'react'

export type NavItem = {
  to: string
  label: string
  /** One line shown under the page title. */
  description: string
  icon: ReactNode
}

// Simple 20px line icons, drawn with currentColor so they follow the text colour.
const icon = (paths: ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
)

/** Pages that exist but are not in the menu. */
export const OTHER_PAGES: Pick<NavItem, 'to' | 'label'>[] = [{ to: '/design', label: 'Design system' }]

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/',
    label: 'Analytics',
    description: 'The season at a glance: team training, rider volume, race results and DS verdicts.',
    icon: icon(<><path d="M3 17h14" /><path d="M5.5 14V9.5M10 14V4M14.5 14V7.5" /></>),
  },
  {
    to: '/riders',
    label: 'Riders',
    description: 'Team riders by season: rides, power, training load, races, wellness, questionnaire and health.',
    icon: icon(<><circle cx="7.5" cy="7" r="3" /><path d="M2 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5" /><path d="M13 4.2a3 3 0 0 1 0 5.6M15 12.3c1.8.6 3 2.3 3 4.7" /></>),
  },
  {
    to: '/compare',
    label: 'Compare',
    description: 'Riders side by side, against percentiles from the team data.',
    icon: icon(<><path d="M10 2.5 17 7.5l-2.7 8h-8.6L3 7.5z" /><path d="M10 6.5l3.2 2.3-1.2 3.7H8l-1.2-3.7z" /></>),
  },
  {
    to: '/races',
    label: 'Races',
    description: 'Race results, race power and DS ratings from the team forms.',
    icon: icon(<><path d="M4 17.5V3" /><path d="M4 3.5h11l-2.5 3.5L15 10.5H4" /></>),
  },
  {
    to: '/data-quality',
    label: 'Data quality',
    description: 'What data exists, gaps, duplicates and unmatched names.',
    icon: icon(<><path d="M10 2.5 16.5 5v4.5c0 4-2.8 6.6-6.5 8-3.7-1.4-6.5-4-6.5-8V5z" /><path d="m7.2 10 2 2 3.8-4" /></>),
  },
]
