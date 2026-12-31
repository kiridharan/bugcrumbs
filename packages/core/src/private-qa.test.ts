import { expect, it } from 'vitest'
import { createBugcrumbs } from './bugcrumbs'
import { privateQASummary } from './private-qa'
import { createReport } from './report/create'
import type { EntryInput } from './types'

const events: EntryInput[] = [
  { kind: 'step', action: 'input', label: 'private-value' },
  { kind: 'console', level: 'warn', args: ['private-value'] },
  { kind: 'console', level: 'error', args: ['private-value'], stack: 'private-value' },
  { kind: 'error', source: 'react', message: 'private-value', componentStack: 'private-value' },
  { kind: 'state', source: 'private-value', label: 'private-value', status: 'error', data: { id: 'private-value' } },
  { kind: 'network', method: 'GET', url: '/private-value', status: 200, failed: false, durationMs: 99 },
  { kind: 'network', method: 'POST', url: '/private-value', status: 403, failed: true, durationMs: 99, requestBody: 'private-value' },
]

it('drops free text, metadata, payloads, steps and screenshots before exposing a private capture', () => {
  const client = createBugcrumbs({ privateQA: true, appVersion: 'private-value', metadata: { id: 'private-value' } })
  client.setMetadata({ tenant: 'private-value' })
  client.mark('private-value')
  events.forEach(client.push)
  const report = createReport(client, {
    form: { title: 'private-value', description: 'private-value', expected: 'private-value' },
    screenshot: 'private-value',
  })
  expect(JSON.stringify([client.getEntries(), report])).not.toContain('private-value')
  expect(client.getEntries()).toHaveLength(4)
  expect(client.getEntries().every((entry) => entry.time === 0)).toBe(true)
  expect(report.environment).toMatchObject({ url: '', userAgent: '', language: '', timezone: '' })
  expect(report.screenshot).toBeUndefined()
  client.clear()
  expect(privateQASummary(client.getEntries()).failures).toBe(0)
})

it('rebuilds counts from normal captures using only approved categories', () => {
  const client = createBugcrumbs()
  events.forEach(client.push)
  client.push({ kind: 'error', source: 'private-value' as 'react', message: 'private-value' })
  client.push({ kind: 'network', method: '', url: '', status: 123456, durationMs: 50, failed: true })
  expect(privateQASummary(client.getEntries())).toEqual({
    version: 1, failures: 6,
    counts: { console: 1, react: 1, state: 1, 'HTTP 403': 1, uncaught: 1, 'Network error': 1 },
  })
})
