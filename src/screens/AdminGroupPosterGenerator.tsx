import { useEffect, useRef, useState } from 'react'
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

export default function AdminGroupPosterGenerator() {
  const [month, setMonth] = useState(currentMonth)
  const [passers, setPassers] = useState<EditablePasser[]>([emptyPasser(1)])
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
    const urls = photoUrlsRef.current
    const requests = photoRequestsRef.current
    return () => {
      requests.clear()
      urls.forEach(url => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  useEffect(() => {
    if (!artwork || !canvasRef.current) return
    const frame = requestAnimationFrame(() => {
      try {
        renderGroupPoster(canvasRef.current!, artwork, month, passers)
        setRenderError('')
      } catch (error) {
        setRenderError(error instanceof Error ? error.message : 'Unable to draw the group poster.')
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [artwork, month, passers])

  function updatePasser(id: number, changes: Partial<EditablePasser>) {
    setPassers(items => items.map(passer => passer.id === id ? { ...passer, ...changes } : passer))
  }

  function addPasser() {
    const id = nextIdRef.current++
    setPassers(items => [...items, emptyPasser(id)])
  }

  function movePasser(index: number, delta: number) {
    setPassers(items => {
      const destination = index + delta
      if (destination < 0 || destination >= items.length) return items
      const changed = [...items]
      ;[changed[index], changed[destination]] = [changed[destination], changed[index]]
      return changed
    })
  }

  function removePasser(id: number) {
    if (passers.length === 1) return
    photoRequestsRef.current.delete(id)
    const url = photoUrlsRef.current.get(id)
    if (url) URL.revokeObjectURL(url)
    photoUrlsRef.current.delete(id)
    setPassers(items => items.filter(passer => passer.id !== id))
    setBusyPhotos(items => items.filter(item => item !== id))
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
      updatePasser(id, { photo, photoUrl: url })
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

  return <div className="admin-poster__group-grid">
    <div className="admin-poster__fields admin-poster__group-fields">
      <h2>MONTHLY GROUP DETAILS</h2>
      <label htmlFor="group-poster-month">Licensure examination month</label>
      <input id="group-poster-month" type="month" value={month} onChange={event => setMonth(event.target.value)} />
      <p className="admin-poster__hint">All passers appear in one 4:5 portrait poster. Add a name, track, date and original photo for each person.</p>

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
