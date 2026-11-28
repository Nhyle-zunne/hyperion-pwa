import { createClient } from 'npm:@supabase/supabase-js@2'
import { loadActivePaidEntitlements } from '../_shared/activePaidEntitlements.ts'

type TrackId = 'DECK_OIC_NW' | 'GMDSS_GOC' | 'ENGINE_OIC_EW' | 'DECK_MGT' | 'ENGINE_MGT'
type JsonRecord = Record<string, unknown>

const TRACKS = ['DECK_OIC_NW', 'GMDSS_GOC', 'ENGINE_OIC_EW', 'DECK_MGT', 'ENGINE_MGT'] as const
const QUESTION_STORAGE_KEYS = ['hyperion-bookmarks', 'hyperion-vault'] as const
const BOOKMARK_CLOUD_POLICY = 'bookmarks-only-v1'
const MASTERY_CLOUD_POLICY = 'bookmarks-mastery-v1'
const INCREMENTAL_STORAGE_KEYS = [
  'hyperion-history', 'hyperion-study-time', 'hyperion-vault', 'hyperion-bookmarks',
  'hyperion-saved-practice', 'hyperion-mock-exam-plan-v1',
  'hyperion-question-attempt-history', 'hyperion-progress-deletions'
] as const
type IncrementalStorageKey = typeof INCREMENTAL_STORAGE_KEYS[number]
function isIncrementalStorageKey(value: unknown): value is IncrementalStorageKey {
  return typeof value === 'string' && INCREMENTAL_STORAGE_KEYS.some(key => key === value)
}
function parseIncrementalSectionKeys(value: unknown): IncrementalStorageKey[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8 ||
      value.some(item => !isIncrementalStorageKey(item)) ||
      new Set(value).size !== value.length) return null
  return value as IncrementalStorageKey[]
}
// Canonicalize nested JSON so harmless client wrapper formatting / key ordering
// never turns a valid licensed question into a false authorization failure.
function equivalentSectionJson(original: unknown, verified: unknown): boolean {
  if (original === verified) return true
  if (typeof original !== 'string' || typeof verified !== 'string') return false
  try {
    const canonical = (value: unknown): string => {
      if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
      if (value && typeof value === 'object') {
        return '{' + Object.keys(value as JsonRecord).sort().map(key =>
          JSON.stringify(key) + ':' + canonical((value as JsonRecord)[key])
        ).join(',') + '}'
      }
      return JSON.stringify(value)
    }
    return canonical(JSON.parse(original)) === canonical(JSON.parse(verified))
  } catch { return false }
}

const MAX_REQUEST_BYTES = 8 * 1024 * 1024
const PROGRESS_ROW_CACHE_TTL_MS = 45_000
const PROGRESS_ROW_CACHE_MAX_ENTRIES = 16
type ProgressRowCacheEntry = { data: unknown; updatedAt: string; cachedAt: number }
const progressRowCache = new Map<string, ProgressRowCacheEntry>()

// The Supabase gateway verifies the JWT signature when verify_jwt=true.
// Decode only its claims here to avoid a second Auth HTTP request per invocation.
function verifiedUserFromGateway(req: Request): { id: string; email?: string } | null {
  const authorization = req.headers.get('Authorization') || ''
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes))
    if (claims.role !== 'authenticated' ||
        typeof claims.sub !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub) ||
        !Number.isFinite(claims.exp) ||
        claims.exp <= Date.now() / 1000) return null
    return { id: claims.sub, email: typeof claims.email === 'string' ? claims.email : undefined }
  } catch {
    return null
  }
}

function rememberProgressRow(userId: string, data: unknown, updatedAt: string): void {
  progressRowCache.delete(userId)
  progressRowCache.set(userId, { data, updatedAt, cachedAt: Date.now() })
  while (progressRowCache.size > PROGRESS_ROW_CACHE_MAX_ENTRIES) {
    const oldestUserId = progressRowCache.keys().next().value
    if (!oldestUserId) break
    progressRowCache.delete(oldestUserId)
  }
}

const corsHeaders = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, content-encoding',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
}

function headers(req: Request) {
  const origin = req.headers.get('Origin') || ''
  const allowed = ['https://hyperionmaritime.org', 'https://www.hyperionmaritime.org', 'http://localhost:5173', 'http://127.0.0.1:5173']
  return { ...corsHeaders, 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : 'https://hyperionmaritime.org' }
}

function json(req: Request, body: unknown, status = 200) {
  const serialized = JSON.stringify(body)
  const responseHeaders = new Headers({
    ...headers(req),
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
  })
  const acceptsGzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers.get('accept-encoding') || '')
  if (acceptsGzip && new TextEncoder().encode(serialized).byteLength >= 4096) {
    // Progress snapshots contain repeated JSON keys and question text. Gzip
    // reduces response egress substantially without changing the JSON contract;
    // fetch/HttpURLConnection clients transparently decode Content-Encoding.
    responseHeaders.set('Content-Encoding', 'gzip')
    responseHeaders.set('Vary', 'Origin, Accept-Encoding')
    const compressed = new Blob([serialized]).stream().pipeThrough(new CompressionStream('gzip'))
    return new Response(compressed, { status, headers: responseHeaders })
  }
  return new Response(serialized, { status, headers: responseHeaders })
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request payload exceeds the configured limit.')
    this.name = 'PayloadTooLargeError'
  }
}

async function readRequestBody(req: Request, maxBytes: number): Promise<string> {
  const declaredLength = req.headers.get('content-length')
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    throw new PayloadTooLargeError()
  }

  const contentEncoding = (req.headers.get('content-encoding') || 'identity').trim().toLowerCase()
  if (contentEncoding !== 'identity' && contentEncoding !== 'gzip') {
    throw new Error('Unsupported request content encoding.')
  }

  const bodyStream = req.body
  if (!bodyStream) return ''
  // Enforce MAX_REQUEST_BYTES against the decompressed JSON too, preventing a
  // small gzip payload from expanding beyond the service's existing safety limit.
  const decodedStream = contentEncoding === 'gzip'
    ? bodyStream.pipeThrough(new DecompressionStream('gzip'))
    : bodyStream
  const reader = decodedStream.getReader()

  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        try { await reader.cancel() } catch { /* The request is already being rejected. */ }
        throw new PayloadTooLargeError()
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const bytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

function isRecord(value: unknown): value is JsonRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

const MASTERY_ID_PATTERNS: Record<TrackId, RegExp> = {
  DECK_OIC_NW: /^D-F[1-3]-C\d+(?:-P\d+)?-\d{3,}$/,
  GMDSS_GOC: /^G-C[12]-P\d+-\d{3,}$/,
  ENGINE_OIC_EW: /^EW-C\d+-\d{3,}$/,
  DECK_MGT: /^DM-C\d+-\d{3,}$/,
  ENGINE_MGT: /^EM-C\d+-\d{3,}$/
}

function canonicalMasteryMarks(raw: unknown): string | null {
  if (raw == null) return null
  if (typeof raw !== 'string' || raw.length > 262_144) throw new Error('Invalid mastery payload.')
  const parsed = JSON.parse(raw) as unknown
  if (!Array.isArray(parsed) || parsed.length > 3000) throw new Error('Invalid mastery marks.')
  const marks = new Map<string, { track_id: TrackId; question_id: string; mastered: boolean; changed_at_ms: number }>()
  for (const item of parsed) {
    if (!isRecord(item) || !isTrackId(item.track_id) || typeof item.question_id !== 'string' ||
        typeof item.mastered !== 'boolean' || !Number.isSafeInteger(item.changed_at_ms) ||
        Number(item.changed_at_ms) < 1 || Number(item.changed_at_ms) > 999_999_999_999_999 ||
        item.question_id.length > 160) throw new Error('Invalid mastery mark.')
    // Free samples and older device-only IDs never belong in paid cloud storage.
    if (item.question_id.startsWith('local:')) continue
    if (!MASTERY_ID_PATTERNS[item.track_id].test(item.question_id)) throw new Error('Invalid mastery question ID.')
    const changedAt = Number(item.changed_at_ms)
    const key = `${item.track_id}:${item.question_id}`
    const current = marks.get(key)
    if (!current || changedAt > current.changed_at_ms ||
        (changedAt === current.changed_at_ms && !item.mastered)) {
      marks.set(key, { track_id: item.track_id, question_id: item.question_id,
        mastered: item.mastered, changed_at_ms: changedAt })
    }
  }
  return JSON.stringify([...marks.values()].sort((a, b) =>
    a.track_id.localeCompare(b.track_id) || a.question_id.localeCompare(b.question_id)))
}

function projectCloudBookmarks(input: unknown, includeMastery = false): JsonRecord {
  if (!isRecord(input) || input.version !== 1 || !isRecord(input.storage)) {
    throw new Error('Invalid learning progress snapshot.')
  }
  const storage = input.storage as JsonRecord
  const rawLedger = storage['hyperion-progress-deletions']
  let bookmarks: JsonRecord = {}
  if (typeof rawLedger === 'string') {
    const ledger = JSON.parse(rawLedger) as unknown
    if (!isRecord(ledger) || (ledger.bookmarks != null && !isRecord(ledger.bookmarks))) {
      throw new Error('Invalid bookmark deletion ledger.')
    }
    bookmarks = isRecord(ledger.bookmarks) ? ledger.bookmarks : {}
    if (Object.entries(bookmarks).some(([id, marker]) => !id || !isRecord(marker) ||
        typeof marker.at !== 'number' || !Number.isFinite(marker.at) || marker.at <= 0 ||
        typeof marker.deleted !== 'boolean')) {
      throw new Error('Invalid bookmark deletion marker.')
    }
  }
  const cloudStorage: JsonRecord = {
    'hyperion-bookmarks': storage['hyperion-bookmarks'] ?? null,
    'hyperion-progress-deletions': JSON.stringify({ version: 1, bookmarks })
  }
  if (includeMastery) cloudStorage['hyperion-mastered'] = canonicalMasteryMarks(storage['hyperion-mastered'])
  return {
    version: 1,
    savedAt: typeof input.savedAt === 'number' ? input.savedAt : 0,
    activeSessionChangedAt: 0,
    changedSections: [],
    activeSession: null,
    storage: cloudStorage
  }
}

function isTrackId(value: unknown): value is TrackId {
  return typeof value === 'string' && TRACKS.includes(value as TrackId)
}

function isQuestion(value: unknown): value is JsonRecord {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.questionText === 'string'
    && Array.isArray(value.options)
    && value.options.every(option => typeof option === 'string')
    && Number.isInteger(value.correctAnswerIndex)
    && isTrackId(value.track)
}

async function fingerprintQuestion(question: JsonRecord): Promise<string | null> {
  if (typeof question.questionText !== 'string'
      || !Array.isArray(question.options)
      || !question.options.every(option => typeof option === 'string')
      || !Number.isInteger(question.correctAnswerIndex)
      || Number(question.correctAnswerIndex) < 0
      || Number(question.correctAnswerIndex) >= question.options.length) return null
  const canonicalOptions = question.options
    .map((text: string, index: number) => ({ text, correct: index === Number(question.correctAnswerIndex) }))
    .sort((left: { text: string; correct: boolean }, right: { text: string; correct: boolean }) => {
      if (left.text < right.text) return -1
      if (left.text > right.text) return 1
      return Number(left.correct) - Number(right.correct)
    })
  const identity: unknown[] = [question.questionText, canonicalOptions]
  if (!question.questionText.trim()) {
    const refs = question.imageAttachments
    if (!Array.isArray(refs) || refs.length < 1 || refs.length > 4 ||
        !refs.every(ref => ref && typeof ref === 'object' && !Array.isArray(ref) &&
          Object.keys(ref).length === 4 && typeof ref.sha256 === 'string' && /^[a-f0-9]{64}$/.test(ref.sha256) &&
          ['image/webp', 'image/png', 'image/jpeg'].includes(ref.mime) &&
          ['question', 'explanation'].includes(ref.placement) &&
          typeof ref.alt === 'string' && ref.alt.trim().length > 0 && ref.alt.length <= 160 && !/[\x00-\x1F\x7F]/.test(ref.alt)) ||
        JSON.stringify(refs).length > 2048 ||
        new Set(refs.map(ref => `${ref.sha256}:${ref.placement}`)).size !== refs.length) return null
    const prompts = refs.filter(ref => ref.placement === 'question').map(ref => [ref.sha256, ref.mime]).sort((left, right) => {
      if (left[0] !== right[0]) return left[0] < right[0] ? -1 : 1
      return left[1] < right[1] ? -1 : left[1] > right[1] ? 1 : 0
    })
    if (!prompts.length) return null
    identity.push(prompts)
  }
  const payload = new TextEncoder().encode(JSON.stringify(identity))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', payload))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

type ProgressQuestionCandidate = { index: number; track: TrackId; id: string; fingerprint: string }
type ProgressSessionCandidate = { track: TrackId; questions: { id: string; fingerprint: string }[] }

function parseQuestionCollection(raw: unknown): { persisted: JsonRecord; state: JsonRecord; items: unknown[] } | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw)
    if (!isRecord(parsed) || !isRecord(parsed.state) || !Array.isArray(parsed.state.items)) return null
    return { persisted: parsed, state: parsed.state, items: parsed.state.items }
  } catch {
    return null
  }
}

async function fingerprintSessionCandidate(track: unknown, questions: unknown): Promise<ProgressSessionCandidate | null> {
  if (!isTrackId(track) || !Array.isArray(questions) || questions.length < 1 || questions.length > 3000) return null
  if (!questions.every(question => isQuestion(question) && question.track === track)) return null
  const fingerprints = await Promise.all((questions as JsonRecord[]).map(fingerprintQuestion))
  if (fingerprints.some(value => value === null)) return null
  return {
    track,
    questions: (questions as JsonRecord[]).map((question, index) => ({
      id: String(question.id),
      fingerprint: fingerprints[index] as string
    }))
  }
}

async function sanitizeSnapshot(
  client: any,
  input: unknown,
  allowedTracks: Set<TrackId>
): Promise<JsonRecord> {
  if (!isRecord(input) || input.version !== 1 || !isRecord(input.storage)) {
    throw new Error('Invalid learning progress snapshot.')
  }

  const snapshot = JSON.parse(JSON.stringify(input)) as JsonRecord
  const storage = snapshot.storage as JsonRecord
  if (typeof storage['hyperion-mastered'] === 'string') {
    const marks = JSON.parse(storage['hyperion-mastered']) as { track_id: TrackId }[]
    storage['hyperion-mastered'] = JSON.stringify(marks.filter(mark => allowedTracks.has(mark.track_id)))
  }
  const collections = new Map<string, { persisted: JsonRecord; state: JsonRecord; items: unknown[]; keep: Set<number> }>()
  const bookmarkItems: ProgressQuestionCandidate[] = []
  const vaultItems: ProgressQuestionCandidate[] = []

  for (const key of QUESTION_STORAGE_KEYS) {
    const parsed = parseQuestionCollection(storage[key])
    if (!parsed) {
      storage[key] = null
      continue
    }
    const keep = new Set<number>()
    const candidates = key === 'hyperion-bookmarks' ? bookmarkItems : vaultItems
    for (let index = 0; index < parsed.items.length; index++) {
      const item = parsed.items[index]
      if (!isQuestion(item) || !isTrackId(item.track)) continue
      if (allowedTracks.has(item.track)) {
        keep.add(index)
        continue
      }
      const fingerprint = await fingerprintQuestion(item)
      if (fingerprint) candidates.push({ index, track: item.track, id: item.id as string, fingerprint })
    }
    collections.set(key, { ...parsed, keep })
  }

  const legacyKey = 'hyperion-saved-practice'
  let legacyCandidate: ProgressSessionCandidate | null = null
  if (typeof storage[legacyKey] === 'string') {
    let legacy: JsonRecord | null = null
    try {
      const parsed = JSON.parse(String(storage[legacyKey]))
      if (isRecord(parsed)) legacy = parsed
    } catch {
      legacy = null
    }
    if (legacy && isTrackId(legacy.track) && allowedTracks.has(legacy.track)) {
      legacyCandidate = await fingerprintSessionCandidate(legacy.track, legacy.questions)
      if (!legacyCandidate) storage[legacyKey] = null
      // Entitled sessions are accepted locally after full snapshot validation below.
    } else if (legacy) {
      legacyCandidate = await fingerprintSessionCandidate(legacy.track, legacy.questions)
      if (!legacyCandidate) storage[legacyKey] = null
    } else {
      storage[legacyKey] = null
    }
  }

  let activeCandidate: ProgressSessionCandidate | null = null
  if (isRecord(snapshot.activeSession)) {
    activeCandidate = await fingerprintSessionCandidate(snapshot.activeSession.track, snapshot.activeSession.questions)
    if (!activeCandidate) snapshot.activeSession = null
  } else {
    snapshot.activeSession = null
  }

  const needsRemoteAuthorization =
    bookmarkItems.length > 0 ||
    vaultItems.length > 0 ||
    (legacyCandidate !== null && !allowedTracks.has(legacyCandidate.track)) ||
    (activeCandidate !== null && !allowedTracks.has(activeCandidate.track))

  let allowedBookmarkIndexes = new Set<number>()
  let allowedVaultIndexes = new Set<number>()
  let legacyAllowed = legacyCandidate !== null && allowedTracks.has(legacyCandidate.track)
  let activeAllowed = activeCandidate !== null && allowedTracks.has(activeCandidate.track)

  if (needsRemoteAuthorization) {
    const { data, error } = await client.functions.invoke('question-bank', {
      body: {
        action: 'authorize-progress-snapshot',
        bookmarkItems,
        vaultItems,
        legacySavedPractice: legacyCandidate && !allowedTracks.has(legacyCandidate.track) ? legacyCandidate : null,
        activeSession: activeCandidate && !allowedTracks.has(activeCandidate.track) ? activeCandidate : null
      }
    })
    if (error ||
        !Array.isArray(data?.bookmarkAllowedIndexes) ||
        !Array.isArray(data?.vaultAllowedIndexes) ||
        typeof data?.legacySavedPracticeAllowed !== 'boolean' ||
        typeof data?.activeSessionAllowed !== 'boolean') {
      // Fail closed and preserve the previous cloud row if authorization is unavailable.
      throw new Error('Saved question authorization could not be verified.')
    }
    allowedBookmarkIndexes = new Set(data.bookmarkAllowedIndexes.filter((i: unknown) => Number.isInteger(i) && Number(i) >= 0))
    allowedVaultIndexes = new Set(data.vaultAllowedIndexes.filter((i: unknown) => Number.isInteger(i) && Number(i) >= 0))
    if (legacyCandidate && !allowedTracks.has(legacyCandidate.track)) legacyAllowed = data.legacySavedPracticeAllowed
    if (activeCandidate && !allowedTracks.has(activeCandidate.track)) activeAllowed = data.activeSessionAllowed
  }

  for (const [key, collection] of collections) {
    const remoteAllowed = key === 'hyperion-bookmarks' ? allowedBookmarkIndexes : allowedVaultIndexes
    const candidateItems = key === 'hyperion-bookmarks' ? bookmarkItems : vaultItems
    candidateItems.forEach(candidate => {
      if (remoteAllowed.has(candidate.index)) collection.keep.add(candidate.index)
    })
    const filteredItems = collection.items.filter((_item, index) => collection.keep.has(index))
    storage[key] = JSON.stringify({
      ...collection.persisted,
      state: { ...collection.state, items: filteredItems }
    })
  }

  if (legacyCandidate && !legacyAllowed) storage[legacyKey] = null
  if (activeCandidate && !activeAllowed) snapshot.activeSession = null

  return snapshot
}

async function loadAllowedTracks(
  admin: any,
  user: { id: string; email?: string }
): Promise<Set<TrackId>> {
  const adminEmails = (Deno.env.get('ADMIN_EMAILS') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
  if (user.email && adminEmails.includes(user.email.toLowerCase())) return new Set(TRACKS)

  // Read current grants from both PayMongo/admin and Google Play in one
  // server-only query. An expired or revoked track never authorizes reading
  // paid question content, but historical ownership can still back up work.
  const rows = await loadActivePaidEntitlements(admin, user.id)
  return new Set(rows.map(row => row.track_id).filter(isTrackId))
}

/** Historical ownership permits backup, not opening or studying expired paid content. */
async function loadStorageTracks(admin: any, user: { id: string; email?: string }): Promise<Set<TrackId>> {
  const adminEmails = (Deno.env.get('ADMIN_EMAILS') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
  if (user.email && adminEmails.includes(user.email.toLowerCase())) return new Set(TRACKS)

  // A private SECURITY INVOKER RPC performs the exact same historical union
  // in one indexed SQL statement / HTTP request, rather than two PostgREST
  // queries for every saved-session or progress write. Historical ownership
  // only authorizes backup; it does NOT grant current premium question access.
  const { data, error } = await admin.rpc('get_learning_progress_owned_tracks', {
    p_user_id: user.id
  })
  if (!error) {
    if (!Array.isArray(data)) throw new Error('Historical ownership response was invalid.')
    return new Set(data.map((row: { track_id?: unknown }) => row.track_id).filter(isTrackId))
  }
  // Keep older databases compatible when Edge deploy precedes schema cache
  // refresh. Other database errors fail closed instead of bypassing checks.
  if (error.code !== 'PGRST202') {
    throw new Error('Historical ownership could not be verified.')
  }

  const [website, play] = await Promise.all([
    admin.from('entitlements').select('track_id').eq('user_id', user.id),
    admin.from('google_play_entitlements').select('track_id').eq('user_id', user.id)
  ])
  if (website.error) throw new Error('Previous website ownership could not be checked.')
  if (play.error && !['42P01', 'PGRST205'].includes(play.error.code)) throw new Error('Previous Play ownership could not be checked.')
  const tracks = new Set<TrackId>()
  for (const row of [...(website.data ?? []), ...(play.error ? [] : (play.data ?? []))]) {
    if (isTrackId(row.track_id)) tracks.add(row.track_id)
  }
  return tracks
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: headers(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed.' }, 405)

  const auth = req.headers.get('Authorization')
  if (!auth) return json(req, { error: 'Sign-in required.' }, 401)

  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) return json(req, { error: 'Progress service is not configured.' }, 503)

  const user = verifiedUserFromGateway(req)
  if (!user) return json(req, { error: 'Please sign in again.' }, 401)
  const client = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const admin = createClient(url, service, { auth: { persistSession: false } })

  let body: JsonRecord
  let rawBody: string
  try {
    rawBody = await readRequestBody(req, MAX_REQUEST_BYTES)
    const parsed = JSON.parse(rawBody)
    if (!isRecord(parsed)) return json(req, { error: 'Invalid request.' }, 400)
    body = parsed
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return json(req, { error: 'Progress payload is too large.' }, 413)
    }
    return json(req, { error: 'Invalid request.' }, 400)
  }

  // Old clients apply absent snapshot sections as local deletions. Refuse their
  // progress calls before reading any compact cloud record or accepting writes.
  if (['read', 'write', 'read-sections', 'write-sections', 'recover-saved'].includes(String(body.action))) {
    if (body.cloud_policy !== BOOKMARK_CLOUD_POLICY && body.cloud_policy !== MASTERY_CLOUD_POLICY) {
      return json(req, { error: 'Update Hyperion to synchronize bookmarks. Local study progress is retained.', upgrade_required: true }, 426)
    }
    if (body.action !== 'read' && body.action !== 'write') {
      return json(req, { error: 'Cloud synchronization now supports bookmarks only.' }, 410)
    }
  }

  // Complete question-and-answer session audits are now local encrypted saves.
  // Never permit a legacy upload to repopulate the retired cloud archive table.
  if (body.action === 'write-session' || body.action === 'write-sessions') {
    return json(req, {
      error: 'Cloud session archives are discontinued. The encrypted local copy remains available.',
      local_only: true
    }, 410)
  }

  // Use a private single-statement conditional UPSERT. Existing, byte-identical
  // JSONB archives never execute UPDATE triggers, reducing repeated disk I/O.
  // A legacy function deployment may not yet have this RPC; retain the
  // previous conflict-safe upsert while Edge and DB releases roll out.
  async function storeSessionRows(rows: Array<{
    user_id: string; session_id: string; data: unknown; updated_at: string
  }>): Promise<void> {
    const { error } = await admin.rpc('upsert_learning_session_archives_if_changed', {
      p_user_id: user!.id,
      p_sessions: rows.map(row => ({ session_id: row.session_id, data: row.data }))
    })
    if (error && error.code !== 'PGRST202') throw error
    if (error) {
      const fallback = await admin.from('user_learning_session_archives')
        .upsert(rows, { onConflict: 'user_id,session_id' })
      if (fallback.error) throw fallback.error
    }
  }

  // V2 is additive. Older Android/PWA builds continue to use read/write.
  // Storage remains in user_learning_progress so account recovery and historical
  // revisions retain the existing, audited preservation behavior.
  if (body.action === 'read-sections') {
    const keys = parseIncrementalSectionKeys(body.keys)
    if (!keys) return json(req, { error: 'Invalid progress section keys.' }, 400)
    let allowed: Set<TrackId>
    try { allowed = await loadAllowedTracks(admin, user) }
    catch { return json(req, { error: 'Current license access could not be verified.' }, 503) }

    const { data: result, error } = await admin.rpc('read_learning_progress_sections', {
      p_user_id: user.id, p_keys: keys
    })
    if (error || !isRecord(result) || !isRecord(result.storage) || !isRecord(result.versions)) {
      return json(req, { error: 'Incremental progress reads are not available; use the full recovery snapshot.' }, 503)
    }
    try {
      const sectionStorage = result.storage as JsonRecord
      const sectionVersions = result.versions as JsonRecord
      const sanitized = await sanitizeSnapshot(client, {
        version: 1, storage: Object.fromEntries(keys.map(key => [key, sectionStorage[key] ?? null]))
      }, allowed)
      const verifiedStorage = sanitized.storage as JsonRecord
      const known = isRecord(body.known_versions) ? body.known_versions : {}
      const returned: JsonRecord = {}
      for (const key of keys) {
        // Version matching is not an authorization decision. Question-bearing
        // sections must still return newly filtered data after license changes.
        const isQuestionSection = key === 'hyperion-bookmarks' ||
          key === 'hyperion-vault' || key === 'hyperion-saved-practice'
        if (!isQuestionSection && known[key] === sectionVersions[key]) continue
        returned[key] = verifiedStorage[key] ?? null
      }
      return json(req, { ok: true, storage: returned, versions: sectionVersions, updated_at: result.updated_at ?? null })
    } catch {
      return json(req, { error: 'Could not safely verify incremental saved-question access.' }, 503)
    }
  }

  if (body.action === 'write-sections') {
    const operationId = body.operation_id
    const updates = body.updates
    if (typeof operationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId) ||
        !Array.isArray(updates) || updates.length < 1 || updates.length > 8 ||
        !parseIncrementalSectionKeys(updates.map(entry => isRecord(entry) ? entry.key : null)) ||
        updates.some(entry => !isRecord(entry) || !Object.prototype.hasOwnProperty.call(entry, 'value') ||
          !(typeof entry.value === 'string' || entry.value === null) ||
          typeof entry.expected_version !== 'string' || !/^[0-9a-f]{32}$/i.test(entry.expected_version) ||
          (typeof entry.value === 'string' && new TextEncoder().encode(entry.value).byteLength > 524288))) {
      return json(req, { error: 'Invalid incremental progress operation.' }, 400)
    }
    let allowed: Set<TrackId>
    try { allowed = await loadStorageTracks(admin, user) }
    catch { return json(req, { error: 'Current progress storage permission could not be verified.' }, 503) }
    if (allowed.size === 0) return json(req, { error: 'Cloud progress requires a licensed or historically licensed track.' }, 403)
    // Only supplied keys may be committed. sanitizeSnapshot sets nulls on
    // missing question keys, so do not send its other synthesized keys to SQL.
    const incoming: JsonRecord = Object.fromEntries(updates.map(entry => [entry.key, entry.value]))
    try {
      const verified = await sanitizeSnapshot(client, { version: 1, storage: incoming }, allowed)
      const storage = verified.storage as JsonRecord
      for (const entry of updates) {
        if (entry.key === 'hyperion-bookmarks' || entry.key === 'hyperion-vault' ||
            entry.key === 'hyperion-saved-practice') {
          if (!equivalentSectionJson(entry.value, storage[entry.key])) {
            return json(req, { error: 'Incremental saved-question access could not be verified.' }, 403)
          }
        }
      }
    } catch {
      return json(req, { error: 'Incremental saved-question access could not be verified.' }, 503)
    }

    const { data, error } = await admin.rpc('write_learning_progress_sections', {
      p_user_id: user.id, p_operation_id: operationId, p_updates: updates
    })
    if (error) return json(req, { error: 'Incremental progress could not be saved; local changes remain queued.' }, 503)
    if (data?.invalid_operation) return json(req, { error: 'Invalid or reused incremental operation ID.' }, 400)
    if (Array.isArray(data?.conflicts)) return json(req, {
      error: 'Progress section changed on another device. Read and merge these sections before retrying.',
      conflicts: data.conflicts, conflict: true
    }, 409)
    if (data?.ok !== true || data.operation_id !== operationId || !isRecord(data.versions)) {
      return json(req, { error: 'Incremental progress acknowledgement was not verified.' }, 503)
    }
    progressRowCache.delete(user.id)
    return json(req, data)
  }

  if (body.action === 'recover-saved') {
    let owned: Set<TrackId>
    try { owned = await loadStorageTracks(admin, user) }
    catch { return json(req, { error: 'Progress recovery ownership could not be verified.' }, 503) }
    if (owned.size === 0) return json(req, { error: 'Cloud progress requires a licensed or historically licensed track.' }, 403)
    const { data, error } = await admin.rpc('recover_learning_progress_collections', { p_user_id: user.id, p_apply: true })
    if (error) return json(req, { error: 'Saved-data recovery is not available yet. Existing data has not been changed.' }, 503)
    progressRowCache.delete(user.id)
    return json(req, { ok: true, recovery: data })
  }

  if (body.action === 'write-sessions') {
    const entries = body.sessions
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 10 ||
        entries.some(entry => !isRecord(entry) || typeof entry.sessionId !== 'string' ||
          entry.sessionId.length < 1 || entry.sessionId.length > 180 ||
          !isRecord(entry.snapshot) || entry.snapshot.sessionId !== entry.sessionId) ||
        new Set(entries.map(entry => entry.sessionId)).size !== entries.length) {
      return json(req, { error: 'Invalid session archive batch.' }, 400)
    }
    try {
      const allowed = await loadStorageTracks(admin, user)
      const rows = []
      // Verify every item before the single atomic database statement. An invalid
      // later item must never leave an acknowledged, partially written batch.
      for (const entry of entries) {
        const verified = await sanitizeSnapshot(client, { version: 1, storage: {}, activeSession: entry.snapshot }, allowed)
        if (!verified.activeSession) return json(req, { error: 'Saved session access could not be verified.' }, 403)
        rows.push({ user_id: user.id, session_id: entry.sessionId, data: verified.activeSession, updated_at: new Date().toISOString() })
      }
      await storeSessionRows(rows)
      return json(req, { ok: true, sessionIds: entries.map(entry => entry.sessionId) })
    } catch { return json(req, { error: 'Session archives could not be synchronized. The local copies are preserved.' }, 503) }
  }

  if (body.action === 'read-session' || body.action === 'write-session') {
    const sessionId = body.sessionId
    if (typeof sessionId !== 'string' || sessionId.length < 1 || sessionId.length > 180) return json(req, { error: 'Invalid session ID.' }, 400)
    try {
      const allowed = body.action === 'write-session' ? await loadStorageTracks(admin, user) : await loadAllowedTracks(admin, user)
      if (body.action === 'read-session') {
        const { data: row, error } = await admin.from('user_learning_session_archives').select('data').eq('user_id', user.id).eq('session_id', sessionId).maybeSingle()
        if (error) throw error
        if (!row) return json(req, { snapshot: null })
        const verified = await sanitizeSnapshot(client, { version: 1, storage: {}, activeSession: row.data }, allowed)
        return json(req, { snapshot: verified.activeSession })
      }
      if (!isRecord(body.snapshot) || body.snapshot.sessionId !== sessionId) return json(req, { error: 'Invalid session snapshot.' }, 400)
      const verified = await sanitizeSnapshot(client, { version: 1, storage: {}, activeSession: body.snapshot }, allowed)
      if (!verified.activeSession) return json(req, { error: 'Saved session access could not be verified.' }, 403)
      await storeSessionRows([{ user_id: user.id, session_id: sessionId, data: verified.activeSession, updated_at: new Date().toISOString() }])
      return json(req, { ok: true })
    } catch { return json(req, { error: 'Session archive could not be synchronized. The local copy is preserved.' }, 503) }
  }

  if (body.action === 'read') {
    let allowedTracks: Set<TrackId>
    try {
      allowedTracks = await loadAllowedTracks(admin, user)
    } catch {
      return json(req, { error: 'Current license access could not be verified.' }, 503)
    }
    let snapshotData: unknown = null
    let snapshotUpdatedAt: string | null = null
    let haveSnapshot = false

    // Keep a small, per-isolate copy of recently read snapshots. We still check
    // the authoritative updated_at on every read, and re-run entitlement/snapshot
    // sanitization below, but avoid returning the large JSONB column from Postgres
    // when the row has not changed since the last read in this warm isolate.
    const cached = progressRowCache.get(user.id)
    if (cached && Date.now() - cached.cachedAt < PROGRESS_ROW_CACHE_TTL_MS) {
      const { data: revision, error: revisionError } = await admin.from('user_learning_progress')
        .select('updated_at')
        .eq('user_id', user.id)
        .maybeSingle()
      if (revisionError) return json(req, { error: 'Could not check the progress version.' }, 500)
      if (!revision) {
        progressRowCache.delete(user.id)
        return json(req, { data: null, updated_at: null })
      }
      if (revision.updated_at === cached.updatedAt) {
        snapshotData = cached.data
        snapshotUpdatedAt = cached.updatedAt
        haveSnapshot = true
        rememberProgressRow(user.id, cached.data, cached.updatedAt)
      } else {
        progressRowCache.delete(user.id)
      }
    }

    if (!haveSnapshot) {
      const { data: row, error } = await admin.from('user_learning_progress')
        .select('data,updated_at')
        .eq('user_id', user.id)
        .maybeSingle()
      if (error) return json(req, { error: 'Could not load progress.' }, 500)
      if (!row) {
        progressRowCache.delete(user.id)
        return json(req, { data: null, updated_at: null })
      }
      snapshotData = row.data
      snapshotUpdatedAt = row.updated_at
      rememberProgressRow(user.id, row.data, row.updated_at)
    }

    try {
      const upgraded = body.cloud_policy === MASTERY_CLOUD_POLICY
      const sanitized = projectCloudBookmarks(await sanitizeSnapshot(client, projectCloudBookmarks(snapshotData, upgraded), allowedTracks), upgraded)
      // Compare only after fresh entitlement/question authorization. A DB revision
      // alone cannot detect license expiry or changes to the free question pool.
      // Include the account and row revision so confirmations cannot cross accounts
      // or silently retain an obsolete optimistic-write version.
      const hashBytes = new Uint8Array(await crypto.subtle.digest('SHA-256',
        new TextEncoder().encode(JSON.stringify([user.id, snapshotUpdatedAt, sanitized]))))
      const snapshotHash = Array.from(hashBytes, byte => byte.toString(16).padStart(2, '0')).join('')
      if (body.known_snapshot_hash === snapshotHash) {
        return json(req, { not_modified: true, snapshot_hash: snapshotHash, updated_at: snapshotUpdatedAt })
      }
      return json(req, { data: sanitized, snapshot_hash: snapshotHash, updated_at: snapshotUpdatedAt })
    } catch {
      return json(req, { error: 'Could not safely verify saved question access.' }, 503)
    }
  }

  if (body.action === 'write') {
    // Version-checked writes prevent two devices from silently overwriting each
    // other's entire JSON snapshot. Clients must re-read, merge, and retry on 409.
    if (!Object.prototype.hasOwnProperty.call(body, 'expected_updated_at')) {
      return json(req, { error: 'The progress version is required. Refresh the app and retry.' }, 428)
    }
    const expectedUpdatedAt = body.expected_updated_at
    if (
      expectedUpdatedAt !== null
      && (typeof expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(expectedUpdatedAt)))
    ) {
      return json(req, { error: 'The progress version is invalid.' }, 400)
    }

    let bookmarkSnapshot: JsonRecord
    const upgraded = body.cloud_policy === MASTERY_CLOUD_POLICY
    try { bookmarkSnapshot = projectCloudBookmarks(body.data, upgraded) }
    catch { return json(req, { error: 'Invalid bookmark snapshot or deletion markers.' }, 400) }
    try {
      // Compare the snapshot inside Postgres and return only a small status string.
      // Selecting data here used to transfer the entire 200–400 KB JSONB snapshot
      // from Postgres to this Edge Function on every no-op write.
      const { data: comparison, error: comparisonError } = await admin.rpc(
        'compare_user_learning_progress',
        {
          p_user_id: user.id,
          p_expected_updated_at: expectedUpdatedAt,
          p_data: bookmarkSnapshot
        }
      )
      if (comparisonError) return json(req, { error: 'Could not check the progress version.' }, 500)
      if (comparison === 'conflict') {
        progressRowCache.delete(user.id)
        return json(req, { error: 'Progress changed on another device. Re-read and merge before retrying.', conflict: true }, 409)
      }
      if (comparison === 'unchanged') {
        return json(req, { ok: true, unchanged: true, updated_at: expectedUpdatedAt })
      }
      if ((expectedUpdatedAt === null && comparison !== 'missing') ||
          (expectedUpdatedAt !== null && comparison !== 'changed')) {
        return json(req, { error: 'The progress comparison returned an unexpected result.' }, 503)
      }

      let allowedTracks: Set<TrackId>
      try {
        allowedTracks = await loadStorageTracks(admin, user)
      } catch {
        return json(req, { error: 'Current license access could not be verified.' }, 503)
      }

      // Android may submit progress immediately after free sign-in. Keep its
      // on-device data, but never create a Supabase study row for an account
      // without current or historical paid ownership.
      if (allowedTracks.size === 0) {
        return json(req, { error: 'Cloud progress requires a licensed or historically licensed track.' }, 403)
      }

      const sanitized = projectCloudBookmarks(await sanitizeSnapshot(client, bookmarkSnapshot, allowedTracks), upgraded)
      if (expectedUpdatedAt === null) {
        // First writer inserts; a competing first writer receives a conflict.
        const { data, error } = await admin.from('user_learning_progress')
          .insert({ user_id: user.id, data: sanitized })
          .select('updated_at')
          .maybeSingle()
        if (error) {
          if (error.code === '23505' || error.code === '409') {
            progressRowCache.delete(user.id)
            return json(req, { error: 'Progress changed on another device. Re-read and merge before retrying.', conflict: true }, 409)
          }
          return json(req, { error: 'Could not save progress.' }, 500)
        }
        if (typeof data?.updated_at === 'string') {
          progressRowCache.delete(user.id)
        }
        return json(req, {
          ok: true,
          updated_at: data?.updated_at ?? null,
          ...(body.return_data === true ? { data: sanitized } : {})
        })
      }

      const { data, error } = await admin.from('user_learning_progress')
        .update({ data: sanitized })
        .eq('user_id', user.id)
        .eq('updated_at', expectedUpdatedAt)
        .select('updated_at')
        .maybeSingle()

      if (error) return json(req, { error: 'Could not save progress.' }, 500)
      if (!data) {
        progressRowCache.delete(user.id)
        return json(req, { error: 'Progress changed on another device. Re-read and merge before retrying.', conflict: true }, 409)
      }
      progressRowCache.delete(user.id)
      return json(req, {
        ok: true,
        updated_at: data.updated_at,
        ...(body.return_data === true ? { data: sanitized } : {})
      })
    } catch {
      // Do not persist unsanitized question-bearing progress when access verification fails.
      return json(req, { error: 'Could not safely verify saved question access.' }, 503)
    }
  }

  return json(req, { error: 'Unknown progress action.' }, 400)
})
