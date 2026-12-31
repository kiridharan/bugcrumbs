import type { Report } from '../types'
import { route } from './compare'
import { reproductionRecipe } from './reproduction'

export interface RegressionResult {
  verdict: 'verified' | 'still failing' | 'inconclusive'
  reason: string
  original: string
  retest: string
  observation: 'pass' | 'fail' | 'unknown'
}

function trace(report: Report) {
  const { environment: env } = report
  const { role, plan, flags, permissions } = reproductionRecipe(report).context
  const actions: string[] = []
  const failures = new Set<string>()
  const successes = new Set<string>()
  const errors = new Set<string>()
  let trigger = false
  for (const e of report.entries) {
    if (e.kind === 'step') {
      if (e.action === 'click' || e.action === 'mark') trigger = true
      const label = e.action === 'input' ? '' : e.action === 'navigate' ? e.label.split(/[?#]/)[0] : e.label
      actions.push(JSON.stringify([e.action, label]))
    } else if (e.kind === 'network') {
      const key = JSON.stringify([actions.length, 'http', e.method, route(e.url)])
      if (e.failed || !e.status || e.status >= 400) failures.add(key)
      else if (e.status >= 200 && e.status < 300 && route(e.url) !== '(unknown route)') successes.add(key)
    } else if (e.kind === 'state') {
      const key = JSON.stringify([actions.length, 'state', e.source, e.label])
      if (e.status === 'error') failures.add(key)
      if (e.status === 'success') successes.add(key)
    } else if (e.kind === 'error') {
      errors.add(JSON.stringify([e.source, e.message]))
    } else if (e.kind === 'console' && e.level === 'error') {
      errors.add('console')
    }
  }
  const page = route(env.url)
  const scenario = JSON.stringify([page, role, plan, Object.entries(flags ?? {}).sort(), permissions, actions])
  return { scenario, trigger, failures, successes, errors, page }
}

/** A pass requires the tester's observation as well as matching evidence from a later run. */
export function verifyRegression(
  original: Report,
  retest: Report,
  observation: RegressionResult['observation'] = 'unknown',
): RegressionResult {
  const result = (verdict: RegressionResult['verdict'], reason: string): RegressionResult => ({
    verdict, reason, observation, original: original.createdAt, retest: retest.createdAt,
  })
  const before = trace(original)
  const after = trace(retest)
  if (!(Date.parse(retest.createdAt) > Date.parse(original.createdAt))) {
    return result('inconclusive', 'Choose a retest recorded after the original bug.')
  }
  if (!before.trigger || !before.page || before.page === '(unknown route)' || before.scenario !== after.scenario) {
    return result('inconclusive', 'Repeat the same actions on the same page and account configuration, including a click or mark.')
  }
  if (observation === 'fail') return result('still failing', 'The tester observed the wrong result.')
  for (const key of after.failures) {
    if (before.failures.has(key)) return result('still failing', 'A request or state operation failed again.')
  }
  for (const key of after.errors) {
    if (before.errors.has(key)) return result('still failing', 'An exception or console error recurred.')
  }
  if (after.failures.size || after.errors.size) return result('inconclusive', 'Investigate new failures in the retest.')
  for (const key of before.failures) {
    if (!after.successes.has(key)) return result('inconclusive', 'Missing a matching successful request or state update.')
  }
  if (!original.form.expected?.trim()) return result('inconclusive', 'The original report needs an expected result.')
  if (observation !== 'pass') return result('inconclusive', 'Confirm the expected result in the retest.')
  return result('verified', 'The tester confirmed the result and the captured checks passed.')
}
