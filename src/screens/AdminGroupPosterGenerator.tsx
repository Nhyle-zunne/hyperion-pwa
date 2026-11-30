import { useEffect, useRef, useState } from 'react'
import { loadGroupPosterDraft, saveGroupPosterDraft, type GroupPosterPhotoChange } from '../lib/groupPosterDraft'
import { downloadPoster } from '../lib/renderPoster'
import { dateMatchesGroupPosterMonth, GROUP_POSTER_HEIGHT, GROUP_POSTER_WIDTH } from '../lib/groupPosterLayout.mjs'
import { POSTER_TRACKS } from '../lib/posterTracks.mjs'
import { loadGroupPosterArtwork, renderGroupPoster, type GroupPosterPasser } from '../lib/renderGroupPoster'

type EditablePasser = GroupPosterPasser & { id: number; photoUrl: string | null }

function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function emptyPasser(id: number): EditablePasser {
  return { id, name: '', trackId: 'oic_nw', date: '', photo: null, photoUrl: null }
}

export default function AdminGroupPosterGenerator({ ownerId }: { ownerId: string }) {
  const [editor, setEditor] = useState(() => ({ month: currentMonth(), passers: [emptyPasser(1)] }))
  const { month, passers } = editor
  const editorRef = useRef(editor)
  const [draftReady, setDraftReady] = useState(false)
  const [draftStatus, setDraftStatus] = useState('')
  const [draftError, setDraftError] = useState('')
  const canSaveRef = useRef(false)
  const mountedRef = useRef(false)
  const saveRevision = useRef(0)
  const pendingPhotos = useRef(new Map<number, GroupPosterPhotoChange>())
  const [artwork, setArtwork] = useState<HTMLImageElement | null>(null)
  const [artworkError, setArtworkError] = useState('')
  const [renderError, setRenderError] = useState('')
  const [photoStatus, setPhotoStatus] = useState<Record<number, string>>({})
  const [busyPhotos, setBusyPhotos] = useState<number[]>([])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const nextIdRef = useRef(2)
  const photoUrlsRef = useRef(new Map<number, string>())
  const photoRequestsRef = useRef(new Map<number, number>())

  useEffect(() => {
    let active = true
    void loadGroupPosterArtwork()
      .then(image => { if (active) setArtwork(image) })
      .catch(error => { if (active) setArtworkError(error instanceof Error ? error.message : 'Could not load artwork.') })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    mountedRef.current = true
    const urls = photoUrlsRef.current
    const requests = photoRequestsRef.current
    const fileUrls = new Set<string>()
    void loadGroupPosterDraft(ownerId).then(async stored => {
      if (!active) return
      if (stored) {
        const restored = await Promise.all(stored.draft.passers.map(async (passer, index): Promise<EditablePasser> => {
          const file = stored.photos[index]
          if (!file) return { ...passer, photo: null, photoUrl: null }
          const photoUrl = URL.createObjectURL(file)
          fileUrls.add(photoUrl)
          const photo = new Image()
          photo.src = photoUrl
          try {
            await photo.decode()
            fileUrls.delete(photoUrl)
            if (active) urls.set(passer.id, photoUrl)
            return { ...passer, photo, photoUrl }
          } catch {
            URL.revokeObjectURL(photoUrl)
            fileUrls.delete(photoUrl)
            return { ...passer, photo: null, photoUrl: null }
          }
        }))
        if (!active) return
        const next = { month: stored.draft.month, passers: restored.length ? restored : [emptyPasser(1)] }
        nextIdRef.current = next.passers.reduce((id, passer) => Math.max(id, passer.id + 1), 2)
        editorRef.current = next
        setEditor(next)
        setDraftStatus('Group draft restored on this device.')
        if (restored.some((passer, index) => stored.photos[index] && !passer.photo)) {
          setDraftError('Some saved portraits could not be opened. Choose those photos again.')
        }
      }
      canSaveRef.current = true
    }).catch(() => {
      if (active) setDraftError('The group draft could not be loaded. Edits won’t be saved until you reopen the editor.')
    }).finally(() => { if (active) setDraftReady(true) })

    return () => {
      active = false
      mountedRef.current = false
      canSaveRef.current = false
      requests.clear()
      urls.forEach(url => URL.revokeObjectURL(url))
      urls.clear()
      fileUrls.forEach(url => URL.revokeObjectURL(url))
    }
  }, [ownerId])

  useEffect(() => {
    if (!draftReady || !artwork || !canvasRef.current) return
    const frame = requestAnimationFrame(() => {
      try {
        renderGroupPoster(canvasRef.current!, artwork, month, passers)
        setRenderError('')
      } catch (error) {
        setRenderError(error instanceof Error ? error.message : 'Unable to draw the group poster.')
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [artwork, draftReady, month, passers])

  function updateDraft(next: typeof editor, photoChange?: GroupPosterPhotoChange) {
    editorRef.current = next
    setEditor(next)
    if (!canSaveRef.current) return

    if (photoChange) pendingPhotos.current.set(photoChange.id, photoChange)
    const photos = [...pendingPhotos.current.values()]
    const revision = ++saveRevision.current
    setDraftStatus('Saving group draft…')
    void saveGroupPosterDraft(ownerId, {
      month: next.month,
      passers: next.passers.map(({ id, name, trackId, date }) => ({ id, name, trackId, date })),
    }, photos).then(() => {
      for (const change of photos) {
        if (pendingPhotos.current.get(change.id) === change) pendingPhotos.current.delete(change.id)
      }
      if (mountedRef.current && revision === saveRevision.current) {
        setDraftError('')
        setDraftStatus('Group draft saved on this device.')
      }
    }).catch(() => {
      if (mountedRef.current && revision === saveRevision.current) {
        setDraftStatus('')
        setDraftError('Could not save the group draft. Free browser storage and make another edit to retry.')
      }
    })
  }

  function updatePasser(id: number, changes: Partial<EditablePasser>, photoChange?: GroupPosterPhotoChange) {
    const current = editorRef.current
    updateDraft({ ...current, passers: current.passers.map(passer =>
      passer.id === id ? { ...passer, ...changes } : passer) }, photoChange)
  }

  function addPasser() {
    const current = editorRef.current
    updateDraft({ ...current, passers: [...current.passers, emptyPasser(nextIdRef.current++)] })
  }

  function movePasser(index: number, delta: number) {
    const current = editorRef.current
    const destination = index + delta
    if (destination < 0 || destination >= current.passers.length) return
    const changed = [...current.passers]
    ;[changed[index], changed[destination]] = [changed[destination], changed[index]]
    updateDraft({ ...current, passers: changed })
  }

  function removePasser(id: number) {
    const current = editorRef.current
    if (current.passers.length === 1) return
    photoRequestsRef.current.delete(id)
    const url = photoUrlsRef.current.get(id)
    if (url) URL.revokeObjectURL(url)
    photoUrlsRef.current.delete(id)
    updateDraft({ ...current, passers: current.passers.filter(passer => passer.id !== id) }, { id, file: null })
    setBusyPhotos(items => items.filter(item => item !== id))
    setPhotoStatus(status => {
      const next = { ...status }
      delete next[id]
      return next
    })
  }

  function handlePhoto(id: number, file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setPhotoStatus(status => ({ ...status, [id]: 'Use a PNG, JPEG or WebP image smaller than 20 MB.' }))
      return
    }

    const request = (photoRequestsRef.current.get(id) || 0) + 1
    photoRequestsRef.current.set(id, request)
    setBusyPhotos(items => items.includes(id) ? items : [...items, id])
    setPhotoStatus(status => ({ ...status, [id]: 'Opening original photo…' }))
    const url = URL.createObjectURL(file)
    const photo = new Image()
    photo.onload = () => {
      if (photoRequestsRef.current.get(id) !== request) {
        URL.revokeObjectURL(url)
        return
      }
      const previous = photoUrlsRef.current.get(id)
      photoUrlsRef.current.set(id, url)
      updatePasser(id, { photo, photoUrl: url }, { id, file })
      if (previous) URL.revokeObjectURL(previous)
      setBusyPhotos(items => items.filter(item => item !== id))
      setPhotoStatus(status => ({ ...status, [id]: 'Original photo ready. No AI face editing is applied.' }))
    }
    photo.onerror = () => {
      URL.revokeObjectURL(url)
      if (photoRequestsRef.current.get(id) !== request) return
      setBusyPhotos(items => items.filter(item => item !== id))
      setPhotoStatus(status => ({ ...status, [id]: 'Could not open this photo. Try another image.' }))
    }
    photo.src = url
  }

  const allComplete = passers.every(passer =>
    passer.name.trim() && passer.photo && dateMatchesGroupPosterMonth(passer.date, month))
  const canDownload = Boolean(artwork && allComplete && busyPhotos.length === 0 && !renderError)

  if (!draftReady) return <p role="status">Loading group draft…</p>

  return <div className="admin-poster__group-grid">
    <div className="admin-poster__fields admin-poster__group-fields">
      <h2>MONTHLY GROUP DETAILS</h2>
      <label htmlFor="group-poster-month">Licensure examination month</label>
      <input id="group-poster-month" type="month" value={month} onChange={event => updateDraft({ ...editorRef.current, month: event.target.value })} />
      <p className="admin-poster__hint">All passers appear in one 4:5 portrait poster. Add a name, track, date and original photo for each person.</p>

      {draftError ? <p className="admin-poster__error" role="alert">{draftError}</p>
        : <p className="admin-poster__hint" role="status">{draftStatus || 'Group drafts are saved on this device.'}</p>}

      <div className="admin-poster__group-list-heading">
        <h2>PASSERS ({passers.length})</h2>
        <button className="btn btn-outline" type="button" onClick={addPasser}>Add passer</button>
      </div>

      {passers.map((passer, index) => <div className="admin-poster__passer" key={passer.id}>
        <div className="admin-poster__passer-heading">
          <h3>Passer {index + 1}</h3>
          <div className="admin-poster__passer-actions">
            <button type="button" className="btn btn-outline" disabled={index === 0}
              aria-label={`Move up passer ${index + 1}`} onClick={() => movePasser(index, -1)}>Move up</button>
            <button type="button" className="btn btn-outline" disabled={index === passers.length - 1}
              aria-label={`Move down passer ${index + 1}`} onClick={() => movePasser(index, 1)}>Move down</button>
            <button type="button" className="btn btn-outline" disabled={passers.length === 1}
              aria-label={`Remove passer ${index + 1}`} onClick={() => removePasser(passer.id)}>Remove passer</button>
          </div>
        </div>

        <div className="admin-poster__passer-fields">
          <div>
            <label htmlFor={`group-passer-name-${passer.id}`}>Full name</label>
            <input id={`group-passer-name-${passer.id}`} value={passer.name} maxLength={120}
              placeholder="e.g. Jeffrey Factor Hubilla" onChange={event => updatePasser(passer.id, { name: event.target.value })} />
          </div>
          <div>
            <label htmlFor={`group-passer-track-${passer.id}`}>Licensure track</label>
            <select id={`group-passer-track-${passer.id}`} value={passer.trackId}
              onChange={event => updatePasser(passer.id, { trackId: event.target.value })}>
              {POSTER_TRACKS.map(track => <option key={track.id} value={track.id}>{track.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`group-passer-date-${passer.id}`}>Examination date</label>
            <input id={`group-passer-date-${passer.id}`} type="date" value={passer.date}
              onChange={event => updatePasser(passer.id, { date: event.target.value })} />
            {passer.date && !dateMatchesGroupPosterMonth(passer.date, month)
              && <small className="admin-poster__error">Choose a valid date in the selected month.</small>}
          </div>
          <div>
            <label htmlFor={`group-passer-photo-${passer.id}`}>Original portrait</label>
            <input id={`group-passer-photo-${passer.id}`} type="file" accept="image/png,image/jpeg,image/webp"
              onChange={event => { const file = event.target.files?.[0]; if (file) handlePhoto(passer.id, file) }} />
          </div>
        </div>
        {passer.photoUrl && <img src={passer.photoUrl} alt={`Original portrait for ${passer.name || `passer ${index + 1}`}`}
          className="admin-poster__passer-thumbnail" />}
        {photoStatus[passer.id] && <p className="admin-poster__hint" role="status">{photoStatus[passer.id]}</p>}
      </div>)}

      <button className="btn btn-outline admin-poster__add-passer" type="button" onClick={addPasser}>Add passer</button>
    </div>

    <aside className="admin-poster__preview admin-poster__group-preview">
      <div className="admin-poster__preview-heading"><h2>GROUP POSTER PREVIEW</h2><span>2400 × 3000 PNG · Facebook 4:5</span></div>
      <canvas ref={canvasRef} width={GROUP_POSTER_WIDTH} height={GROUP_POSTER_HEIGHT}
        className="admin-poster__group-canvas" role="img" aria-label={`Monthly passer poster preview with ${passers.length} people`} />
      {(artworkError || renderError) && <p role="alert" className="admin-poster__error">{artworkError || renderError}</p>}
      {passers.length > 32 && <p className="admin-poster__hint" role="status">
        This month has {passers.length} passers. Everyone is included, but names and portraits appear smaller in Facebook's feed. Viewers can open the full image to zoom in.
      </p>}
      <button type="button" className="btn btn-primary admin-poster__download" disabled={!canDownload}
        onClick={() => { if (canvasRef.current) downloadPoster(canvasRef.current, `${month}-Proud-Passers`) }}>
        DOWNLOAD GROUP POSTER PNG
      </button>
      {!canDownload && !artworkError && <p className="admin-poster__hint" role="status">
        Complete every passer's name, examination date and photo before downloading.
      </p>}
      <p className="admin-poster__hint">Photos are used as uploaded. They stay on this device and no facial features are generated or edited.</p>
    </aside>
  </div>
}
