import { createGraph, getGraphs, type Graph, type GraphInput } from '../api'
import type { SavedList } from './savedItems'
import { useSavedList } from './useSavedList'

/** Oldest first. */
export type Graphs = SavedList<Graph> & {
  /** Adds the graph to the list once the server has saved it. When it doesn't, this throws an error that can be shown. */
  create: (graph: GraphInput) => Promise<Graph>
  retryLoad: () => void
}

/** The signed-in user's own graphs. */
export function useGraphs(): Graphs {
  const { list, retryLoad, change, saving } = useSavedList(getGraphs)

  async function create(graph: GraphInput) {
    const created = await saving(createGraph(graph))
    change((graphs) => [...graphs, created])
    return created
  }

  return { ...list, create, retryLoad }
}
