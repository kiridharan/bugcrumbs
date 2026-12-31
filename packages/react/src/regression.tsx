import { useState, type ReactNode } from 'react'
import { verifyRegression, type RegressionResult } from '@bugcrumbs/core'
import type { SavedReport } from './saved'
import { button, field } from './styles'
import { download } from './clipboard'

export function Regression({ items }: { items: SavedReport[] }): ReactNode {
  const [original, setOriginal] = useState('')
  const [retest, setRetest] = useState('')
  const before = items.find((item) => item.id === original)
  const after = items.find((item) => item.id === retest)
  if (items.length < 2) return null
  const options = (exclude: string) => (
    <>
      <option value="">Choose a report</option>
      {items.map(({ id, report }, i) => (
        <option value={id} key={id} disabled={id === exclude}>{i + 1}. {report.form.title}</option>
      ))}
    </>
  )
  return (
    <details style={{ marginTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Verify a fix</summary>
      <label>Original bug
        <select style={field} value={before?.id ?? ''} onChange={(e) => setOriginal(e.target.value)}>{options(retest)}</select>
      </label>
      <label>Retest report
        <select style={field} value={after?.id ?? ''} onChange={(e) => setRetest(e.target.value)}>{options(original)}</select>
      </label>
      {before && after && before !== after && (
        <Assessment key={JSON.stringify([original, retest])} before={before} after={after} />
      )}
    </details>
  )
}

function Assessment({ before, after }: { before: SavedReport; after: SavedReport }): ReactNode {
  const [observed, setObserved] = useState<RegressionResult['observation']>('unknown')
  const result = verifyRegression(before.report, after.report, observed)
  return (
    <>
      <p style={{ overflowWrap: 'anywhere' }}>Expected result — {before.report.form.expected || 'Missing'}</p>
      <label>What did you observe?
        <select style={field} value={observed} onChange={(e) => setObserved(e.target.value as RegressionResult['observation'])}>
          <option value="unknown">Not checked</option>
          <option value="pass">I saw the expected result</option>
          <option value="fail">The bug remains</option>
        </select>
      </label>
      <p aria-live="polite"><strong>{result.verdict}</strong> — {result.reason}</p>
      <button type="button" style={button} onClick={() => download('bugcrumbs-verification.json', JSON.stringify(result, null, 2), 'application/json')}>
        Download verification
      </button>
    </>
  )
}
