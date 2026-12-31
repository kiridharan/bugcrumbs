import { reproductionRecipe } from './reproduction'
import type { Report } from '../types'

export interface ReportDifference {
  field: string
  baseline?: string
  observed?: string
}

/** Ignore query strings, fragments and URL credentials. Never include bodies or headers. */
export function route(url: string): string {
  try {
    const parsed = new URL(url, 'https://relative.invalid')
    return (parsed.origin === 'https://relative.invalid' ? '' : parsed.origin) + parsed.pathname
  } catch {
    return '(unknown route)'
  }
}

function facts(report: Report): Map<string, string> {
  const env = report.environment
  const values = new Map<string, string>([
    ['Page', route(env.url)],
    ['Browser', env.userAgent],
    ['Viewport', `${env.viewport.width} × ${env.viewport.height}`],
    ['Language', env.language],
    ['Time zone', env.timezone],
  ])
  if (env.appVersion) values.set('Build', env.appVersion)
  const { role, plan, flags, permissions } = reproductionRecipe(report).context
  if (role) values.set('Role', role)
  if (plan) values.set('Plan', plan)
  if (permissions?.length) values.set('Permissions', permissions.join(', '))
  for (const [name, enabled] of Object.entries(flags ?? {})) values.set('Flag · ' + name, enabled ? 'on' : 'off')
  const series = new Map<string, string[]>()
  function append(field: string, value: string) {
    const list = series.get(field) ?? []
    list.push(value)
    series.set(field, list)
  }
  for (const entry of report.entries) {
    switch (entry.kind) {
      case 'network':
        append(`${entry.method} ${route(entry.url)}`, String(entry.status || 'network error'))
        break
      case 'state':
        // Local mutation IDs and event times have no meaning across sessions.
        append(`${entry.source} · ${entry.label}`, [entry.status, entry.detail?.replace(/^#\d+( \| )?/, '')].filter(Boolean).join(' · '))
        break
      case 'error':
        append(`Error · ${entry.source}`, entry.message)
        break
      case 'console':
        if (entry.level === 'error') append('Console errors', 'error')
        break
      case 'step':
        // Typed values may contain personal information.
        if (entry.action === 'click' || entry.action === 'mark') append('Actions', entry.label)
        break
    }
  }
  for (const [field, list] of series) values.set(field, list.join(' → '))
  return values
}

/** Compare two captured reports in order within each route or state key. */
export function compareReports(baseline: Report, observed: Report): ReportDifference[] {
  const left = facts(baseline)
  const right = facts(observed)
  const changes: ReportDifference[] = []
  for (const field of new Set([...left.keys(), ...right.keys()])) {
    if (left.get(field) !== right.get(field)) {
      changes.push({ field, baseline: left.get(field), observed: right.get(field) })
    }
  }
  return changes
}
