import { expect, it } from 'vitest'
import { createBugcrumbs } from '../bugcrumbs'
import { compareReports } from './compare'
import { createReport } from './create'
import { checkReproductionSetup, reproductionRecipe, setReproductionContext } from './reproduction'

const form = { title: 'private', description: 'private', expected: 'Order confirmed' }

it('captures a bounded setup without raw account data, typed values or payloads', () => {
  const bc = createBugcrumbs({ appVersion: '12', metadata: { email: 'private' } })
  const context = { role: 'member', plan: 'Pro', flags: { alpha: false, token: true }, permissions: ['orders:read', 'orders:read', 'invalid value'], userId: 'private' }
  setReproductionContext(bc, context)
  context.flags.alpha = true
  bc.push({ kind: 'step', action: 'input', label: 'private' })
  bc.push({ kind: 'step', action: 'navigate', label: 'Navigated to /checkout?email=private' })
  bc.push({ kind: 'console', level: 'log', args: ['private'] })
  const recipe = reproductionRecipe(createReport(bc, { form, screenshot: 'private' }))
  expect(recipe.context).toEqual({ role: 'member', plan: 'Pro', permissions: ['orders:read'], flags: { alpha: false } })
  expect(recipe.steps).toEqual(['Enter a synthetic test value', 'Navigated to /checkout'])
  expect(JSON.stringify(recipe)).not.toContain('private')
  expect(checkReproductionSetup(recipe, bc)).toEqual([])
})

it('replaces context across account changes and highlights differences, including disabled flags', () => {
  const bc = createBugcrumbs()
  setReproductionContext(bc, { role: 'manager', permissions: ['export'], flags: { billing: false } })
  const baseline = createReport(bc, { form })
  setReproductionContext(bc, { role: 'editor' })
  expect(checkReproductionSetup(reproductionRecipe(baseline), bc)).toEqual(['role', 'flag: billing', 'permission: export'])
  expect(compareReports(baseline, createReport(bc, { form })).map((item) => item.field)).toEqual(['Role', 'Permissions', 'Flag · billing'])
  setReproductionContext(bc, null)
  expect(reproductionRecipe(createReport(bc, { form })).context.role).toBeUndefined()
})

it('limits flags and applies custom redaction to context identifiers', () => {
  const bc = createBugcrumbs({ redact: { keys: [/internal/i] } })
  setReproductionContext(bc, { plan: 'Internal', flags: Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['f' + i, true])) })
  const recipe = reproductionRecipe(createReport(bc, { form }))
  expect(recipe.context.plan).toBeUndefined()
  expect(Object.keys(recipe.context.flags!)).toHaveLength(50)
})
