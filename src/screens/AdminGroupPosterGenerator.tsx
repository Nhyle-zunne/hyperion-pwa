import { useEffect, useRef, useState } from 'react'
import { downloadPoster } from '../lib/renderPoster'
import { dateMatchesGroupPosterMonth, GROUP_POSTER_HEIGHT, GROUP_POSTER_WIDTH } from '../lib/groupPosterLayout.mjs'
import { POSTER_TRACKS } from '../lib/posterTracks.mjs'
import type { PortraitFrame } from '../lib/posterAlpha.mjs'
import { removePortraitBackground } from '../lib/posterPortrait'
import { composeUniformPortrait } from '../lib/posterUniform'
import { loadGroupPosterArtwork, renderGroupPoster, type GroupPosterPasser } from '../lib/renderGroupPoster'

type EditablePasser = GroupPosterPasser & {
  id: number; photoUrl: string | null; originalPhoto: HTMLImageElement | null
  cutoutPhoto: { image: HTMLImageElement; frame: PortraitFrame } | null
  uniformPhoto: HTMLImageElement | null; useOriginal: boolean
}

function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function emptyPasser(id: number): EditablePasser {
  return { id, name: '', trackId: 'oic_nw', date: '', photo: null, photoUrl: null,
    originalPhoto: null, cutoutPhoto: null, uniformPhoto: null, useOriginal: false }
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
  const photoUrlsRef = useRef(new Map<number, string[]>())
  const photoRequestsRef = useRef(new Map<number, number>())
  const passersRef = useRef(passers)
  passersRef.current = passers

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
      urls.forEach(items => items.forEach(url => URL.revokeObjectURL(url)))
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
    const urls = photoUrlsRef.current.get(id)
    urls?.forEach(url => URL.revokeObjectURL(url))
    photoUrlsRef.current.delete(id)
    setPassers(items => items.filter(passer => passer.id !== id))
    setBusyPhotos(items => items.filter(item => item !== id))
  }

  async function loadImage(blob: Blob) {
    const url = URL.createObjectURL(blob)
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const photo = new Image()
        photo.onload = () => resolve(photo)
        photo.onerror = () => reject(new Error('Could not open the selected photo.'))
        photo.src = url
      })
      return { image, url }
    } catch (error) {
      URL.revokeObjectURL(url)
      throw error
    }
  }

  function setPasserPhoto(id: number, changes: Partial<EditablePasser>, urls: string[]) {
    photoUrlsRef.current.get(id)?.forEach(url => URL.revokeObjectURL(url))
    photoUrlsRef.current.set(id, [...urls])
    updatePasser(id, changes)
  }

  async function changeTrack(id: number, trackId: string) {
    updatePasser(id, { trackId })
    const passer = passersRef.current.find(item => item.id === id)
    if (!passer?.cutoutPhoto) return
    const request = (photoRequestsRef.current.get(id) || 0) + 1
    photoRequestsRef.current.set(id, request)
    setBusyPhotos(items => items.includes(id) ? items : [...items, id])
    setPhotoStatus(status => ({ ...status, [id]: 'Updating shoulder boards for the selected rank…' }))
    try {
      const { blob } = await composeUniformPortrait(passer.cutoutPhoto.image, passer.cutoutPhoto.frame, trackId)
      const { image, url } = await loadImage(blob)
      if (photoRequestsRef.current.get(id) !== request) { URL.revokeObjectURL(url); return }
      const urls = photoUrlsRef.current.get(id)
      if (urls) {
        if (urls[2]) URL.revokeObjectURL(urls[2])
        urls[2] = url
      }
      const latest = passersRef.current.find(item => item.id === id)
      updatePasser(id, { uniformPhoto: image, photo: latest?.useOriginal ? latest.originalPhoto : image,
        photoUrl: latest?.useOriginal ? urls?.[0] || null : url })
      setPhotoStatus(status => ({ ...status, [id]: 'Uniform updated for the new rank.' }))
    } catch (error) {
      if (photoRequestsRef.current.get(id) === request) setPhotoStatus(status => ({ ...status,
        [id]: error instanceof Error ? error.message : 'Could not update the uniform.' }))
    } finally {
      if (photoRequestsRef.current.get(id) === request) setBusyPhotos(items => items.filter(item => item !== id))
    }
  }

  async function handlePhoto(id: number, file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setPhotoStatus(status => ({ ...status, [id]: 'Use a PNG, JPEG or WebP image smaller than 20 MB.' }))
      return
    }

    const request = (photoRequestsRef.current.get(id) || 0) + 1
    photoRequestsRef.current.set(id, request)
    setBusyPhotos(items => items.includes(id) ? items : [...items, id])
    setPhotoStatus(status => ({ ...status, [id]: 'Removing background and preparing the rank uniform locally…' }))
    const urls: string[] = []
    let original: HTMLImageElement | null = null
    try {
      const source = await loadImage(file)
      original = source.image
      urls.push(source.url)
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const { blob, frame } = await removePortraitBackground(file)
      const cutout = await loadImage(blob)
      urls.push(cutout.url)
      let currentTrack = passersRef.current.find(item => item.id === id)?.trackId || 'oic_nw'
      let merged = await composeUniformPortrait(cutout.image, frame, currentTrack)
      // A rank can change while a large uploaded image is being segmented.
      const updatedTrack = passersRef.current.find(item => item.id === id)?.trackId || 'oic_nw'
      if (updatedTrack !== currentTrack) {
        currentTrack = updatedTrack
        merged = await composeUniformPortrait(cutout.image, frame, currentTrack)
      }
      const uniform = await loadImage(merged.blob)
      urls.push(uniform.url)
      if (photoRequestsRef.current.get(id) !== request) return
      setPasserPhoto(id, { originalPhoto: original, cutoutPhoto: { image: cutout.image, frame },
        uniformPhoto: uniform.image, useOriginal: false, photo: uniform.image, photoUrl: uniform.url }, urls)
      setPhotoStatus(status => ({ ...status, [id]: 'Uniform and rank boards ready. Face is preserved from the uploaded image.' }))
      urls.length = 0
    } catch (error) {
      if (photoRequestsRef.current.get(id) !== request) return
      if (original) {
        setPasserPhoto(id, { originalPhoto: original, cutoutPhoto: null, uniformPhoto: null,
          photo: original, photoUrl: urls[0], useOriginal: true }, [urls[0]])
        urls.shift()
      }
      setPhotoStatus(status => ({ ...status, [id]: `${error instanceof Error ? error.message : 'Uniform processing failed.'} ${original ? 'Original photo is available.' : 'Try another image.'}` }))
    } finally {
      urls.forEach(url => URL.revokeObjectURL(url))
      if (photoRequestsRef.current.get(id) === request) setBusyPhotos(items => items.filter(item => item !== id))
    }
  }

  const allComplete = passers.every(passer =>
    passer.name.trim() && passer.photo && dateMatchesGroupPosterMonth(passer.date, month))
  const canDownload = Boolean(artwork && allComplete && busyPhotos.length === 0 && !renderError)

  return <div className="admin-poster__group-grid">
    <div className="admin-poster__fields admin-poster__group-fields">
      <h2>MONTHLY GROUP DETAILS</h2>
      <label htmlFor="group-poster-month">Licensure examination month</label>
      <input id="group-poster-month" type="month" value={month} onChange={event => setMonth(event.target.value)} />
      <p className="admin-poster__hint">All passers appear in one 4:5 poster. Upload each portrait to remove its background and fit the selected rank uniform automatically.</p>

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
              onChange={event => { void changeTrack(passer.id, event.target.value) }}>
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
            <label htmlFor={`group-passer-photo-${passer.id}`}>Upload portrait</label>
            <input id={`group-passer-photo-${passer.id}`} type="file" accept="image/png,image/jpeg,image/webp"
              onChange={event => { const file = event.target.files?.[0]; if (file) void handlePhoto(passer.id, file) }} />
          </div>
        </div>
        {passer.uniformPhoto && <label className="admin-poster__checkbox"><input type="checkbox" checked={passer.useOriginal}
          onChange={event => updatePasser(passer.id, {
            useOriginal: event.target.checked,
            photo: event.target.checked ? passer.originalPhoto : passer.uniformPhoto,
            photoUrl: event.target.checked ? photoUrlsRef.current.get(passer.id)?.[0] || null : photoUrlsRef.current.get(passer.id)?.[2] || null,
          })} />Use original photo (without uniform)</label>}
        {passer.photoUrl && <img src={passer.photoUrl} alt={`Portrait for ${passer.name || `passer ${index + 1}`}`}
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
      <p className="admin-poster__hint">Background removal and rank uniforms run on this device. Original faces are kept; no facial features are generated or edited. Frontal portraits give the best fit.</p>
    </aside>
  </div>
}
