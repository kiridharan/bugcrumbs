import type { Entry, EntryInput, EnvironmentInfo } from './types'

/** Construct a fresh object for each retained failure, never spread the caller's data. */
export function privateFailure(input: EntryInput): EntryInput | undefined {
  switch (input.kind) {
    case 'network': {
      const status = Number.isInteger(input.status) && input.status >= 400 && input.status < 600 ? input.status : 0
      if (status || input.failed || input.status === 0) {
        return { kind: 'network', method: '', url: '', status, failed: true, durationMs: 0 }
      }
      return
    }
    case 'error':
      return { kind: 'error', source: input.source === 'react' ? 'react' : input.source === 'resource' ? 'resource'
        : input.source === 'unhandledrejection' ? 'unhandledrejection' : 'uncaught', message: '' }
    case 'console':
      if (input.level === 'error') return { kind: 'console', level: 'error', args: [] }
      return
    case 'state':
      if (input.status === 'error') return { kind: 'state', source: '', label: '', status: 'error' }
      return
  }
}

export function privateEnvironment(): EnvironmentInfo {
  return {
    url: '', userAgent: '', language: '', timezone: '',
    viewport: { width: 0, height: 0 }, screen: { width: 0, height: 0, pixelRatio: 0 },
  }
}

export interface PrivateQASummary {
  version: 1
  failures: number
  counts: Record<string, number>
}

/** Export only failure counts, including when given entries from a normal instance. */
export function privateQASummary(entries: readonly Entry[]): PrivateQASummary {
  const summary: PrivateQASummary = { version: 1, failures: 0, counts: {} }
  for (const entry of entries) {
    const failure = privateFailure(entry)
    if (!failure) continue
    const category = failure.kind === 'network' ? (failure.status ? 'HTTP ' + failure.status : 'Network error')
      : failure.kind === 'error' ? failure.source : failure.kind
    summary.failures++
    summary.counts[category] = (summary.counts[category] ?? 0) + 1
  }
  return summary
}
