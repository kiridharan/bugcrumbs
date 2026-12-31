import { expect, it } from 'vitest'
import { createBugcrumbs } from '../bugcrumbs'
import { createReport } from './create'
import { verifyRegression } from './verify'

function run(statuses: number[], second = true) {
  const client = createBugcrumbs()
  client.mark('checkout')
  for (const status of statuses) {
    client.push({ kind: 'network', method: 'POST', url: '/orders?session=secret', status, failed: status >= 400, durationMs: 4 })
  }
  const report = createReport(client, { form: { title: 'error', description: '', expected: 'Order complete' } })
  report.environment.url = 'https://example.com/checkout'
  report.createdAt = new Date(second ? 2000 : 1000).toISOString()
  return report
}

const bug = run([503], false)

it('requires a positive observation and a later capture, without exporting raw data', () => {
  expect(verifyRegression(bug, run([200])).verdict).toBe('inconclusive')
  expect(verifyRegression(bug, run([200]), 'fail').verdict).toBe('still failing')
  expect(verifyRegression(bug, run([200], false), 'pass').verdict).toBe('inconclusive')
  expect(verifyRegression({ ...bug, form: { ...bug.form, expected: '' } }, run([200]), 'pass').verdict).toBe('inconclusive')
  const result = verifyRegression(bug, run([201]), 'pass')
  expect(result.verdict).toBe('verified')
  expect(JSON.stringify(result)).not.toContain('secret')
})

it('rejects retries with failures, skipped requests, redirects and successes before the click', () => {
  for (const codes of [[200, 500], [500, 200]]) expect(verifyRegression(bug, run(codes), 'pass').verdict).toBe('still failing')
  for (const codes of [[], [302]]) expect(verifyRegression(bug, run(codes), 'pass').verdict).toBe('inconclusive')
  const reordered = run([200])
  reordered.entries.reverse()
  expect(verifyRegression(bug, reordered, 'pass').verdict).toBe('inconclusive')
})

it('checks account settings, page, action, route and new exceptions', () => {
  const changed = run([200])
  changed.environment.metadata = { reproduction: { role: 'other' } }
  const page = run([200])
  page.environment.url += '/other'
  const action = run([200])
  action.entries.shift()
  const route = run([200])
  const request = route.entries[1]!
  if (request.kind === 'network') request.url = '/other'
  const exception = run([200])
  exception.entries.push({ id: 3, time: 3, kind: 'error', source: 'react', message: 'oops' })
  for (const report of [changed, page, action, route, exception]) {
    expect(verifyRegression(bug, report, 'pass').verdict).toBe('inconclusive')
  }
})

it('requires recovery of the same state operation', () => {
  const failed = run([500], false)
  const next = run([200])
  const state = { id: 3, time: 3, kind: 'state', source: 'query', label: 'checkout', status: 'error' } as const
  failed.entries.push(state)
  expect(verifyRegression(failed, next, 'pass').verdict).toBe('inconclusive')
  next.entries.push({ ...state, status: 'success' })
  expect(verifyRegression(failed, next, 'pass').verdict).toBe('verified')
  next.entries.push(state)
  expect(verifyRegression(failed, next, 'pass').verdict).toBe('still failing')
})
