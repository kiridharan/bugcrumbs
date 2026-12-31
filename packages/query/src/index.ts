import { getBugcrumbs, isCapturing, redact, safely, toSerializable, truncate, type BugcrumbsInstance } from '@bugcrumbs/core'
import type { QueryClient, QueryKey, QueryState } from '@tanstack/query-core'

export interface TrackQueryClientOptions {
  instance?: BugcrumbsInstance
  /** Opt in to cache transitions. Optionally sample up to five exact query keys at mutation boundaries. */
  history?: boolean | { watch: readonly QueryKey[] }
}

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Bounded, redacted copy of a key or variables; keys can hold tokens and big filter objects. */
function snapshot(instance: BugcrumbsInstance, value: unknown): unknown {
  return redact(toSerializable(value, { maxString: 500, maxNodes: 200, maxChars: 4096 }), instance.redactOptions)
}

/** Short label from the already-redacted key, e.g. `query ["todos",{"page":2}]`. */
function label(kind: 'query' | 'mutation', key: unknown): string {
  return `${kind} ${truncate(JSON.stringify(key ?? '(no key)'), 120)}`
}

/** Metadata only. Never retain a Query, its result or a reference to a mutable cache object. */
function cacheInfo(state: QueryState) {
  return {
    status: state.status,
    fetchStatus: state.fetchStatus,
    hasData: state.data !== undefined,
    dataUpdatedAt: state.dataUpdatedAt || undefined,
    dataUpdateCount: state.dataUpdateCount,
    isInvalidated: state.isInvalidated,
  }
}

function describeCache(info: ReturnType<typeof cacheInfo>): string {
  return `writes ${info.dataUpdateCount} · ${info.fetchStatus}${info.isInvalidated ? ' · invalidated' : ''}`
}

/**
 * Records query and mutation failures, plus optional state history (FR-07).
 * Nothing is recorded outside active capture. Call the returned function to unsubscribe.
 */
export function trackQueryClient(queryClient: QueryClient, options: TrackQueryClientOptions = {}): () => void {
  const instance = options.instance ?? getBugcrumbs()
  const history = options.history
  const watch = typeof history === 'object' ? history.watch.slice(0, 5) : []

  function sampleWatchedQueries() {
    return watch.map((queryKey) => {
      const state = safely(() => queryClient.getQueryState(queryKey))
      return {
        label: label('query', snapshot(instance, queryKey)),
        cache: state ? cacheInfo(state) : undefined,
      }
    })
  }

  const stopQueries = queryClient.getQueryCache().subscribe((event) => {
    safely(() => {
      if (event.type !== 'updated' || !isCapturing(instance)) return
      const { query, action } = event
      if (instance.privateQA) {
        if (action.type === 'error') instance.push({ kind: 'state', source: '', label: '', status: 'error' })
        return
      }
      if (!history && action.type !== 'error') return
      const key = snapshot(instance, query.queryKey)
      const info = cacheInfo(query.state)
      // TanStack dispatches success for setQueryData too. Keep local writes distinct.
      let status: string = action.type
      if (action.type === 'success' && action.manual) status = 'cache-write'
      if (action.type === 'fetch' && info.hasData) status = 'refetch'
      if (action.type === 'failed') status = 'retry'
      instance.push({
        kind: 'state',
        source: 'tanstack-query',
        label: label('query', key),
        status,
        ...(history && { detail: describeCache(info) }),
        ...(status === 'error' && { error: describeError(query.state.error) }),
        data: {
          queryKey: key,
          ...info,
          failureCount: query.state.fetchFailureCount,
          observers: query.getObserversCount(),
        },
      })
    })
  })

  const stopMutations = queryClient.getMutationCache().subscribe((event) => {
    safely(() => {
      if (event.type !== 'updated' || !isCapturing(instance)) return
      const { mutation, action } = event
      if (instance.privateQA) {
        if (action.type === 'error') instance.push({ kind: 'state', source: '', label: '', status: 'error' })
        return
      }
      if (!history && action.type !== 'error') return
      // onMutate can dispatch a second pending action just to store its context.
      if (action.type === 'pending' && 'context' in action) return
      const key = snapshot(instance, mutation.options.mutationKey)
      const status = action.type === 'failed' ? 'retry' : action.type
      const boundary = status === 'pending' || status === 'success' || status === 'error'
      const watched = boundary && watch.length ? sampleWatchedQueries() : []
      const id = mutation.mutationId
      const detail = [
        `#${id}`,
        ...watched.map(({ label, cache }) => `${label} · ${cache ? describeCache(cache) : 'not cached'}`),
      ].join(' | ')
      instance.push({
        kind: 'state',
        source: 'tanstack-query',
        label: label('mutation', key),
        status,
        ...(history && { detail }),
        ...(status === 'error' && { error: describeError(mutation.state.error) }),
        data: {
          mutationKey: key,
          ...(history && { mutationId: id, watched }),
          ...(status === 'error' && { variables: snapshot(instance, mutation.state.variables) }),
          failureCount: mutation.state.failureCount,
        },
      })
    })
  })

  return () => {
    stopQueries()
    stopMutations()
  }
}
