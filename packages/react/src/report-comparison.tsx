import { useMemo, useState, type ReactNode } from 'react'
import { compareReports } from '@bugcrumbs/core'
import type { SavedReport } from './saved'
import { button, colors, field } from './styles'
import { download } from './clipboard'

export function ReportComparison({ items }: { items: SavedReport[] }): ReactNode {
  const [pair, setPair] = useState<[string, string]>(['', ''])
  const [left, right] = pair.map((id) => items.find((item) => item.id === id))
  const rows = useMemo(() => left && right && left !== right ? compareReports(left.report, right.report) : null, [left, right])
  if (items.length < 2) return null

  return (
    <details style={{ marginTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Compare reports</summary>
      {['Working report', 'Failing report'].map((label, index) => (
        <label key={label} style={{ display: 'block', marginTop: 6 }}>
          {label}
          <select
            style={field}
            value={items.some((item) => item.id === pair[index]) ? pair[index] : ''}
            onChange={(event) => setPair(index === 0 ? [event.target.value, pair[1]] : [pair[0], event.target.value])}
          >
            <option value="">Choose a report</option>
            {items.map((item, i) => (
              <option key={item.id} value={item.id} disabled={item.id === pair[1 - index]}>
                {i + 1}. {item.report.form.title}
              </option>
            ))}
          </select>
        </label>
      ))}
      {rows && left && right && (
        <>
          <p aria-live="polite" style={{ color: colors.muted }}>{rows.length ? `${rows.length} differences found` : 'No differences in the compared fields.'}</p>
          {rows.length > 0 && (
            <>
              <div style={{ maxHeight: 240, overflow: 'auto' }} tabIndex={0}>
                <table aria-label="Report differences" style={{ tableLayout: 'fixed', width: '100%', fontSize: 12, overflowWrap: 'anywhere', textAlign: 'left' }}>
                  <thead><tr><th>Field</th><th>Working</th><th>Failing</th></tr></thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.field}>
                        <th scope="row">{row.field}</th>
                        <td>{row.baseline ?? '—'}</td>
                        <td>{row.observed ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" style={button} onClick={() => download('bugcrumbs-diff.json', JSON.stringify({
                baseline: left.report.form.title, observed: right.report.form.title, differences: rows,
              }, null, 2), 'application/json')}>Download differences</button>
            </>
          )}
        </>
      )}
    </details>
  )
}
