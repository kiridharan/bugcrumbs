import type { BugcrumbsInstance } from '../bugcrumbs'
import { isSensitiveKey } from '../redact'
import type { Report } from '../types'

/** Configuration for a synthetic test account. Avoid identifying real customers. */
export interface ReproductionContext {
  role?: string
  plan?: string
  flags?: Record<string, boolean>
  permissions?: string[]
}

export interface ReproductionRecipe {
  version: 1
  build?: string
  viewport: { width: number; height: number }
  language: string
  timezone: string
  context: ReproductionContext
  steps: string[]
  expected?: string
}

// Only accept short configuration identifiers. Drop arbitrary metadata, IDs and free-form values.
function identifier(value: unknown, keys?: RegExp[]): string | undefined {
  if (typeof value !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.:-]{0,63}$/.test(value)) return
  if (isSensitiveKey(value) || isSensitiveKey(value, keys)) return
  return value
}

function normalize(input: ReproductionContext, keys?: RegExp[]): ReproductionContext {
  const flags = Object.entries(input.flags ?? {})
    .filter(([key, value]) => identifier(key, keys) && typeof value === 'boolean')
    .slice(0, 50)
  const permissions = Array.isArray(input.permissions) ? input.permissions.filter((key) => identifier(key, keys)) : []
  return {
    role: identifier(input.role, keys),
    plan: identifier(input.plan, keys),
    permissions: [...new Set(permissions)].sort().slice(0, 50),
    flags: Object.fromEntries(flags),
  }
}

/** Replace the entire context on login, tenant switch or flag changes. Pass null on logout. */
export function setReproductionContext(instance: BugcrumbsInstance, context: ReproductionContext | null): void {
  instance.setMetadata({ reproduction: context ? normalize(context, instance.redactOptions.keys) : null })
}

/** Produce a portable setup checklist. No navigation, impersonation or account changes. */
export function reproductionRecipe(report: Report): ReproductionRecipe {
  const { metadata, appVersion, viewport, language, timezone } = report.environment
  const value = metadata?.reproduction
  return {
    version: 1,
    build: appVersion,
    viewport: { width: viewport.width, height: viewport.height },
    language,
    timezone,
    context: normalize(value && typeof value === 'object' ? value as ReproductionContext : {}),
    steps: report.entries.flatMap((entry) => {
      if (entry.kind !== 'step') return []
      if (entry.action === 'input') return ['Enter a synthetic test value']
      if (entry.action === 'navigate') return [entry.label.split(/[?#]/, 1)[0]!]
      return [entry.label]
    }),
    expected: report.form.expected,
  }
}

/** Check a test account against the settings required by a recorded scenario. */
export function checkReproductionSetup(recipe: ReproductionRecipe, instance: BugcrumbsInstance): string[] {
  const env = instance.getEnvironment()
  const value = env.metadata?.reproduction
  const actual = normalize(value && typeof value === 'object' ? value as ReproductionContext : {})
  const required = recipe.context
  const missing: string[] = []
  if (recipe.build && env.appVersion !== recipe.build) missing.push('build')
  if (env.language !== recipe.language) missing.push('language')
  if (env.timezone !== recipe.timezone) missing.push('timezone')
  if (env.viewport.width !== recipe.viewport.width || env.viewport.height !== recipe.viewport.height) missing.push('viewport')
  for (const key of ['role', 'plan'] as const) {
    if (required[key] && required[key] !== actual[key]) missing.push(key)
  }
  for (const [key, expected] of Object.entries(required.flags ?? {})) {
    if (actual.flags?.[key] !== expected) missing.push('flag: ' + key)
  }
  for (const permission of required.permissions ?? []) {
    if (!actual.permissions?.includes(permission)) missing.push('permission: ' + permission)
  }
  return missing
}
