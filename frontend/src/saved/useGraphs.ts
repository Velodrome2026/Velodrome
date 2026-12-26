import { ApiError, createGraph, deleteGraph, getGraphs, updateGraph, type Graph, type GraphInput } from '../api'
import type { SavedList } from './savedItems'
import { useSavedList } from './useSavedList'

/** Oldest first. */
export type Graphs = SavedList<Graph> & {
  /** These three change the list once the server has saved. When it doesn't, they throw an error that can be shown. */
  create: (graph: GraphInput) => Promise<Graph>
  update: (graphId: number, graph: GraphInput) => Promise<Graph>
  /** One that is already gone counts as deleted. */
  remove: (graphId: number) => Promise<void>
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

  async function update(graphId: number, graph: GraphInput) {
    const updated = await saving(updateGraph(graphId, graph))
    change((graphs) => graphs.map((other) => (other.graph_id === graphId ? updated : other)))
    return updated
  }

  async function remove(graphId: number) {
    const deleted = deleteGraph(graphId).catch((error) => {
      if (!(error instanceof ApiError && error.status === 404)) throw error
    })
    await saving(deleted)
    change((graphs) => graphs.filter((graph) => graph.graph_id !== graphId))
  }

  return { ...list, create, update, remove, retryLoad }
}
