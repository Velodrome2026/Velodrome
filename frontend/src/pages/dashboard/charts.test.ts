import { expect, test } from 'vitest'
import type { Graph, View } from '../../api'
import { CHARTS, isViewChanged, untickedByView, viewCharts, type ShownId } from './charts'

const graph = (graph_id: number): Graph => ({
  graph_id, name: `Graph ${graph_id}`, definition: { type: 'bar_total', series: [{ metric: 'tss', summary: 'sum' }] },
})
const GRAPHS = [graph(1), graph(2)]
const BASIC = CHARTS.map(({ id }) => id)
const view = (shown: ShownId[], unticked: ShownId[], graphs = GRAPHS): View => ({
  view_id: 1, name: 'Mine', ...viewCharts(shown, unticked, graphs),
})
const basicRefs = BASIC.map((basic) => ({ basic }))

test('a view stores the ticked graphs in the usual order, and always what is on the page', () => {
  const { shown, available } = viewCharts(['graph-2', 'climb-trend'], ['graph-1', 'graph-2', 'power-5s'], GRAPHS)
  expect(shown).toEqual([{ graph_id: 2 }, { basic: 'climb-trend' }])
  expect(available).toEqual([...basicRefs.filter(({ basic }) => basic !== 'power-5s'), { graph_id: 2 }])
})

test('opening a view unticks what is not in its menu, and ticks the rest', () => {
  const mine = view(['climb-trend'], ['graph-1', 'sleep-hours'])
  expect(untickedByView(mine, ['graph-2', 'power-5s'], GRAPHS)).toEqual(['sleep-hours', 'graph-1'])
  // From before there was a choice: everything of that time.
  expect(untickedByView(view([], []), ['power-5s', 'graph-1'], GRAPHS)).toEqual([])
  // What it shows is ticked, also when its two lists disagree.
  expect(untickedByView({ ...mine, shown: [{ graph_id: 2 }], available: basicRefs }, [], GRAPHS)).toEqual(['graph-1'])
})

test('a view is changed when only the menu differs, whatever the order of ticking', () => {
  const mine = view(['climb-trend'], ['graph-1', 'power-5s'])
  expect(isViewChanged(mine, ['climb-trend'], ['graph-1', 'power-5s'], GRAPHS)).toBe(false)
  expect(isViewChanged(mine, ['climb-trend'], ['power-5s', 'graph-1'], GRAPHS)).toBe(false)
  expect(isViewChanged(mine, ['climb-trend'], ['power-5s'], GRAPHS)).toBe(true)
  expect(isViewChanged(mine, [], ['graph-1', 'power-5s'], GRAPHS)).toBe(true)
})

test('a graph made after the view was saved keeps its tick, and does not mark the view as changed', () => {
  const later = [...GRAPHS, graph(3)]
  const mine = view([], ['graph-1'])
  for (const unticked of [['graph-1'], ['graph-1', 'graph-3']] as ShownId[][]) {
    expect(untickedByView(mine, unticked, later)).toEqual(unticked) // 3 as the user left it, 1 as in the view
    expect(isViewChanged(mine, [], unticked, later)).toBe(false)
  }
  expect(untickedByView(mine, [], later)).toEqual(['graph-1'])
  expect(isViewChanged(mine, ['graph-3'], ['graph-1'], later)).toBe(true) // on the page it counts
})

test('to a view without own graphs all are newer, and one that was deleted still tells the time', () => {
  expect(untickedByView(view([], [], []), ['graph-2'], GRAPHS)).toEqual(['graph-2'])
  const withThree = view([], ['graph-2'], [...GRAPHS, graph(3)])
  expect(untickedByView(withThree, [], GRAPHS)).toEqual(['graph-2'])
})

test('updating a view makes a newer graph known to it', () => {
  const later = [...GRAPHS, graph(3)]
  const updated: View = { ...view([], []), ...viewCharts([], ['graph-2'], later) }
  expect(untickedByView(updated, ['graph-3'], later)).toEqual(['graph-2'])
  expect(isViewChanged(updated, [], ['graph-2', 'graph-3'], later)).toBe(true)
})

test('a deleted graph never marks a view as changed', () => {
  expect(isViewChanged(view(['graph-1'], []), [], [], [graph(2)])).toBe(false)
  expect(isViewChanged(view([], ['graph-1']), [], [], [graph(2)])).toBe(false)
})

test('without the list of graphs no graph is unticked, marks a view as changed, or is lost when it is updated', () => {
  const mine = view(['graph-1'], ['graph-2', 'power-5s'])
  expect(untickedByView(mine, [], null)).toEqual(['power-5s'])
  expect(untickedByView(mine, ['graph-1', 'graph-2'], null)).toEqual(['power-5s', 'graph-2'])
  expect(isViewChanged(mine, ['graph-1'], ['power-5s'], null)).toBe(false)
  expect(isViewChanged(mine, ['graph-1'], [], null)).toBe(true)
  expect(viewCharts([], [], null, mine).available).toEqual([...basicRefs, { graph_id: 1 }])
})
