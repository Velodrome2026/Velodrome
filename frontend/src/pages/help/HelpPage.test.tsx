import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { CLASSES } from '../../riders/classes'
import { METRICS } from '../../test/fakeApi'
import { openApp } from '../../test/openApp'
import { GRAPH_TYPES, metricLabel, SUMMARY_NAMES } from '../dashboard/graphs/definition'
import { PERIOD_TYPES } from '../dashboard/periodTypes'

const scrolledTo = vi.spyOn(Element.prototype, 'scrollIntoView')
beforeEach(() => scrolledTo.mockClear())

const contents = () => within(screen.getByRole('navigation', { name: 'Contents' }))
const section = (name: string) => screen.getByRole('region', { name })
const heading = (name: string) => screen.getByRole('heading', { level: 2, name })
/** The page is drawn a moment before it goes to the section of its address. */
const opensOn = (name: string) => waitFor(() => expect(heading(name)).toHaveFocus())

test('the contents list every section, and each link goes to its own', async () => {
  await openApp({ path: '/help' })
  const links = contents().getAllByRole('link')
  expect(links.map((link) => link.textContent)).toEqual(
    screen.getAllByRole('region').map((region) => within(region).getByRole('heading', { level: 2 }).textContent),
  )
  for (const link of links) {
    await userEvent.click(link)
    expect(heading(link.textContent)).toHaveFocus()
    expect(scrolledTo.mock.contexts.at(-1)).toBe(heading(link.textContent))
  }
})

test('the sections of this version are there, and none is empty', async () => {
  await openApp({ path: '/help' })
  const names = [
    'Riders', 'Views', 'Choosing dates', 'Reading charts', 'Choosing charts', 'Building graphs', 'Maps', 'Glossary',
  ]
  expect(screen.getAllByRole('region')).toEqual(names.map(section))
  // Also under the smaller headings: something other than a heading must follow each one.
  for (const title of within(screen.getByRole('main')).getAllByRole('heading')) {
    expect(title.nextElementSibling).not.toBeNull()
    expect(title.nextElementSibling).not.toBeEmptyDOMElement()
    expect(title.nextElementSibling!.tagName).not.toMatch(/^H\d$/)
  }
})

/** The code of the Dashboard and its charts, without the tests. Reading it is much faster than opening the page. */
const SCREENS = Object.values(
  import.meta.glob<string>(['../dashboard/**/*.{ts,tsx}', '../../charts/*.tsx', '!../**/*.test.*', '!../../**/*.test.*'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).join('\n')

/** The label as a whole text in the code: between quotes or tags, on a line of its own, or beside a name or number. */
function isOnScreen(label: string): boolean {
  const text = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(["'\`>]|^ *|} [·-] )${text}(["'\`<]|\\$\\{|\\r?$)`, 'm').test(SCREENS)
}

test('every label in Building graphs is on the screen', async () => {
  await openApp({ path: '/help' })
  // These come from the code or, for metrics, from the server. Time is not in the fake one.
  const named = [...GRAPH_TYPES, ...PERIOD_TYPES].map(({ label }) => label)
  const known = new Set([...named, ...Object.values(SUMMARY_NAMES), ...METRICS.map(metricLabel), 'Time [h]'])
  const labels = [...section('Building graphs').querySelectorAll('strong')].map((label) => label.textContent)
  expect(labels).toContain('Save graph')
  expect(labels.filter((label) => !known.has(label) && !isOnScreen(label))).toEqual([])
  expect(isOnScreen('Save this graph')).toBe(false)
})

test('an address with a section opens on it', async () => {
  await openApp({ path: '/help#maps' })
  await opensOn('Maps')
  expect(scrolledTo.mock.contexts.at(-1)).toBe(heading('Maps'))
})

test('the same contents link works again after scrolling away', async () => {
  await openApp({ path: '/help#maps' })
  await opensOn('Maps')
  scrolledTo.mockClear()
  await userEvent.click(contents().getByRole('link', { name: 'Maps' }))
  expect(scrolledTo).toHaveBeenCalledOnce()
  expect(heading('Maps')).toHaveFocus()
})

test('Help in the menu goes back to the top', async () => {
  await openApp({ path: '/help#maps' })
  await userEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Help' }))
  expect(scrolledTo.mock.contexts.at(-1)).toBe(screen.getByRole('heading', { level: 1, name: 'Help' }))
})

test.each(['#nothing', '#main', '#%'])('an address with %s opens the page', async (hash) => {
  await openApp({ path: `/help${hash}` })
  expect(screen.getByRole('heading', { level: 1, name: 'Help' })).toBeInTheDocument()
  expect(scrolledTo).not.toHaveBeenCalled()
})

test('the glossary explains every term and every rider class', async () => {
  await openApp({ path: '/help' })
  const glossary = within(section('Glossary'))
  const terms = glossary.getAllByRole('term').map((term) => term.textContent)
  for (const term of ['TSS', 'IF', 'NP', 'W/kg', 'Percentile']) {
    expect(terms.filter((text) => text.split(' ')[0] === term)).toHaveLength(1)
  }
  const rows = glossary.getAllByRole('row').slice(1)
  expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual(
    Object.values(CLASSES).map(({ letter, label }) => letter + label),
  )
  // The numbers themselves are checked against the server's in tests/unit/test_help_page.py.
  expect(rows.map((row) => within(row).getByRole('cell').textContent)).toEqual([
    'Best 5 s power above 1,344 W',
    'Best 5 min power above 7.34 W/kg',
    'Best 20 min power above 6.29 W/kg',
    'Best 20 min power above 425 W',
    'Above two or more of these limits',
    'Above none of these limits, or no power data',
  ])
})

test('a guest can read it, and no data is asked for', async () => {
  const api = await openApp({ path: '/help#glossary', as: 'guest' })
  await opensOn('Glossary')
  expect(api.requests().map((request) => request.path)).toEqual(['/api/auth/me'])
})
