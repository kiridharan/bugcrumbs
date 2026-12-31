import { useEffect, useRef, useState, type ReactNode } from 'react'
import { privateQASummary, type BugcrumbsInstance, type Entry } from '@bugcrumbs/core'
import { download } from './clipboard'
import { button, colors, field, primaryButton } from './styles'

const severity = ['Unrated', 'Low', 'Medium', 'High', 'Critical']
const frequency = ['Unknown', 'Once', 'Intermittent', 'Every attempt']

interface PrivatePanelProps {
  id: string
  entries: Entry[]
  instance: BugcrumbsInstance
  onClose: () => void
}

/** No report form, custom actions, screenshot hooks or saved-report storage in this panel. */
export default function PrivatePanel({ id, entries, instance, onClose }: PrivatePanelProps): ReactNode {
  const close = useRef<HTMLButtonElement>(null)
  const [level, setLevel] = useState(0)
  const [repeat, setRepeat] = useState(0)
  const [approved, approve] = useState<string>()
  const [failed, setFailed] = useState(false)
  const summary = privateQASummary(entries)
  const preview = JSON.stringify({ ...summary, severity: severity[level], frequency: frequency[repeat] }, null, 2)
  const reviewed = approved === preview && summary.failures > 0

  useEffect(() => {
    close.current?.focus()
  }, [])

  function save() {
    if (!reviewed) return
    try {
      download('bugcrumbs-private-qa.json', preview, 'application/json')
      setFailed(false)
      approve(undefined)
    } catch {
      setFailed(true)
    }
  }

  return (
    <section id={id} role="dialog" aria-label="Private QA" onKeyDown={(e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
    }} style={{
      width: 'min(380px, calc(100vw - 32px))', boxSizing: 'border-box', maxHeight: 'calc(100dvh - 92px)',
      overflow: 'auto', border: `1px solid ${colors.line}`, borderRadius: 10, padding: 16, marginBottom: 8,
      background: colors.bg, boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <strong>Private QA</strong>
        <button ref={close} type="button" style={button} onClick={onClose}>Close</button>
      </div>
      <p>Review the exact file below. Only failure counts from this session and your selections are included.</p>
      <div style={{ display: 'flex', gap: 12 }}>
        <label>Severity
          <select style={field} value={level} onChange={(e) => { setLevel(e.target.selectedIndex); approve(undefined) }}>
            {severity.map((value, i) => <option key={value} value={i}>{value}</option>)}
          </select>
        </label>
        <label>Frequency
          <select style={field} value={repeat} onChange={(e) => { setRepeat(e.target.selectedIndex); approve(undefined) }}>
            {frequency.map((value, i) => <option key={value} value={i}>{value}</option>)}
          </select>
        </label>
      </div>
      <pre aria-label="Download preview" style={{ overflow: 'auto', padding: 8, background: '#f3f4f6' }}>{preview}</pre>
      <label><input type="checkbox" disabled={!summary.failures} checked={reviewed}
        onChange={(event) => approve(event.target.checked ? preview : undefined)} /> I reviewed this summary</label>
      {failed && <p role="alert">Download failed. Check your browser settings and try again.</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" style={{ ...primaryButton, opacity: reviewed ? 1 : 0.5 }} disabled={!reviewed} onClick={save}>
          Download summary
        </button>
        <button type="button" style={button} onClick={() => {
          instance.clear()
          approve(undefined)
          setLevel(0)
          setRepeat(0)
          setFailed(false)
        }}>Clear session</button>
      </div>
    </section>
  )
}
