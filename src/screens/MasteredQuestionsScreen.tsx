import { useMemo, useState } from 'react'
import { trackLabel } from '../lib/trackLabels'
import { masteryQuestionLabel, setQuestionMastered, useQuestionMasteryStore } from '../stores/questionMasteryStore'

export default function MasteredQuestionsScreen() {
  const { owner, ready, records, storageError } = useQuestionMasteryStore()
  const [error, setError] = useState(false)
  const items = useMemo(() => Object.values(records).filter(mark => mark.mastered)
    .sort((a, b) => b.changed_at_ms - a.changed_at_ms), [records])

  return <div className="screen">
    <h1 className="page-title">Mastered Questions</h1>
    <p className="subtitle">Mastered questions are saved on this device. Remove mastery to include a question again in new practice sessions.</p>
    {(error || storageError) && <p role="alert" style={{ color: 'var(--danger)' }}>
      {storageError ? 'Could not load mastered questions on this device.' : 'Could not remove mastery. Try again.'}
    </p>}
    {!ready && !storageError && <p role="status">Loading mastered questions…</p>}
    {ready && items.length === 0 && <p className="card">No mastered questions yet.</p>}
    {items.length > 0 && <ul aria-label="Mastered questions" style={{ listStyle: 'none', padding: 0, display: 'grid', gap: '0.55rem' }}>
      {items.map(item => {
        const label = masteryQuestionLabel(item.question_id)
        return <li key={item.track_id + ':' + item.question_id} className="card"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <strong>{trackLabel(item.track_id)}</strong>
            <div style={{ color: 'var(--text-muted)' }}>{label}</div>
          </div>
          <button type="button" className="btn btn-outline" aria-label={'Remove mastery for ' + label}
            onClick={() => {
              if (owner === undefined) return
              setError(false)
              void setQuestionMastered(owner, item.track_id, item.question_id, false).catch(() => setError(true))
            }}>Remove mastery</button>
        </li>
      })}
    </ul>}
  </div>
}
