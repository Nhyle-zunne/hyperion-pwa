import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import AdminNavigation from '../components/AdminNavigation'
import { useOfflineAdminAccess, useOnlineStatus } from '../hooks/useOfflineAdminAccess'
import { usePosterPortraitGestures } from '../hooks/usePosterPortraitGestures'
import { useAdminCheckoutAccess } from '../hooks/useAdminCheckoutAccess'
import { supabase } from '../lib/supabase'
import { POSTER_TRACKS, formatPosterDate, fullPosterName } from '../lib/posterTracks.mjs'
import { createPosterCaption, POSTER_CAPTION_STYLES } from '../lib/posterCaptions.mjs'
import type { PortraitFrame } from '../lib/posterAlpha.mjs'
import { preparePortraitAssets, removePortraitBackground } from '../lib/posterPortrait'
import { composeUniformPortrait } from '../lib/posterUniform'
import { DEFAULT_HEAD_CUTOUT_INTENSITY } from '../lib/posterUniformRanks.mjs'
import { downloadPoster, loadPosterArtwork, renderPoster, type PosterArtwork } from '../lib/renderPoster'
import AdminGroupPosterGenerator from './AdminGroupPosterGenerator'
import HeadCutoutIntensity from './HeadCutoutIntensity'
import './AdminPosterGeneratorScreen.css'

type Portrait = { image: HTMLImageElement; frame: PortraitFrame }

const DEFAULT_POSITION = { scalePercent: 100, xOffsetPercent: 0, yOffsetPercent: 0 }
const HEAD_MOVE_LIMITS = { x: 2, y: 2, yMax: 1 }
const PHOTO_MOVE_LIMITS = { x: 16, y: 13 }

function localDate() {
  const date = new Date()
  const number = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${number(date.getMonth() + 1)}-${number(date.getDate())}`
}

export default function AdminPosterGeneratorScreen() {
  const [userId, setUserId] = useState<string | undefined>()
  const [authReady, setAuthReady] = useState(false)
  const online = useOnlineStatus()
  const onlineAccess = useAdminCheckoutAccess(online ? userId : undefined)
  const offlineAccess = useOfflineAdminAccess(true, userId)
  const access = online ? onlineAccess : offlineAccess
  const [offlineAssetsReady, setOfflineAssetsReady] = useState<boolean | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const mode = searchParams.get('mode') === 'group' ? 'group' : 'individual'
  const checking = (online && !authReady) || !access.checked
  const verifiedOwner = online ? userId : offlineAccess.ownerId
  const lastVerifiedOwner = useRef<string | undefined>(undefined)
  const retainDuringCheck = checking && lastVerifiedOwner.current !== undefined
    && (online ? userId === lastVerifiedOwner.current : !userId || userId === lastVerifiedOwner.current)
  const groupPosterOwner = retainDuringCheck ? lastVerifiedOwner.current : verifiedOwner

  useEffect(() => {
    if (!checking) lastVerifiedOwner.current = access.allowed ? verifiedOwner : undefined
  }, [access.allowed, checking, verifiedOwner])

  function setMode(nextMode: 'individual' | 'group') {
    const params = new URLSearchParams(searchParams)
    if (nextMode === 'group') params.set('mode', 'group')
    else params.delete('mode')
    setSearchParams(params, { replace: true })
  }

  const [trackId, setTrackId] = useState(POSTER_TRACKS[0].id)
  const track = POSTER_TRACKS.find(option => option.id === trackId) || POSTER_TRACKS[0]
  const [name, setName] = useState('')
  const [date, setDate] = useState(localDate)
  const [school, setSchool] = useState('')
  const [company, setCompany] = useState('')
  const [captionStyle, setCaptionStyle] = useState(0)
  const [captionStatus, setCaptionStatus] = useState<{ caption: string; message: string } | null>(null)
  const caption = createPosterCaption(trackId, captionStyle, { name, date, school, company })
  const captionRef = useRef<HTMLTextAreaElement>(null)
  const [artwork, setArtwork] = useState<PosterArtwork | null>(null)
  const [originalPhoto, setOriginalPhoto] = useState<HTMLImageElement | null>(null)
  const [cutoutPhoto, setCutoutPhoto] = useState<Portrait | null>(null)
  const [cutoutIntensity, setCutoutIntensity] = useState(DEFAULT_HEAD_CUTOUT_INTENSITY)
  const [uniformResult, setUniformResult] = useState<{
    source: Portrait; trackId: string; intensity: number; frame?: PortraitFrame; body?: HTMLImageElement; head?: HTMLImageElement
  } | null>(null)
  const [photoName, setPhotoName] = useState('')
  const [useUniform, setUseUniform] = useState(true)
  const [useOriginal, setUseOriginal] = useState(false)
  const [photoStatus, setPhotoStatus] = useState('Upload a candidate portrait to remove its background automatically.')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [renderError, setRenderError] = useState('')
  const [photoPosition, setPhotoPosition] = useState(DEFAULT_POSITION)
  const [headPosition, setHeadPosition] = useState(DEFAULT_POSITION)
  const uniformPhoto = uniformResult?.source === cutoutPhoto && uniformResult?.trackId === trackId ? uniformResult : null
  const uniformActive = Boolean(!useOriginal && useUniform && uniformPhoto?.body && uniformPhoto.head)
  const position = uniformActive ? headPosition : photoPosition
  const setPosition = uniformActive ? setHeadPosition : setPhotoPosition
  const { scalePercent, xOffsetPercent, yOffsetPercent } = position
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const portraitLayerRef = useRef<HTMLCanvasElement | null>(null)
  const photoRequestRef = useRef(0)

  useEffect(() => {
    if (!supabase || !online) {
      setAuthReady(!supabase)
      return
    }
    setAuthReady(false)
    let active = true
    let receivedAuthEvent = false
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedAuthEvent = true
      if (active) { setUserId(session?.user.id); setAuthReady(true) }
    })
    void supabase.auth.getUser()
      .then(({ data }) => { if (active && !receivedAuthEvent) setUserId(data.user?.id) })
      .catch(() => { if (active && !receivedAuthEvent) setUserId(undefined) })
      .finally(() => { if (active && !receivedAuthEvent) setAuthReady(true) })
    return () => { active = false; subscription.unsubscribe() }
  }, [online])

  useEffect(() => {
    if (!access.allowed) return
    let active = true
    void loadPosterArtwork()
      .then(image => { if (active) setArtwork(image) })
      .catch(error => { if (active) setRenderError(error instanceof Error ? error.message : 'Artwork unavailable.') })
    return () => { active = false }
  }, [access.allowed])

  useEffect(() => {
    if (!access.allowed) return
    let active = true
    void preparePortraitAssets(online)
      .then(ready => { if (active) setOfflineAssetsReady(ready) })
      .catch(() => { if (active) setOfflineAssetsReady(false) })
    return () => { active = false }
  }, [access.allowed, online])

  useEffect(() => () => {
    photoRequestRef.current++
  }, [])

  useEffect(() => {
    if (!cutoutPhoto) return
    let active = true
    setPhotoStatus('Background removed. Fitting the rank uniform and shoulder boards…')
    async function updateUniform(source: Portrait) {
      const prepared = await composeUniformPortrait(source.image, source.frame, trackId, cutoutIntensity)
      const [body, head] = await Promise.all([loadPhoto(prepared.bodyBlob), loadPhoto(prepared.headBlob)])
      if (!active) return
      setUniformResult({ source, trackId, intensity: cutoutIntensity, body, head, frame: prepared.frame })
      setPhotoStatus('Dress uniform ready. Adjust the head separately from the uniform, or use the original photo.')
    }
    const timer = window.setTimeout(() => {
      void updateUniform(cutoutPhoto).catch(error => {
        if (!active) return
        setUniformResult({ source: cutoutPhoto, trackId, intensity: cutoutIntensity })
        setPhotoStatus(error instanceof Error ? `${error.message} Background-removed photo is available.` : 'Uniform unavailable. Use the background-removed photo.')
      })
    }, 100)
    return () => { active = false; window.clearTimeout(timer) }
  }, [cutoutPhoto, trackId, cutoutIntensity])

  const uniformBusy = Boolean(cutoutPhoto && uniformPhoto?.intensity !== cutoutIntensity)
  const portrait = useOriginal ? originalPhoto : (uniformActive ? uniformPhoto?.body : null) || cutoutPhoto?.image || originalPhoto
  const portraitFrame = useOriginal ? undefined : (uniformActive ? uniformPhoto?.frame : null) || cutoutPhoto?.frame
  const uniformHead = uniformActive ? uniformPhoto?.head : null
  const gestures = usePosterPortraitGestures(canvasRef, portraitLayerRef,
    Boolean(access.allowed && artwork && portrait && !photoBusy && !uniformBusy && !renderError),
    position, setPosition, uniformActive ? HEAD_MOVE_LIMITS : PHOTO_MOVE_LIMITS)
  useEffect(() => {
    if (!artwork || !canvasRef.current || !access.allowed) return
    try {
      portraitLayerRef.current = renderPoster(canvasRef.current, artwork, { track, name, date, school, company, portrait, portraitFrame, uniformHead, ...position }) ?? null
      setRenderError('')
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : 'Could not render the poster.')
    }
  }, [artwork, access.allowed, track, name, date, school, company, portrait, portraitFrame, uniformHead, position])

  async function loadPhoto(blob: Blob) {
    const image = new Image()
    const url = URL.createObjectURL(blob)
    try {
      image.src = url
      await image.decode()
      return image
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  function resetPhotoPosition() {
    setPosition(DEFAULT_POSITION)
  }

  async function handlePhoto(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024) {
      setPhotoStatus('Use a PNG, JPEG or WebP photo smaller than 20 MB.')
      return
    }
    const request = ++photoRequestRef.current
    gestures.select(false)
    setPhotoBusy(true)
    setPhotoStatus('Opening portrait…')
    let opened = false
    try {
      const original = await loadPhoto(file)
      if (request !== photoRequestRef.current) return
      opened = true
      setPhotoPosition(DEFAULT_POSITION)
      setHeadPosition(DEFAULT_POSITION)
      setCutoutIntensity(DEFAULT_HEAD_CUTOUT_INTENSITY)
      setOriginalPhoto(original)
      setPhotoName(file.name)
      setCutoutPhoto(null)
      setUniformResult(null)
      setUseUniform(true)
      setUseOriginal(false)
      setPhotoStatus('Photo selected. Preparing the rank uniform…')
      // Yield one frame so the processing state can be painted before inference starts.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const { blob, frame } = await removePortraitBackground(file)
      if (request !== photoRequestRef.current) return
      const cutout = await loadPhoto(blob)
      if (request !== photoRequestRef.current) return
      setCutoutPhoto({ image: cutout, frame })
      setPhotoStatus('Background removed. Preparing the rank uniform…')
    } catch {
      if (request === photoRequestRef.current) setPhotoStatus(opened
        ? 'Automatic uniform is unavailable. The selected portrait is still available.'
        : 'Could not open the selected portrait. Try a PNG, JPEG or WebP image.')
    } finally {
      if (request === photoRequestRef.current) setPhotoBusy(false)
    }
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption)
      setCaptionStatus({ caption, message: 'Caption copied.' })
    } catch {
      captionRef.current?.focus({ preventScroll: true })
      captionRef.current?.select()
      setCaptionStatus({ caption, message: 'Use your device’s copy command to copy the selected caption.' })
    }
  }

  const canDownload = Boolean(access.allowed && artwork && name.trim() && school.trim() && formatPosterDate(date) && portrait && !photoBusy && !uniformBusy && !renderError)

  if (checking && !retainDuringCheck) return <section className="screen admin-poster"><p role="status">Checking administrator access...</p></section>
  if (!checking && !access.allowed) return <section className="screen admin-poster"><AdminNavigation /><h1>Poster Generator</h1><p role="alert">{online ? 'Administrator access is required to use this tool.' : 'Reconnect to verify admin access for this device.'}</p></section>

  return <section className="screen admin-poster">
    {checking && <p role="status">Checking administrator access...</p>}
    {/* A foreground recheck can start as the system file picker closes. Keep its input mounted. */}
    <div hidden={checking}>
    <AdminNavigation />
    <header className="admin-poster__heading">
      <h1>POSTER GENERATOR</h1>
      <p>Create a Hyperion congratulatory poster for one passer or a full month of passers. Photos are processed in this browser.</p>
      <p className="admin-poster__hint" role="status">
        {offlineAssetsReady && offlineAccess.allowed
          ? 'Ready to use offline on this device.'
          : !online ? 'Reconnect to finish preparing automatic background removal.'
          : offlineAssetsReady === false ? 'Offline setup could not finish. Reopen this page to retry.'
          : 'Preparing offline access on this device…'}
      </p>
    </header>

    <div className="admin-poster__mode-tabs" role="tablist" aria-label="Poster type" onKeyDown={event => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      event.preventDefault()
      const nextMode = mode === 'individual' ? 'group' : 'individual'
      setMode(nextMode)
      document.getElementById(`poster-${nextMode}-tab`)?.focus()
    }}>
      <button type="button" role="tab" className="admin-poster__mode-tab" aria-selected={mode === 'individual'}
        tabIndex={mode === 'individual' ? 0 : -1}
        aria-controls="poster-individual-panel" id="poster-individual-tab" onClick={() => setMode('individual')}>Individual</button>
      <button type="button" role="tab" className="admin-poster__mode-tab" aria-selected={mode === 'group'}
        tabIndex={mode === 'group' ? 0 : -1}
        aria-controls="poster-group-panel" id="poster-group-tab" onClick={() => setMode('group')}>Group</button>
    </div>

    <div className="admin-poster__tabpanel" id="poster-individual-panel" role="tabpanel" aria-labelledby="poster-individual-tab" hidden={mode !== 'individual'}>
    <div className="admin-poster__grid">
      <div className="admin-poster__fields">
        <h2>CANDIDATE DETAILS</h2>
        <label htmlFor="poster-track">Licensure track</label>
        <select id="poster-track" value={trackId} onChange={event => setTrackId(event.target.value)}>
          {POSTER_TRACKS.map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
        </select>

        <label htmlFor="poster-name">Full name</label>
        <input id="poster-name" value={name} maxLength={120} placeholder="e.g. Sheldon R. Abarquez" onChange={event => setName(event.target.value)} />
        <small className="admin-poster__hint">Appears as: {fullPosterName(trackId, name) || `${track.prefix} [FULL NAME]`.trim()}</small>

        <label htmlFor="poster-date">Examination date</label>
        <input id="poster-date" type="date" value={date} onChange={event => setDate(event.target.value)} />

        <label htmlFor="poster-school">School or university</label>
        <input id="poster-school" value={school} maxLength={120} placeholder="e.g. University of Cebu METC" onChange={event => setSchool(event.target.value)} />

        <label htmlFor="poster-company">Company or sponsor (optional)</label>
        <input id="poster-company" value={company} maxLength={100} placeholder="Leave blank to match the sample" onChange={event => setCompany(event.target.value)} />

        <h2>CANDIDATE PHOTO</h2>
        <label htmlFor="poster-photo">Upload portrait</label>
        <input id="poster-photo" type="file" accept="image/png,image/jpeg,image/webp"
          onClick={event => { event.currentTarget.value = '' }}
          onChange={event => { const file = event.target.files?.[0]; if (file) void handlePhoto(file) }} />
        {photoName && <small className="admin-poster__hint">Selected photo: {photoName}</small>}
        <p className="admin-poster__hint" role="status" aria-live="polite">{photoStatus}</p>
        {cutoutPhoto && <>
          <label className="admin-poster__checkbox"><input type="checkbox" checked={useUniform && !useOriginal} disabled={!uniformPhoto?.body}
            onChange={event => { setUseUniform(event.target.checked); setUseOriginal(false) }} />Replace clothing with rank uniform (2 / 3 / 4 bars)</label>
          <label className="admin-poster__checkbox"><input type="checkbox" checked={useOriginal}
            onChange={event => setUseOriginal(event.target.checked)} />Use original photo without background removal</label>
        </>}

        {uniformActive && <HeadCutoutIntensity id="poster-head-cutout-intensity"
          value={cutoutIntensity} onChange={setCutoutIntensity} />}

        <div className="admin-poster__sliders">
          <label htmlFor="poster-scale">{uniformActive ? 'Head size' : 'Portrait size'} <output>{scalePercent}%</output></label>
          <input id="poster-scale" type="range" min="70" max="140" step="1" value={scalePercent} onChange={event => setPosition({ ...position, scalePercent: Number(event.target.value) })} />
          <label htmlFor="poster-horizontal">{uniformActive ? 'Move head horizontally' : 'Move horizontally'} <output>{xOffsetPercent > 0 ? '+' : ''}{xOffsetPercent}%</output></label>
          <input id="poster-horizontal" type="range" min={uniformActive ? -2 : -16} max={uniformActive ? 2 : 16} step="1" value={xOffsetPercent} onChange={event => setPosition({ ...position, xOffsetPercent: Number(event.target.value) })} />
          <label htmlFor="poster-vertical">{uniformActive ? 'Move head vertically' : 'Move vertically'} <output>{yOffsetPercent > 0 ? '+' : ''}{yOffsetPercent}%</output></label>
          <input id="poster-vertical" type="range" min={uniformActive ? -2 : -13} max={uniformActive ? 1 : 13} step="1" value={yOffsetPercent} onChange={event => setPosition({ ...position, yOffsetPercent: Number(event.target.value) })} />
          <button type="button" className="btn btn-outline" onClick={resetPhotoPosition}>{uniformActive ? 'RESET HEAD POSITION' : 'RESET PHOTO POSITION'}</button>
        </div>

        <h2>CONGRATULATORY POST</h2>
        <label htmlFor="poster-caption-style">Caption style</label>
        <select id="poster-caption-style" value={captionStyle} onChange={event => setCaptionStyle(Number(event.target.value))}>
          {POSTER_CAPTION_STYLES.map((style, index) => <option value={index} key={style}>{style}</option>)}
        </select>
        <label htmlFor="poster-caption">Caption</label>
        <textarea id="poster-caption" ref={captionRef} rows={12} readOnly value={caption}
          placeholder="Enter the candidate’s name to generate a caption." />
        <button type="button" className="btn btn-outline admin-poster__copy-caption" disabled={!caption} onClick={() => void copyCaption()}>
          Copy caption
        </button>
        <p className="admin-poster__hint" role="status">{captionStatus?.caption === caption ? captionStatus.message : ''}</p>
      </div>

      <aside className="admin-poster__preview"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) gestures.select(false) }}
        onKeyDown={event => { if (event.key === 'Escape' && gestures.active) gestures.select(false) }}>
        <div className="admin-poster__preview-heading"><h2>LIVE PREVIEW</h2><span>Square 2048 × 2048 PNG</span></div>
        {portrait && !photoBusy && !uniformBusy && <div className="admin-poster__portrait-tools">
          <button type="button" className="btn btn-outline" aria-pressed={gestures.active}
            disabled={!artwork || Boolean(renderError)} onClick={() => gestures.select(!gestures.active)}>
            {uniformActive ? 'Adjust head in preview' : 'Adjust portrait in preview'}
          </button>
          <p id="poster-gesture-help" className="admin-poster__hint">
            {gestures.active ? (uniformActive ? 'Drag to fine-adjust the head. Scroll or pinch to resize the head.' : 'Drag to move. Scroll or pinch to resize.') : (uniformActive ? 'Click or tap the portrait to select head adjustments.' : 'Click or tap the portrait to select it.')}
          </p>
        </div>}
        <canvas ref={canvasRef} className={`admin-poster__canvas${gestures.active ? ' admin-poster__canvas--editing' : ''}`}
          tabIndex={gestures.active ? 0 : -1} role="img" aria-label="Hyperion congratulatory poster preview"
          aria-describedby={portrait && !photoBusy ? 'poster-gesture-help' : undefined}
          onPointerDown={gestures.onPointerDown} onPointerMove={gestures.onPointerMove}
          onPointerUp={gestures.endPointer} onPointerCancel={gestures.endPointer}
          onLostPointerCapture={gestures.endPointer} />
        {renderError && <p role="alert" className="admin-poster__error">{renderError}</p>}
        <button type="button" className="btn btn-primary admin-poster__download" disabled={!canDownload} onClick={() => { if (canvasRef.current) downloadPoster(canvasRef.current, fullPosterName(trackId, name)) }}>
          DOWNLOAD POSTER PNG
        </button>
        <p className="admin-poster__hint">The exam title and rank follow your selected track. The Facebook handle and website are included automatically.</p>
      </aside>
    </div>
    </div>
    <div className="admin-poster__tabpanel" id="poster-group-panel" role="tabpanel" aria-labelledby="poster-group-tab" hidden={mode !== 'group'}>
      {groupPosterOwner && <AdminGroupPosterGenerator key={groupPosterOwner} ownerId={groupPosterOwner} />}
    </div>
    </div>
  </section>
}
