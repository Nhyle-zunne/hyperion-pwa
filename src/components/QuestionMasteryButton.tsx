import { useEffect, useState } from 'react'
import { findMasteredQuestionIds, masteryQuestionId, setQuestionMastered, useQuestionMasteryStore } from '../stores/questionMasteryStore'
import type { Question } from '../types/question'

export default function QuestionMasteryButton({ question, free }: { question: Question; free: boolean }) {
  const { owner, ready, records, storageError } = useQuestionMasteryStore()
  const [status, setStatus] = useState<{ question: Question; owner: typeof owner; free: boolean; records: typeof records; mastered: boolean }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const current = status?.question === question && status.owner === owner && status.free === free && status.records === records ? status : undefined
  const mastered = current?.mastered ?? false

  useEffect(() => {
    let cancelled = false
    setError(false)
    if (ready) {
      void findMasteredQuestionIds([question], free).then(ids => {
        if (!cancelled) setStatus({ question, owner, free, records, mastered: ids.has(question.id) })
      }).catch(() => {
        if (!cancelled) setError(true)
      })
    }
    return () => { cancelled = true }
  }, [question, free, ready, owner, records])

  const toggle = async () => {
    if (!ready || busy || owner === undefined || !current) return
    setBusy(true)
    setError(false)
    try {
      const id = await masteryQuestionId(question, free)
      if (!id) throw new Error('Question identity unavailable')
      await setQuestionMastered(owner, question.track, id, !mastered)
      const saved = useQuestionMasteryStore.getState()
      if (saved.owner === owner) setStatus({ question, owner, free, records: saved.records, mastered: !mastered })
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button type="button" className="question-study-action" disabled={!ready || busy || !current} aria-pressed={mastered}
      aria-label="Mastered" title={mastered ? 'Remove mastery' : 'Mark as mastered'} onClick={() => void toggle()}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9.5" fill={mastered ? 'currentColor' : 'none'} />
        <path d="m8 12 2.6 2.6 5.4-5.4" stroke={mastered ? 'var(--bg-card)' : 'currentColor'} />
      </svg>
      <span>MASTERED</span>
    </button>
    {(storageError || error) && <span role="alert" className="question-mastery-error">Mastery could not be saved on this device. Try again.</span>}
  </>
}
