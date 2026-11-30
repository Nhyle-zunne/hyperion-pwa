import { createGithubMediaBundler, stageGithubQuestionImage } from './githubMediaStore.ts'
import { readGithubQuestionImage } from './questionMediaDelivery.ts'
import { mediaObjectPath, validTrack, validMime } from '../supabase/functions/question-media/policy.ts'
import { validQuestionImageRef } from '../src/lib/questionMedia.ts'
import { createAdminQuestionSearch, validAdminSearchInput } from './adminQuestionSearch.ts'
import { PublisherError, publisherState, validateGithubBatch, publishGithubBatch, type PublishInput } from './githubBankPublisher.ts'
import { createGithubBankSource, GITHUB_BANK_REVISION, GITHUB_BANK_REPOSITORY, GITHUB_BANK_ROOT, githubAssetPath, githubBankRequest, sha256, readBounded } from '../supabase/functions/_shared/githubBankSource.ts'
import { SOURCE_ASSETS, sourceInfo, toSearchQuestions, sampleFreeCsv, questionsForDelivery, validQuestionCount, QUESTION_COUNT_ALGORITHM_VERSION } from '../supabase/functions/_shared/bankCodec.ts'

type Env = { ASSETS: { fetch: typeof fetch }; GITHUB_BANK_READ_TOKEN?: string; GITHUB_BANK_WRITE_TOKEN?: string }
type Config = { supabaseUrl: string; supabaseAnonKey: string }
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

export function createBankWorker(fetcher: typeof fetch = fetch, cache?: Cache) {
  let source: ReturnType<typeof createGithubBankSource> | undefined
  let sourceToken: string | undefined
  let searchQuestions = createAdminQuestionSearch()
  type Counts = { competenceId: string; part: number | null; fullCount: number; freeCount: number; rawCount: number; retiredPositions: number[]; freeRetiredPositions: number[]; rawFreeCount: number }[]
  const completedCounts = new Map<string, Counts>()
  const publishedImageRefs = new Map<string, Set<string>>()
  return async (request: Request, env: Env): Promise<Response> => {
    const url = new URL(request.url)
    if (url.pathname === '/botcake-products.json') {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': '*' }
      const respond = (value: unknown, status = 200) => {
        const response = reply(value, status)
        for (const [name, headerValue] of Object.entries(cors)) response.headers.set(name, headerValue)
        return request.method === 'HEAD' ? new Response(null, { status, headers: response.headers }) : response
      }
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
      if (request.method !== 'GET' && request.method !== 'HEAD') return respond({ error: 'Method not allowed.' }, 405)
      const rawPage = url.searchParams.get('page') ?? '1'
      const rawPageSize = url.searchParams.get('pageSize') ?? '50'
      const page = Number(rawPage), pageSize = Number(rawPageSize)
      if (!/^\d+$/.test(rawPage) || !/^\d+$/.test(rawPageSize) || !Number.isSafeInteger(page) || page < 1 ||
          !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) return respond({ error: 'Invalid pagination.' }, 400)
      try {
        const asset = await env.ASSETS.fetch(new Request(new URL('/botcake-products.json', url)))
        if (!asset.ok) throw new Error('Product feed unavailable.')
        const feed = await asset.json() as { data: unknown[]; total: number }
        if (!Array.isArray(feed.data) || feed.total !== feed.data.length) throw new Error('Invalid product feed.')
        return respond({ data: feed.data.slice((page - 1) * pageSize, page * pageSize), total: feed.total })
      } catch { return respond({ error: 'Product feed temporarily unavailable.' }, 503) }
    }
    const readToken = env.GITHUB_BANK_READ_TOKEN
    if (!source || sourceToken !== readToken) { sourceToken = readToken; source = createGithubBankSource(fetcher, cache, readToken); completedCounts.clear(); publishedImageRefs.clear(); searchQuestions = createAdminQuestionSearch() }
    if (url.pathname === '/api/question-bank/source' && request.method === 'GET') {
      try { const release = await source.release(); return reply({ source: 'github', repository: GITHUB_BANK_REPOSITORY, root: GITHUB_BANK_ROOT, revision: release.revision, publishedAt: release.publishedAt, files: release.files.length }) }
      catch { return reply({ error: 'The GitHub release is temporarily unavailable.' }, 503) }
    }
    if (url.pathname === '/api/question-bank/counts') {
      if (request.method !== 'GET') return reply({ error: 'Method not allowed.' }, 405)
      const track = url.searchParams.get('track') || ''
      const freeOnly = url.searchParams.get('freeOnly') === '1'
      const pinned = url.searchParams.get('bankRevision')
      if (!['DECK_OIC_NW', 'GMDSS_GOC', 'ENGINE_OIC_EW', 'DECK_MGT', 'ENGINE_MGT'].includes(track) ||
          (pinned !== null && !/^[a-f0-9]{40}$/.test(pinned))) return reply({ error: 'Invalid question-count request.' }, 400)
      try {
        const release = await source.release()
        if (pinned && pinned !== release.revision) return reply({ error: 'The question bank changed. Reload and retry.' }, 409)
        const key = QUESTION_COUNT_ALGORITHM_VERSION + ':' + release.revision + ':' + track
        let all = completedCounts.get(key)
        if (!all) {
          const snapshotSource = source
          all = await (async (): Promise<Counts> => {
            // Cache aggregates only. The namespace includes parser version and an
            // immutable release; no account identity or question text is stored.
            const cacheKey = new Request(new URL('/__hyperion-counts/' + QUESTION_COUNT_ALGORITHM_VERSION + '/' + release.revision + '/' + track, url.origin))
            try {
              const stored = await cache?.match(cacheKey)
              if (stored) return await stored.json() as Counts
            } catch { /* Recompute if the optional edge cache is unavailable. */ }
            const paths = SOURCE_ASSETS.filter(path => sourceInfo(path)?.track === track)
            const counts: Counts = []
            for (const path of paths) {
              const info = sourceInfo(path)!
              // Largest track has 18 files. Cache lookup + fetch + asset put
              // would exceed the Free plan's 50-subrequest budget on a cold load.
              // Reuse existing asset cache entries, then persist only aggregates.
              const text = await snapshotSource.read(path, release, false)
              const all = toSearchQuestions(path, text)
              const sample = toSearchQuestions(path, sampleFreeCsv(path, text))
              const legacy = (question: Record<string, unknown>, index: number) =>
                path === 'engine_mgt/em_c10.csv.enc' && [182, 373, 406].includes(index + 1)
              const retired = (question: Record<string, unknown>, index: number) => question.isRetired === true || legacy(question, index)
              counts.push({ competenceId: info.competenceId, part: info.part,
                fullCount: validQuestionCount(path, text, false), freeCount: validQuestionCount(path, text, true),
                rawCount: all.length, rawFreeCount: sample.length,
                retiredPositions: all.flatMap((question, index) => retired(question, index) ? [index + 1] : []),
                freeRetiredPositions: sample.flatMap((question, index) => question.isRetired === true ? [index + 1] : [])
              })
            }
            if (cache) try {
              await cache.put(cacheKey, new Response(JSON.stringify(counts), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=31536000, immutable' } }))
            } catch { /* Verified counts remain usable without persistent caching. */ }
            return counts
          })()
          completedCounts.set(key, all)
          while (completedCounts.size > 10) completedCounts.delete(completedCounts.keys().next().value!)
        }
        const retirementMetadata = url.searchParams.get('retirement') === '1'
        const counts = all.map(item => ({ competenceId: item.competenceId, part: item.part, count: freeOnly ? item.freeCount : item.fullCount, ...(retirementMetadata ? { rawCount: freeOnly ? item.rawFreeCount : item.rawCount, retiredPositions: freeOnly ? item.freeRetiredPositions : item.retiredPositions } : {}) }))
        return new Response(JSON.stringify({ counts, bankRevision: release.revision, source: 'github', access: 'public-catalog-metadata' }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'ETag': '"' + QUESTION_COUNT_ALGORITHM_VERSION + ':' + release.revision + ':' + track + ':' + Number(freeOnly) + '"' }
        })
      } catch { return reply({ error: 'Published question counts are temporarily unavailable.' }, 503) }
    }
    if (url.pathname === '/api/question-bank/admin') {
      if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
      if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return reply({ error: 'Forbidden origin.' }, 403)
      const authorization = request.headers.get('Authorization')
      if (!authorization?.startsWith('Bearer ')) return reply({ error: 'Administrator sign-in is required.' }, 401)
      try {
        const configuration = await env.ASSETS.fetch(new Request(new URL('/hyperion-public-config.json', request.url)))
        const config = await configuration.json() as Config
        if (config.supabaseUrl !== 'https://evnjoezffghtrzqacwcj.supabase.co' || !config.supabaseAnonKey) return reply({ error: 'Administrator verification is unavailable.' }, 503)
        const grantResponse = await fetcher(config.supabaseUrl + '/functions/v1/question-bank', { method: 'POST', headers: { Authorization: authorization, apikey: config.supabaseAnonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'github-admin-access' }), signal: AbortSignal.timeout(15000) })
        if (!grantResponse.ok) return reply({ error: grantResponse.status === 401 || grantResponse.status === 403 ? 'Administrator access is required.' : 'Could not verify administrator access.' }, [401, 403].includes(grantResponse.status) ? grantResponse.status : 503)
        const grant = await grantResponse.json() as { allowed?: boolean; access?: string }
        if (grant.allowed !== true || grant.access !== 'admin') return reply({ error: 'Administrator access is required.' }, 403)
        if (Number(request.headers.get('Content-Length')) > 12 * 1024 * 1024) return reply({ error: 'Publication request exceeds 12 MiB.' }, 413)
        let body: PublishInput & { action?: string; query?: unknown; track?: unknown; limit?: unknown; cursor?: unknown; bankRevision?: unknown }
        try { body = JSON.parse(new TextDecoder().decode(await readBounded(request.body, 12 * 1024 * 1024))) } catch { return reply({ error: 'Invalid or oversized publication request.' }, 400) }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'Invalid administration request.' }, 400)
        const assets = SOURCE_ASSETS.map(path => ({ path, ...sourceInfo(path), repositoryPath: GITHUB_BANK_ROOT + '/' + githubAssetPath(path) }))
        const token = env.GITHUB_BANK_WRITE_TOKEN
        if (body.action === 'inventory') {
          const state = token ? await publisherState(fetcher, token) : null
          return reply({ assets, configured: !!token, source: 'github', repository: GITHUB_BANK_REPOSITORY, root: GITHUB_BANK_ROOT, head: state?.head, bankRevision: state?.release.revision, deliveryRevision: (await source.release()).revision })
        }
        if (body.action === 'editor-search') {
          if (!validAdminSearchInput(body)) return reply({ error: 'Invalid question search. Use a query up to 160 characters, a supported track, and a limit from 1 to 100.' }, 400)
          const release = await source.release()
          if (body.bankRevision && body.bankRevision !== release.revision) return reply({ error: 'The question bank changed. Run the search again.' }, 409)
          return reply(await searchQuestions(source, release, body))
        }
        if (!token) return reply({ error: 'GitHub publishing is not configured. Add GITHUB_BANK_WRITE_TOKEN as a Cloudflare Worker secret.' }, 503)
        if (body.action === 'editor-load') {
          // This action is reached only after the same server-side Supabase Auth
          // admin check required for publishing. Never expose raw CSV to guests.
          const path = (body as PublishInput & { path?: unknown }).path
          if (typeof path !== 'string' || !SOURCE_ASSETS.includes(path)) return reply({ error: 'Unsupported question-bank destination.' }, 400)
          const state = await publisherState(fetcher, token)
          const release = await source.release()
          if (state.release.revision !== release.revision) return reply({ error: 'The question-bank release is updating. Reload and retry.' }, 409)
          const csvText = await source.read(path, release, false)
          if (new TextEncoder().encode(csvText).length > 700000) return reply({ error: 'This question bank is too large for direct editing. Use the CSV uploader.' }, 413)
          return reply({ path, csvText, baseHead: state.head, bankRevision: release.revision })
        }
        if (body.action === 'media-upload') return reply(await stageGithubQuestionImage(fetcher, token, body))
        if (body.action === 'validate') return reply({ preview: await validateGithubBatch(body, fetcher, token) })
        if (body.action === 'publish') { const result = await publishGithubBatch(body, fetcher, token, createGithubMediaBundler(fetcher, token)); source.invalidate(); return reply({ ...result, source: 'github' }) }
        return reply({ error: 'Unknown administration action.' }, 400)
      } catch (error) { return reply({ error: error instanceof PublisherError ? error.message : 'GitHub administration is temporarily unavailable. Your live bank and saved progress remain preserved.' }, error instanceof PublisherError ? error.status : 503) }
    }
    // Every diagram requires the same live paid-track entitlement as full question
    // delivery, even if its reference appears inside a public Free Reviewer question.
    if (url.pathname === '/api/question-bank/media') {
      const batch = request.method === 'POST'
      if (!batch && request.method !== 'GET') return reply({ error: 'Method not allowed.' }, 405)
      let track: string | null, tier: string | null
      let requested: { sha256: string; mime: string }[]
      if (batch) {
        let body: { track?: string; freeOnly?: boolean; images?: { sha256: string; mime: string }[] }
        try { body = JSON.parse(new TextDecoder().decode(await readBounded(request.body, 8192))) }
        catch { return reply({ error: 'Invalid image request.' }, 400) }
        if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.freeOnly !== 'boolean' ||
            !Array.isArray(body.images) || body.images.length < 1 || body.images.length > 8) return reply({ error: 'Invalid image request.' }, 400)
        track = body.track ?? null; tier = body.freeOnly ? '1' : '0'; requested = body.images
      } else {
        track = url.searchParams.get('track'); tier = url.searchParams.get('freeOnly')
        requested = [{ sha256: url.searchParams.get('sha256') || '', mime: url.searchParams.get('mime') || '' }]
      }
      if (!validTrack(track) || (tier !== '1' && tier !== '0') ||
          requested.some(ref => !ref || typeof ref !== 'object' || Array.isArray(ref) ||
            Object.keys(ref).length !== 2 || !validMime(ref.mime) || !mediaObjectPath(track, ref.sha256, ref.mime)) ||
          new Set(requested.map(ref => ref.sha256 + ':' + ref.mime)).size !== requested.length) {
        return reply({ error: 'Invalid image request.' }, 400)
      }
      // Reject anonymous/free media before reading configuration or GitHub assets.
      if (tier === '1') return reply({ error: 'UNLOCK FULL REVIEWER TO VIEW IMAGES' }, 403)
      {
        const authorization = request.headers.get('Authorization')
        if (!authorization?.startsWith('Bearer ')) return reply({ error: 'Sign in to view licensed diagrams.' }, 401)
        try {
          const configResponse = await env.ASSETS.fetch(new Request(new URL('/hyperion-public-config.json', url)))
          if (!configResponse.ok) throw new Error('Missing configuration.')
          const config = await configResponse.json() as Config
          if (config.supabaseUrl !== 'https://evnjoezffghtrzqacwcj.supabase.co' || !config.supabaseAnonKey) throw new Error('Invalid configuration.')
          const verified = await fetcher(config.supabaseUrl + '/functions/v1/question-bank', {
            method: 'POST',
            headers: { Authorization: authorization, apikey: config.supabaseAnonKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'github-delivery-access', track, freeOnly: false, deliveryRoot: GITHUB_BANK_ROOT }),
            signal: AbortSignal.timeout(15000)
          })
          if (!verified.ok) return reply({ error: 'A current track license is required for this diagram.' }, [401,403].includes(verified.status) ? verified.status : 503)
          const grant = await verified.json() as { allowed?: boolean; track?: string; access?: string }
          if (grant.allowed !== true || grant.track !== track || (grant.access !== 'admin' && grant.access !== 'licensed')) return reply({ error: 'A current track license is required.' }, 403)
        } catch { return reply({ error: 'Could not verify image access.' }, 503) }
      }
      try {
        const release = await source.release()
        const key = release.revision + ':' + track
        let refs = publishedImageRefs.get(key)
        if (!refs) {
          const found = new Set<string>()
          for (const path of SOURCE_ASSETS.filter(path => sourceInfo(path)?.track === track)) {
            const text = await source.read(path, release, false)
            for (const question of toSearchQuestions(path, text)) {
              const attachments = Array.isArray(question.imageAttachments) ? question.imageAttachments : []
              for (const ref of attachments) if (validQuestionImageRef(ref)) found.add(ref.sha256 + ':' + ref.mime)
            }
          }
          refs = found
          publishedImageRefs.set(key, refs)
          while (publishedImageRefs.size > 10) publishedImageRefs.delete(publishedImageRefs.keys().next().value!)
        }
        if (requested.some(ref => !refs.has(ref.sha256 + ':' + ref.mime))) return reply({ error: 'This diagram is not included in the selected reviewer pool.' }, 404)
        if (batch) {
          const images = await Promise.all(requested.map(async ref => {
            if (!validMime(ref.mime)) throw new Error('Invalid image MIME.')
            const bytes = await readGithubQuestionImage(fetcher, track, ref.sha256, ref.mime)
            let binary = ''
            for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
            return { ...ref, data: btoa(binary) }
          }))
          return reply({ images })
        }
        const ref = requested[0]
        if (!validMime(ref.mime)) throw new Error('Invalid image MIME.')
        const bytes = await readGithubQuestionImage(fetcher, track, ref.sha256, ref.mime)
        return new Response(Uint8Array.from(bytes), { headers: {
          'Content-Type': ref.mime, 'Content-Length': String(bytes.length),
          'X-Hyperion-Media-SHA256': ref.sha256, 'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store'
        } })
      } catch { return reply({ error: 'The published diagram could not be verified. The existing offline copy remains safe.' }, 503) }
    }

    // Android may request a *single* encrypted, immutable source file after
    // checking the small server manifest. Unlike public free-question pages,
    // every encrypted-source request requires a freshly verified paid license.
    // Verify the ciphertext against the pinned GitHub release before returning
    // any bytes; never disclose repository credentials or bypass authorization
    // with an edge cache.
    if (url.pathname === '/api/question-bank/encrypted-source') {
      if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
      if (Number(request.headers.get('Content-Length')) > 4096) return reply({ error: 'Request is too large.' }, 413)
      let body: { track?: string; path?: string; bankRevision?: string }
      try {
        body = JSON.parse(new TextDecoder().decode(await readBounded(request.body, 4096)))
      } catch { return reply({ error: 'Invalid source download request.' }, 400) }
      const path = body?.path
      const track = body?.track
      const info = typeof path === 'string' ? sourceInfo(path) : null
      if (!info || !SOURCE_ASSETS.includes(path!) || track !== info.track ||
          typeof body.bankRevision !== 'string' || !/^[a-f0-9]{40}$/.test(body.bankRevision)) {
        return reply({ error: 'Invalid question-bank source.' }, 400)
      }
      const authorization = request.headers.get('Authorization')
      if (!authorization?.startsWith('Bearer ')) return reply({ error: 'A current signed-in license is required.' }, 401)
      try {
        const configuration = await env.ASSETS.fetch(new Request(new URL('/hyperion-public-config.json', url)))
        if (!configuration.ok) throw new Error('Missing authorization configuration.')
        const config = await configuration.json() as Config
        if (config.supabaseUrl !== 'https://evnjoezffghtrzqacwcj.supabase.co' || !config.supabaseAnonKey) {
          throw new Error('Invalid authorization configuration.')
        }
        const verified = await fetcher(config.supabaseUrl + '/functions/v1/question-bank', {
          method: 'POST',
          headers: { Authorization: authorization, apikey: config.supabaseAnonKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'github-delivery-access', track, freeOnly: false, deliveryRoot: GITHUB_BANK_ROOT }),
          signal: AbortSignal.timeout(15000)
        })
        if (!verified.ok) return reply({
          error: verified.status === 401 || verified.status === 403
            ? 'A current license is required for this track.' : 'Could not verify question access.'
        }, verified.status === 401 || verified.status === 403 ? verified.status : 503)
        const grant = await verified.json() as { allowed?: boolean; track?: string; access?: string }
        if (grant.allowed !== true || grant.track !== track ||
            (grant.access !== 'admin' && grant.access !== 'licensed')) {
          return reply({ error: 'Could not verify question access.' }, 503)
        }
        const release = await source.release()
        if (release.revision !== body.bankRevision) return reply({ error: 'The bank release changed. Retry the version check.' }, 409)
        const file = release.files.find(item => item.path === path)
        if (!file || file.bytes <= 28 || file.bytes > 1048576 ||
            !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error('Invalid release metadata.')
        const upstream = await fetcher(githubBankRequest(path!, release.revision, readToken))
        if (!upstream.ok) throw new Error('The source is unavailable.')
        const bytes = await readBounded(upstream.body, 1048576)
        if (bytes.length !== file.bytes || await sha256(bytes) !== file.sha256) {
          throw new Error('Question-bank source integrity check failed.')
        }
        return new Response(bytes, { status: 200, headers: {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'private, no-store',
          'X-Hyperion-Bank-Revision': release.revision,
          'X-Hyperion-Source-SHA256': file.sha256,
          'X-Hyperion-Source-Bytes': String(file.bytes),
          'X-Content-Type-Options': 'nosniff'
        } })
      } catch {
        return reply({ error: 'Encrypted question-bank delivery is temporarily unavailable; the existing offline bank is preserved.' }, 503)
      }
    }

    if (url.pathname !== '/api/question-bank/questions') return env.ASSETS.fetch(request)
    if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
    if (Number(request.headers.get('Content-Length')) > 8192) return reply({ error: 'Request is too large.' }, 413)
    let body: { track?: string; competenceId?: string; part?: number | null; offset?: number; limit?: number; randomSample?: boolean; freeOnly?: boolean; includeCanonicalIds?: boolean; bankRevision?: string }
    try {
      const raw = await request.text()
      if (raw.length > 8192) return reply({ error: 'Request is too large.' }, 413)
      body = JSON.parse(raw)
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({ error: 'Invalid question request.' }, 400)
    } catch { return reply({ error: 'Invalid question request.' }, 400) }
    const track = body.track || '', competence = body.competenceId || ''
    const offset = body.offset ?? 0, limit = body.limit ?? 100, part = body.part ?? null
    const random = body.randomSample === true, freeOnly = body.freeOnly === true
    if (!['DECK_OIC_NW', 'GMDSS_GOC', 'ENGINE_OIC_EW', 'DECK_MGT', 'ENGINE_MGT'].includes(track) || !/^C\d+$/.test(competence) || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200 || (part !== null && (!Number.isSafeInteger(part) || part < 1)) || (random && offset !== 0)) return reply({ error: 'Invalid question range.' }, 400)
    try {
      // Free Reviewer is a public, deterministic subset from immutable GitHub
      // assets. It needs neither Supabase Auth nor a license lookup. Removing
      // that redundant verification avoids Supabase egress/invocations for all
      // guest and signed-in free question pages. Paid requests still verify
      // live entitlements before reading any question bytes, with no caching.
      let access: 'free-sample' | 'admin' | 'licensed' = 'free-sample'
      if (!freeOnly) {
        const configuration = await env.ASSETS.fetch(new Request(new URL('/hyperion-public-config.json', url)))
        if (!configuration.ok) throw new Error('Public configuration unavailable.')
        const config = await configuration.json() as Config
        if (config.supabaseUrl !== 'https://evnjoezffghtrzqacwcj.supabase.co' || typeof config.supabaseAnonKey !== 'string' || !config.supabaseAnonKey) throw new Error('Invalid public configuration.')
        const headers = new Headers({ 'Content-Type': 'application/json', apikey: config.supabaseAnonKey })
        const authorization = request.headers.get('Authorization')
        if (authorization) headers.set('Authorization', authorization)
        // Paid checks are never cached: the backend resolves Auth and current entitlement.
        const verified = await fetcher(`${config.supabaseUrl}/functions/v1/question-bank`, { method: 'POST', headers, body: JSON.stringify({ action: 'github-delivery-access', track, freeOnly: false, deliveryRoot: GITHUB_BANK_ROOT }), signal: AbortSignal.timeout(15000) })
        if (!verified.ok) return reply({ error: verified.status === 401 || verified.status === 403 ? 'An active license is required for this track.' : 'Could not verify question access.' }, verified.status === 401 || verified.status === 403 ? verified.status : 503)
        const grant = await verified.json() as { allowed?: boolean; track?: string; access?: string }
        if (grant.allowed !== true || grant.track !== track || (grant.access !== 'admin' && grant.access !== 'licensed')) return reply({ error: 'Could not verify question access.' }, 503)
        access = grant.access
      }
      const release = await source.release()
      if (body.bankRevision && body.bankRevision !== release.revision) return reply({ error: 'The question bank changed. Reload this question set and retry.' }, 409)
      const paths = SOURCE_ASSETS.filter(path => { const info = sourceInfo(path); return info?.track === track && info.competenceId === competence && (part === null || info.part === part) }).sort((a, b) => (sourceInfo(a)?.part ?? 0) - (sourceInfo(b)?.part ?? 0))
      const questions: Record<string, unknown>[] = []
      for (const path of paths) {
        const text = await source.read(path, release)
        questions.push(...questionsForDelivery(path, text, freeOnly, body.includeCanonicalIds === true))
      }
      if (random) for (let index = questions.length - 1; index > 0; index--) { const next = Math.floor(Math.random() * (index + 1)); [questions[index], questions[next]] = [questions[next], questions[index]] }
      return reply({ questions: questions.slice(offset, offset + limit), totalCount: questions.length, offset, limit, access, source: 'github', bankRevision: release.revision })
    } catch { return reply({ error: 'The GitHub question bank could not be loaded. Your saved study data is preserved; retry when connected.' }, 503) }
  }
}

let worker: ReturnType<typeof createBankWorker> | undefined
export default { fetch: (request: Request, env: Env) => {
  worker ??= createBankWorker(fetch, typeof caches === 'undefined' ? undefined : (caches as CacheStorage & { default?: Cache }).default)
  return worker(request, env)
} }
