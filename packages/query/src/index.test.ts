import { afterEach, describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/query-core'
import { createBugcrumbs, REDACTED, startCapture } from '@bugcrumbs/core'
import { trackQueryClient } from './index'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const stops: Array<() => void> = []
afterEach(() => stops.splice(0).forEach((stop) => stop()))

/** An instance with capture running, as it is when Bugcrumbs is enabled. */
function enabledInstance() {
  const instance = createBugcrumbs()
  stops.push(startCapture({ enabled: true, network: false, console: false, steps: false }, instance))
  return instance
}

const failQuery = (client: QueryClient, queryKey: unknown[]) =>
  client.fetchQuery({ queryKey, queryFn: () => Promise.reject(new Error('500')) }).catch(() => {})

describe('trackQueryClient (FR-07)', () => {
  it('records a failed query with its key', async () => {
    const instance = enabledInstance()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    trackQueryClient(client, { instance })

    await client.fetchQuery({ queryKey: ['todos', 1], queryFn: () => Promise.reject(new Error('500')) }).catch(() => {})
    await settle()

    const [entry] = instance.getEntries()
    expect(entry).toMatchObject({
      kind: 'state',
      label: 'query ["todos",1]',
      status: 'error',
      error: '500',
      data: { queryKey: ['todos', 1], failureCount: 1, hasData: false, observers: 0 },
    })
  })

  it('redacts mutation variables and stops after uninstall', async () => {
    const instance = enabledInstance()
    const client = new QueryClient()
    const stop = trackQueryClient(client, { instance })
    const run = (password: string) =>
      client
        .getMutationCache()
        .build(client, { mutationKey: ['login'], mutationFn: () => Promise.reject(new Error('401')) })
        .execute({ password })
        .catch(() => {})

    await run('hunter2')
    expect(instance.getEntries()[0]).toMatchObject({ data: { variables: { password: REDACTED } } })

    stop()
    await run('again')
    expect(instance.getEntries()).toHaveLength(1)
  })

  it('redacts secrets in query keys, including the label', async () => {
    const instance = enabledInstance()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    trackQueryClient(client, { instance })

    await failQuery(client, ['me', { token: 'abc123', page: 2 }])
    await settle()

    const entry = instance.getEntries()[0]
    expect(JSON.stringify(entry)).not.toContain('abc123')
    expect(entry).toMatchObject({ label: `query ["me",{"token":"${REDACTED}","page":2}]` })
  })

  it('bounds large keys', async () => {
    const instance = enabledInstance()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    trackQueryClient(client, { instance })

    await failQuery(client, ['rows', Array.from({ length: 5000 }, (_, i) => ({ id: i }))])
    await settle()

    const entry = instance.getEntries()[0]
    expect(entry?.kind === 'state' && entry.label.length).toBeLessThan(200)
    expect(JSON.stringify(entry).length).toBeLessThan(10_000)
  })

  it('records nothing when Bugcrumbs is not enabled (FR-23)', async () => {
    const instance = createBugcrumbs()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    trackQueryClient(client, { instance })
    await failQuery(client, ['todos'])
    await settle()
    expect(instance.getEntries()).toHaveLength(0)
  })
})

describe('opt-in query history', () => {
  it('keeps successful activity silent by default', async () => {
    const client = new QueryClient()
    const instance = enabledInstance()
    const stop = trackQueryClient(client, { instance })
    await client.fetchQuery({ queryKey: ['cart'], queryFn: () => 1 })
    await client.invalidateQueries()
    await client.getMutationCache().build(client, { mutationFn: async () => 2 }).execute(undefined)
    expect(instance.getEntries()).toEqual([])
    stop()
  })

  it('traces a successful save that leaves checkout unchanged, then its recovery', async () => {
    const instance = enabledInstance()
    const client = new QueryClient()
    const queryKey = ['checkout']
    const stop = trackQueryClient(client, { instance, history: { watch: [queryKey, ['profile']] } })
    await client.fetchQuery({ queryKey, queryFn: () => 'old-private-city' })
    const save = client.getMutationCache().build(client, {
      mutationKey: ['save', { token: 'private-key' }],
      onMutate: () => ({ internal: 'private-context' }),
      mutationFn: async (city: string) => ({ city }),
      onSuccess: (result) => { client.setQueryData(['profile'], result) },
    })
    await expect(save.execute('new-private-city')).resolves.toEqual({ city: 'new-private-city' })
    expect(client.getQueryData(queryKey)).toBe('old-private-city')
    await client.invalidateQueries({ queryKey })
    await client.fetchQuery({ queryKey, queryFn: () => 'new-private-city' })
    const entries = instance.getEntries()
    expect(entries.map((entry) => entry.kind === 'state' && entry.status)).toEqual([
      'fetch', 'success', 'pending', 'cache-write', 'success', 'invalidate', 'refetch', 'success',
    ])
    for (const index of [2, 4]) {
      expect(entries[index]).toMatchObject({
        data: {
          mutationId: save.mutationId,
          watched: [
            { label: 'query ["checkout"]', cache: { dataUpdateCount: 1, isInvalidated: false } },
            { label: 'query ["profile"]', cache: index === 2 ? undefined : { dataUpdateCount: 1 } },
          ],
        },
      })
    }
    expect(entries[5]).toMatchObject({ data: { isInvalidated: true } })
    expect(entries[7]).toMatchObject({ data: { dataUpdateCount: 2, isInvalidated: false } })
    expect(JSON.stringify(entries)).not.toContain('private')
    expect(JSON.stringify(entries)).toContain(REDACTED)
    stop()
    await save.execute('another-city')
    expect(instance.getEntries()).toHaveLength(8)
  })

  it('respects the capture lifecycle and buffer capacity even when history is on', async () => {
    const instance = createBugcrumbs({ maxEntries: 2 })
    const client = new QueryClient()
    const stop = trackQueryClient(client, { instance, history: true })
    client.setQueryData(['a'], 1)
    expect(instance.getEntries()).toEqual([])
    const end = startCapture({ enabled: true, network: false, console: false, steps: false }, instance)
    stops.push(end)
    client.setQueryData(['a'], 2)
    client.setQueryData(['a'], 3)
    await failQuery(client, ['a'])
    end()
    client.setQueryData(['a'], 4)
    expect(instance.getEntries()).toMatchObject([
      { status: 'refetch' },
      { status: 'error', error: '500', data: { hasData: true, dataUpdateCount: 3 } },
    ])
    stop()
  })

  it('redacts watched labels, limits watch lookups and keeps retry attempts separate from terminal errors', async () => {
    const instance = enabledInstance()
    const client = new QueryClient()
    const watch = Array.from({ length: 8 }, (_, index) => ['cart', { index, password: 'hidden' }])
    const stop = trackQueryClient(client, { instance, history: { watch } })
    let attempts = 0
    const mutation = client.getMutationCache().build(client, {
      mutationFn: async () => {
        if (++attempts === 1) throw new Error('retry me')
        return 'private-result'
      },
      retry: 1,
      retryDelay: 0,
    })
    await mutation.execute(undefined)
    const entries = instance.getEntries()
    expect(entries).toMatchObject([{ status: 'pending' }, { status: 'retry' }, { status: 'success' }])
    expect(entries[0]).toMatchObject({ detail: expect.stringContaining('not cached'), data: { watched: expect.any(Array) } })
    expect(entries[0]).toHaveProperty('data.watched.length', 5)
    expect(JSON.stringify(entries)).not.toMatch(/hidden|private-result|retry me/)
    stop()
  })
})
