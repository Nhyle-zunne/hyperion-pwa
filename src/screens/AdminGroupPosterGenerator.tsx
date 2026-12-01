import { useEffect, useRef, useState } from 'react'
import { loadGroupPosterDraft, saveGroupPosterDraft, type GroupPosterPhotoChange } from '../lib/groupPosterDraft'
import { downloadPoster } from '../lib/renderPoster'
import { dateMatchesGroupPosterMonth, GROUP_POSTER_HEIGHT, GROUP_POSTER_WIDTH } from '../lib/groupPosterLayout.mjs'
import type { PortraitFrame } from '../lib/posterAlpha.mjs'
import { removePortraitBackground } from '../lib/posterPortrait'
import { composeUniformPortrait } from '../lib/posterUniform'
import { DEFAULT_HEAD_CUTOUT_INTENSITY } from '../lib/posterUniformRanks.mjs'
import HeadCutoutIntensity from './HeadCutoutIntensity'
import { POSTER_TRACKS } from '../lib/posterTracks.mjs'
import { loadGroupPosterArtwork, renderGroupPoster, type GroupPosterArtwork, type GroupPosterPasser } from '../lib/renderGroupPoster'

type Cutout = { image: HTMLImageElement; frame: PortraitFrame }
type EditablePasser = GroupPosterPasser & {
  id: number; photoName?: string; useOriginal?: boolean; cutoutIntensity?: number; headSizePercent?: number
  xOffsetPercent?: number; yOffsetPercent?: number
  original: HTMLImageElement | null; cutout: Cutout | null
  uniform: HTMLImageElement | null
  renderedCutoutIntensity?: number; renderedHeadSizePercent?: number
  renderedXOffsetPercent?: number; renderedYOffsetPercent?: number
}

async function decodePhoto(blob: Blob) {
  const photo = new Image()
  photo.src = URL.createObjectURL(blob)
  try {
    await photo.decode()
    return photo
  } catch (error) {
    URL.revokeObjectURL(photo.src)
    throw error
  }
}

function currentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function emptyPasser(id: number): EditablePasser {
  return { id, name: '', trackId: 'oic_nw', date: '', photo: null, original: null, cutout: null, uniform: null, xOffsetPercent: 0, yOffsetPercent: 0 }
}

function headAdjustmentsAreRendered(passer: EditablePasser) {
  return passer.cutoutIntensity === passer.renderedCutoutIntensity
    && passer.headSizePercent === passer.renderedHeadSizePercent
    && (passer.xOffsetPercent ?? 0) === passer.renderedXOffsetPercent
    && (passer.yOffsetPercent ?? 0) === passer.renderedYOffsetPercent
}

export default function AdminGroupPosterGenerator({ ownerId }: { ownerId: string }) {
  const [editor, setEditor] = useState(() => ({ month: currentMonth(), passers: [emptyPasser(1)] }))
  const { month, passers } = editor
  const [openPasserId, setOpenPasserId] = useState<number | null>(1)
  const editorRef = useRef(editor)
  const [draftReady, setDraftReady] = useState(false)
  const [draftStatus, setDraftStatus] = useState('')
  const [draftError, setDraftError] = useState('')
  const canSaveRef = useRef(false)
  const mountedRef = useRef(false)
  const saveRevision = useRef(0)
  const pendingPhotos = useRef(new Map<number, GroupPosterPhotoChange>())
  const [artwork, setArtwork] = useState<GroupPosterArtwork | null>(null)
  const [artworkAttempt, setArtworkAttempt] = useState(0)
  const [fontLoaded, setFontLoaded] = useState(false)
  const [artworkError, setArtworkError] = useState('')
  const [renderError, setRenderError] = useState('')
  const [photoStatus, setPhotoStatus] = useState<Record<number, string>>({})
  const [busyPhotos, setBusyPhotos] = useState<{ id: number; opening: boolean }[]>([])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const nextIdRef = useRef(2)
  const originalUrls = useRef(new Map<number, string>())
  const uniformUrls = useRef(new Map<number, string>())
  const photoRequests = useRef(new Map<number, symbol>())

  useEffect(() => {
    let active = true
    void loadGroupPosterArtwork()
      .then(image => { if (active) setArtwork(image) })
      .catch(error => { if (active) setArtworkError(error instanceof Error ? error.message : 'Could not load artwork.') })
    return () => { active = false }
  }, [artworkAttempt])

  useEffect(() => {
    let active = true
    void document.fonts.load('400 135px Allura').then(() => { if (active) setFontLoaded(true) }).catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    mountedRef.current = true
    const originals = originalUrls.current
    const uniforms = uniformUrls.current
    const requests = photoRequests.current
    void loadGroupPosterDraft(ownerId).then(async stored => {
      if (!active) return
      if (stored) {
        const restored = await Promise.all(stored.draft.passers.map(async (passer, index): Promise<EditablePasser> => {
          const blank = { ...emptyPasser(passer.id), ...passer }
          const file = stored.photos[index]
          if (!file) return blank
          try {
            const original = await decodePhoto(file)
            if (!active) {
              URL.revokeObjectURL(original.src)
              return blank
            }
            originals.set(passer.id, original.src)
            return { ...blank, photoName: passer.photoName ?? (file instanceof File ? file.name : undefined),
              original, photo: original }
          } catch {
            return blank
          }
        }))
        if (!active) return
        const next = { month: stored.draft.month, passers: restored.length ? restored : [emptyPasser(1)] }
        nextIdRef.current = next.passers.reduce((id, passer) => Math.max(id, passer.id + 1), 2)
        editorRef.current = next
        setEditor(next)
        setOpenPasserId(next.passers[0].id)
        setDraftStatus('Group draft restored on this device.')
        if (restored.some((passer, index) => stored.photos[index] && !passer.original)) {
          setDraftError('Some saved portraits could not be opened. Choose those photos again.')
        }
        restored.forEach((passer, index) => {
          if (passer.original) void processPortrait(passer.id, stored.photos[index])
        })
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
      for (const urls of [originals, uniforms]) {
        urls.forEach(url => URL.revokeObjectURL(url))
        urls.clear()
      }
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
  }, [artwork, draftReady, fontLoaded, month, passers])

  function updateDraft(next: typeof editor, photoChange?: GroupPosterPhotoChange, persist = true) {
    editorRef.current = next
    setEditor(next)
    if (!persist || !canSaveRef.current) return

    if (photoChange) pendingPhotos.current.set(photoChange.id, photoChange)
    const photos = [...pendingPhotos.current.values()]
    const revision = ++saveRevision.current
    setDraftStatus('Saving group draft…')
    void saveGroupPosterDraft(ownerId, {
      month: next.month,
      passers: next.passers.map(({ id, name, trackId, date, photoName, useOriginal, cutoutIntensity, headSizePercent, xOffsetPercent, yOffsetPercent }) =>
        ({ id, name, trackId, date, photoName, useOriginal, cutoutIntensity, headSizePercent, xOffsetPercent, yOffsetPercent })),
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

  function updatePasser(id: number, changes: Partial<EditablePasser>, photoChange?: GroupPosterPhotoChange, persist = true) {
    const current = editorRef.current
    updateDraft({ ...current, passers: current.passers.map(passer =>
      passer.id === id ? { ...passer, ...changes } : passer) }, photoChange, persist)
  }

  function addPasser() {
    const current = editorRef.current
    const passer = emptyPasser(nextIdRef.current++)
    updateDraft({ ...current, passers: [...current.passers, passer] })
    setOpenPasserId(passer.id)
    requestAnimationFrame(() => document.getElementById(`group-passer-toggle-${passer.id}`)?.focus())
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
    photoRequests.current.delete(id)
    for (const urls of [originalUrls.current, uniformUrls.current]) {
      const url = urls.get(id)
      if (url) URL.revokeObjectURL(url)
      urls.delete(id)
    }
    const index = current.passers.findIndex(passer => passer.id === id)
    const remaining = current.passers.filter(passer => passer.id !== id)
    updateDraft({ ...current, passers: remaining }, { id, file: null })
    if (openPasserId === id) {
      const nextId = remaining[Math.min(index, remaining.length - 1)].id
      setOpenPasserId(nextId)
      requestAnimationFrame(() => document.getElementById(`group-passer-toggle-${nextId}`)?.focus())
    }
    setBusyPhotos(items => items.filter(item => item.id !== id))
    setPhotoStatus(status => {
      const next = { ...status }
      delete next[id]
      return next
    })
  }

  function discardUniform(id: number) {
    const url = uniformUrls.current.get(id)
    if (url) URL.revokeObjectURL(url)
    uniformUrls.current.delete(id)
  }

  async function processPortrait(id: number, file?: Blob, newFile?: File) {
    const request = Symbol()
    photoRequests.current.set(id, request)
    const isCurrent = () => photoRequests.current.get(id) === request
    const getPasser = () => editorRef.current.passers.find(passer => passer.id === id)!
    const report = (message: string) => setPhotoStatus(status => ({ ...status, [id]: message }))
    setBusyPhotos(items => [...items.filter(item => item.id !== id), { id, opening: Boolean(newFile) }])
    report(newFile ? 'Opening portrait…' : file ? 'Preparing the rank uniform…' : 'Updating the uniform portrait…')
    try {
      if (newFile) {
        const original = await decodePhoto(newFile)
        if (!isCurrent()) { URL.revokeObjectURL(original.src); return }
        const previous = originalUrls.current.get(id)
        originalUrls.current.set(id, original.src)
        discardUniform(id)
        updatePasser(id, {
          original, photo: original, cutout: null, uniform: null, photoName: newFile.name, useOriginal: false, cutoutIntensity: DEFAULT_HEAD_CUTOUT_INTENSITY, headSizePercent: 100, xOffsetPercent: 0, yOffsetPercent: 0,
        }, { id, file: newFile })
        if (previous) URL.revokeObjectURL(previous)
        // Show and save the selected source before loading the model or fitting clothing.
        report('Photo selected. Preparing the rank uniform…')
        setBusyPhotos(items => items.map(item => item.id === id ? { id, opening: false } : item))
        file = newFile
      }

      let cutout = getPasser().cutout
      if (file) {
        // Paint the original photo and progress before starting synchronous inference.
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        if (!isCurrent()) return
        const { blob, frame } = await removePortraitBackground(file)
        if (!isCurrent()) return
        const image = await decodePhoto(blob)
        URL.revokeObjectURL(image.src)
        if (!isCurrent()) return
        cutout = { image, frame }
        updatePasser(id, { cutout }, undefined, false)
      }
      if (!cutout) return

      // Keep the latest rank and head adjustments on the same segmented portrait.
      while (isCurrent()) {
        const { trackId, cutoutIntensity, headSizePercent, xOffsetPercent, yOffsetPercent } = getPasser()
        const { blob } = await composeUniformPortrait(cutout.image, cutout.frame, trackId, cutoutIntensity, headSizePercent,
          xOffsetPercent ?? 0, yOffsetPercent ?? 0)
        if (!isCurrent()) return
        const uniform = await decodePhoto(blob)
        const passer = getPasser()
        if (!isCurrent() || passer.trackId !== trackId || passer.cutoutIntensity !== cutoutIntensity
          || passer.headSizePercent !== headSizePercent || passer.xOffsetPercent !== xOffsetPercent
          || passer.yOffsetPercent !== yOffsetPercent) {
          URL.revokeObjectURL(uniform.src)
          continue
        }
        discardUniform(id)
        uniformUrls.current.set(id, uniform.src)
        updatePasser(id, { uniform, renderedCutoutIntensity: cutoutIntensity, renderedHeadSizePercent: headSizePercent,
          renderedXOffsetPercent: xOffsetPercent ?? 0, renderedYOffsetPercent: yOffsetPercent ?? 0,
          photo: passer.useOriginal ? passer.original : uniform }, undefined, false)
        report('Uniform and shoulder boards ready.')
        return
      }
    } catch {
      if (isCurrent()) {
        const passer = getPasser()
        if (passer.uniform && !headAdjustmentsAreRendered(passer)) {
          report('Could not apply the head adjustment. Adjust it again or switch to the original photo before downloading.')
        } else {
          report(passer.original
            ? 'Automatic uniform is unavailable. The selected portrait is still available.'
            : 'Could not open the selected portrait. Try a PNG, JPEG or WebP image.')
        }
      }
    } finally {
      if (isCurrent()) {
        photoRequests.current.delete(id)
        setBusyPhotos(items => items.filter(item => item.id !== id))
      }
    }
  }

  function changeTrack(passer: EditablePasser, trackId: string) {
    discardUniform(passer.id)
    updatePasser(passer.id, { trackId, uniform: null, photo: passer.original })
    if (passer.cutout && !photoRequests.current.has(passer.id)) void processPortrait(passer.id)
  }

  function changeHeadAdjustment(passer: EditablePasser, change: Pick<EditablePasser, 'cutoutIntensity' | 'headSizePercent' | 'xOffsetPercent' | 'yOffsetPercent'>) {
    updatePasser(passer.id, change)
    if (!photoRequests.current.has(passer.id)) void processPortrait(passer.id)
  }

  function handlePhoto(id: number, file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setPhotoStatus(status => ({ ...status, [id]: 'Use a PNG, JPEG or WebP image smaller than 20 MB.' }))
      return
    }
    void processPortrait(id, undefined, file)
  }

  const allComplete = passers.every(passer =>
    passer.name.trim() && passer.photo && dateMatchesGroupPosterMonth(passer.date, month))
  const cutoutsReady = passers.every(passer =>
    passer.useOriginal || !passer.uniform || headAdjustmentsAreRendered(passer))
  const processingBlocksDownload = busyPhotos.some(job =>
    job.opening || !passers.find(passer => passer.id === job.id)?.useOriginal)
  const canDownload = Boolean(artwork && allComplete && cutoutsReady && !processingBlocksDownload && !renderError)

  function exportPoster() {
    const canvas = canvasRef.current
    if (!artwork || !canvas || !canDownload) return
    try {
      renderGroupPoster(canvas, artwork, month, passers)
      downloadPoster(canvas, `${month}-Proud-Passers`)
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : 'Unable to draw the group poster.')
    }
  }

  if (!draftReady) return <p role="status">Loading group draft…</p>

  return <div className="admin-poster__group-grid">
    <div className="admin-poster__fields admin-poster__group-fields">
      <h2>MONTHLY GROUP DETAILS</h2>
      <label htmlFor="group-poster-month">Licensure examination month</label>
      <input id="group-poster-month" type="month" value={month} onChange={event => updateDraft({ ...editorRef.current, month: event.target.value })} />
      <p className="admin-poster__hint">Add a name, track, date and square portrait for each passer. The selected track sets their uniform and shoulder boards.</p>

      {draftError ? <p className="admin-poster__error" role="alert">{draftError}</p>
        : <p className="admin-poster__hint" role="status">{draftStatus || 'Group drafts are saved on this device.'}</p>}

      <div className="admin-poster__group-list-heading">
        <h2>PASSERS ({passers.length})</h2>
        <button className="btn btn-outline" type="button" onClick={addPasser}>Add passer</button>
      </div>

      {passers.map((passer, index) => <div className="admin-poster__passer" key={passer.id}>
        <h3 className="admin-poster__passer-heading">
          <button type="button" id={`group-passer-toggle-${passer.id}`} aria-expanded={openPasserId === passer.id} aria-controls={`group-passer-panel-${passer.id}`}
            onClick={() => setOpenPasserId(openId => openId === passer.id ? null : passer.id)}>
            <span>Passer {index + 1}{passer.name.trim() && ` · ${passer.name.trim()}`}</span>
            <span aria-hidden="true">{openPasserId === passer.id ? '−' : '+'}</span>
          </button>
        </h3>
        <div className="admin-poster__passer-panel" id={`group-passer-panel-${passer.id}`} hidden={openPasserId !== passer.id}>
          <div className="admin-poster__passer-actions">
            <button type="button" className="btn btn-outline" disabled={index === 0}
              aria-label={`Move up passer ${index + 1}`} onClick={() => movePasser(index, -1)}>Move up</button>
            <button type="button" className="btn btn-outline" disabled={index === passers.length - 1}
              aria-label={`Move down passer ${index + 1}`} onClick={() => movePasser(index, 1)}>Move down</button>
            <button type="button" className="btn btn-outline" disabled={passers.length === 1}
              aria-label={`Remove passer ${index + 1}`} onClick={() => removePasser(passer.id)}>Remove passer</button>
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
                onChange={event => changeTrack(passer, event.target.value)}>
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
                onClick={event => { event.currentTarget.value = '' }}
                onChange={event => { const file = event.target.files?.[0]; if (file) handlePhoto(passer.id, file) }} />
              {passer.photoName && <small className="admin-poster__hint">Selected photo: {passer.photoName}</small>}
            </div>
          </div>
          {passer.original && <label className="admin-poster__checkbox"><input type="checkbox" checked={Boolean(passer.useOriginal)}
            onChange={event => updatePasser(passer.id, { useOriginal: event.target.checked,
              photo: event.target.checked ? passer.original : passer.uniform ?? passer.original })} />Use original photo (without uniform)</label>}
          {passer.uniform && !passer.useOriginal && <>
            <div className="admin-poster__sliders">
              <label htmlFor={`group-passer-head-size-${passer.id}`}>Head size <output aria-hidden="true">{passer.headSizePercent ?? 100}%</output></label>
              <input id={`group-passer-head-size-${passer.id}`} type="range" min="70" max="140" step="1" value={passer.headSizePercent ?? 100}
                onChange={event => changeHeadAdjustment(passer, { headSizePercent: Number(event.target.value) })} />
              <label htmlFor={`group-passer-head-x-${passer.id}`}>Move head horizontally <output>{(passer.xOffsetPercent ?? 0) > 0 ? '+' : ''}{passer.xOffsetPercent ?? 0}%</output></label>
              <input id={`group-passer-head-x-${passer.id}`} type="range" min="-2" max="2" step="1" value={passer.xOffsetPercent ?? 0}
                onChange={event => changeHeadAdjustment(passer, { xOffsetPercent: Number(event.target.value) })} />
              <label htmlFor={`group-passer-head-y-${passer.id}`}>Move head vertically <output>{(passer.yOffsetPercent ?? 0) > 0 ? '+' : ''}{passer.yOffsetPercent ?? 0}%</output></label>
              <input id={`group-passer-head-y-${passer.id}`} type="range" min="-2" max="1" step="1" value={passer.yOffsetPercent ?? 0}
                onChange={event => changeHeadAdjustment(passer, { yOffsetPercent: Number(event.target.value) })} />
              <button type="button" className="btn btn-outline" onClick={() => changeHeadAdjustment(passer,
                { headSizePercent: 100, xOffsetPercent: 0, yOffsetPercent: 0 })}>RESET HEAD POSITION</button>
            </div>
            <HeadCutoutIntensity id={`group-passer-cutout-${passer.id}`}
              value={passer.cutoutIntensity ?? DEFAULT_HEAD_CUTOUT_INTENSITY}
              onChange={value => changeHeadAdjustment(passer, { cutoutIntensity: value })} />
          </>}
          {passer.photo && <img src={passer.photo.src} alt={`Portrait for ${passer.name || `passer ${index + 1}`}`}
            className="admin-poster__passer-thumbnail" />}
          {photoStatus[passer.id] && <p className="admin-poster__hint" role="status">{photoStatus[passer.id]}</p>}
        </div>
      </div>)}

      <button className="btn btn-outline admin-poster__add-passer" type="button" onClick={addPasser}>Add passer</button>
    </div>

    <aside className="admin-poster__preview admin-poster__group-preview">
      <div className="admin-poster__preview-heading"><h2>GROUP POSTER PREVIEW</h2><span>2400 × 3600 PNG · 2:3</span></div>
      <canvas ref={canvasRef} width={GROUP_POSTER_WIDTH} height={GROUP_POSTER_HEIGHT}
        className="admin-poster__group-canvas" role="img" aria-label={`Monthly passer poster preview with ${passers.length} people`} />
      {!artwork && !artworkError && <p className="admin-poster__hint" role="status">Loading group poster artwork…</p>}
      {(artworkError || renderError) && <p role="alert" className="admin-poster__error">{artworkError || renderError}</p>}
      {artworkError && <button className="btn btn-outline" type="button" onClick={() => {
        setArtworkError('')
        setArtworkAttempt(attempt => attempt + 1)
      }}>Retry loading artwork</button>}
      {passers.length > 32 && <p className="admin-poster__hint" role="status">
        This month has {passers.length} passers. Everyone is included, but names and portraits appear smaller in Facebook's feed. Viewers can open the full image to zoom in.
      </p>}
      <button type="button" className="btn btn-primary admin-poster__download" disabled={!canDownload}
        onClick={exportPoster}>
        DOWNLOAD GROUP POSTER PNG
      </button>
      {!allComplete && !artworkError && <p className="admin-poster__hint" role="status">
        Complete every passer's name, examination date and photo before downloading.
      </p>}
      <p className="admin-poster__hint">Uniform processing runs on this device and preserves the uploaded face.</p>
    </aside>
  </div>
}
