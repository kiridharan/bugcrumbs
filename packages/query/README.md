# @bugcrumbs/query

TanStack Query adapter for [Bugcrumbs](https://github.com/kiridharan/bugcrumbs). Failed queries and mutations appear in bug reports with their key, status and error.

```bash
npm i @bugcrumbs/query
```

```ts
import { trackQueryClient } from '@bugcrumbs/query'

trackQueryClient(queryClient)
```

Tracking requires active Bugcrumbs capture. The default records only failures.

## Trace cache updates

Pass `history: true` to include successful activity. To check specific cache entries at mutation boundaries, use the object form instead. Register the adapter once per client.

```ts
const stop = trackQueryClient(queryClient, {
  history: { watch: [['checkout'], ['profile']] },
})
// Call stop() to unsubscribe from both caches.
```

- **Queries** record fetches, refetches, retries, successes, invalidations, manual writes and other cache updates. A manual `setQueryData` appears as `cache-write`.
- **Mutations** carry a client-local ID. Compare the same ID across pending, success or error. The first five exact keys in `watch` are sampled with `getQueryState` at those boundaries. The watch list adds metadata to mutations. All updated queries are still tracked.
- **Interpretation** uses TanStack's data update count, fetch status and invalidation flag. A write may contain unchanged data. An unchanged count can be intentional, and background refetches may finish after a mutation. History alone cannot establish what a component rendered.
- **Retention** follows the shared Bugcrumbs buffer (1,000 entries by default). Busy clients can evict older evidence faster. Show details displays the latest 10 state events. Text reports and the HTML summary show up to 30. JSON and the full HTML timeline include all retained events.
- **Privacy** follows the instance's key redaction rules. The adapter omits cached payloads, mutation results and successful mutation variables. Failed mutations retain their existing redacted variables. Unlabelled strings inside keys can contain private information. Network and console capture are separate and can include payloads. Review reports before sharing.

MIT licence.
