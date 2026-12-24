/** Starts a request and returns the function that cancels it. A cancelled request reports nothing. */
export function load<T>(
  request: (signal: AbortSignal) => Promise<T>,
  onLoaded: (data: T) => void,
  onFailed: (message: string) => void,
): () => void {
  const controller = new AbortController()
  request(controller.signal).then(
    (data) => {
      if (!controller.signal.aborted) onLoaded(data)
    },
    (error: Error) => {
      if (!controller.signal.aborted) onFailed(error.message)
    },
  )
  return () => controller.abort()
}
