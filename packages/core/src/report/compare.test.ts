import { expect, it } from 'vitest'
import { createBugcrumbs } from '../bugcrumbs'
import { createReport } from './create'
import { compareReports } from './compare'

function sample(codes: number[], version = 'a') {
  const client = createBugcrumbs({ appVersion: version })
  for (const status of codes) {
    client.push({ kind: 'network', method: 'GET', url: '/orders?name=private', status, failed: status >= 400, durationMs: 4, responseBody: 'private' })
  }
  client.push({ kind: 'step', action: 'input', label: 'private' })
  client.push({ kind: 'state', source: 'query', label: 'save', detail: '#' + codes.length, status: 'success' })
  return createReport(client, { form: { title: 'private', description: '' } })
}

it('pairs repeated requests in order without copying private payloads or volatile IDs', () => {
  expect(compareReports(sample([200, 200]), sample([403, 200, 200], 'b'))).toEqual([
    { field: 'Build', baseline: 'a', observed: 'b' },
    { field: 'GET /orders', baseline: '200 → 200', observed: '403 → 200 → 200' },
  ])
})

it('distinguishes missing requests, reversed comparisons and equivalent reports', () => {
  expect(compareReports(sample([]), sample([204]))[0]).toEqual({ field: 'GET /orders', observed: '204' })
  expect(compareReports(sample([204]), sample([]))[0]).toEqual({ field: 'GET /orders', baseline: '204' })
  expect(compareReports(sample([204]), sample([204]))).toEqual([])
})
