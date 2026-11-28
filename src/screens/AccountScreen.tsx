import { createPaymentPollingState, pendingPaymentCheckoutIds, startPaymentPolling } from '../lib/paymentPolling'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import AccountSectionTabs from '../components/AccountSectionTabs'
import type { Session } from '@supabase/supabase-js'
import { PAID_PRODUCTS, supabase, supabaseConfigured } from '../lib/supabase'
import BondStoreCardContent from '../components/BondStoreCardContent'
import { ManualCheckoutNotice, ManualCheckoutRequestList } from '../components/ManualCheckoutStatus'
import { pendingManualTracks } from '../lib/manualCheckoutClaims'
import { useManualCheckoutClaims } from '../hooks/useManualCheckoutClaims'
import { withPageLoading } from '../lib/pageLoading'
import type { LicenseTerm, PaidTrack } from '../lib/supabase'
import { useLicenseStore } from '../stores/licenseStore'
import { getCachedOfflineEntitlementSnapshot, type CachedOfflineEntitlementSnapshot } from '../lib/offlineQuestionCache'
import { getAccountLicenseEmptyMode, getAccountLicenseVisibleRows, getAccountOrderRows } from '../lib/accountLicenseOverview.mjs'
import { canPerformPwaPaymentAction, PWA_PURCHASE_PAUSE_NOTICE } from '../lib/pwaPurchaseAvailability'
import { useOfflineAdminAccess } from '../hooks/useOfflineAdminAccess'
import { useWebsiteCheckoutAvailability } from '../hooks/useWebsiteCheckoutAvailability'
import { hasTrackCategory, parseTrackCategory, toggleTrackCategory, TRACK_CATEGORIES, type TrackCategory } from '../lib/accountTrackCategory'
import TrackCategoryBadge from '../components/TrackCategoryBadge'

type Order = {
  id: string
  product_code: string
  license_term: LicenseTerm
  amount_php: number
  status: string
  payment_reference: string | null
  payment_method: string | null
  customer_name: string | null
  customer_company: string | null
  customer_school: string | null
  created_at: string
  paid_at: string | null
  checkout_batch_id: string | null
}
type OwnedTrack = { product_code: string; order_id: string | null; license_term: LicenseTerm | null; status: string; granted_at: string; expires_at: string | null; renewed_at: string | null; source?: 'website' | 'google_play' | 'lifetime'; lifetimeProvider?: 'paymongo' | 'google_play' | 'admin' | 'manual' }
type BasketItem = { code: PaidTrack; term: LicenseTerm }

// Owner-bound in-memory display cache for this browser session. These rows are
// informational only: server-side question/download/payment authorization never
// relies on them. Explicit Sync, purchase confirmation and sign-out invalidate it.
const accountOverviewCache = new Map<string, { entitlementRows: OwnedTrack[]; orders: Order[]; fetchedAt: number }>()
if (typeof window !== 'undefined') {
  window.addEventListener('hyperion:license-server-refreshed', (event) => {
    const owner = (event as CustomEvent<{ userId?: string }>).detail?.userId
    if (owner) accountOverviewCache.delete(owner)
  })
}

function safeAccountError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : ''
  if (!message || /supabase|postgrest|postgres|sqlstate|provider credentials|redirect settings|edge function|row[- ]level security|\bpgrst\b|\bjwt\b|database schema|relation .* does not exist|violates .* constraint/i.test(message)) return fallback
  return message
}

function isMissingGooglePlayEntitlementsTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { code?: unknown; message?: unknown }
  if (candidate.code !== 'PGRST205' || typeof candidate.message !== 'string') return false
  const message = candidate.message.toLowerCase()
  return message.includes('google_play_entitlements') && message.includes('schema cache')
}

async function edgeFunctionErrorMessage(error: unknown): Promise<string | null> {
  if (!error || typeof error !== 'object' || !('context' in error)) return null
  const context = (error as { context?: unknown }).context
  if (!(context instanceof Response)) return null
  try {
    const payload = await context.clone().json() as { error?: unknown }
    return typeof payload.error === 'string' && payload.error.trim() ? payload.error : null
  } catch {
    return null
  }
}
function licenseExpiryDetails(value: string | null, now = Date.now()) {
  if (!value) return { state: 'unknown' as const, label: 'Expiry date unavailable', daysRemaining: null as number | null }
  const expiresAt = Date.parse(value)
  if (!Number.isFinite(expiresAt)) return { state: 'unknown' as const, label: 'Expiry date unavailable', daysRemaining: null as number | null }
  if (expiresAt <= now) return { state: 'expired' as const, label: `Expired on ${new Date(expiresAt).toLocaleDateString()}`, daysRemaining: 0 }
  const hoursRemaining = Math.ceil((expiresAt - now) / (60 * 60 * 1000))
  const daysRemaining = Math.ceil(hoursRemaining / 24)
  const label = hoursRemaining < 24
    ? 'Expires in less than a day'
    : `Expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`
  return { state: daysRemaining <= 7 ? 'soon' as const : 'active' as const, label, daysRemaining }
}
function isCurrentLicense(item: OwnedTrack, now = Date.now()) {
  const expiresAt = item.expires_at ? Date.parse(item.expires_at) : 0
  return item.status === 'active' && Number.isFinite(expiresAt) && expiresAt > now
}
function SavedOfflineLicenseRows({ snapshot }: { snapshot: CachedOfflineEntitlementSnapshot }) {
  if (snapshot.isAdmin) return <p role="status">Administrator access · All reviewer tracks available offline.</p>
  return <>{PAID_PRODUCTS.filter(item => snapshot.trackExpiries[item.trackLabel as keyof typeof snapshot.trackExpiries]).map(item =>
    <div key={item.code} style={{ padding: '.75rem 0', borderBottom: '1px solid var(--border)' }}>
      <strong>✓ {item.label}</strong>
      <div style={{ color: 'var(--text-muted)', fontSize: '.86rem', marginTop: '.25rem' }}>
        {new Date(snapshot.trackExpiries[item.trackLabel as keyof typeof snapshot.trackExpiries]!).getUTCFullYear() >= 9999
          ? 'LIFETIME ACCESS · No subscription renewal'
          : 'ACTIVE · Valid until ' + new Date(snapshot.trackExpiries[item.trackLabel as keyof typeof snapshot.trackExpiries]!).toLocaleString()}
      </div>
    </div>)}</>
}
export default function AccountScreen({ children }: { children?: React.ReactNode }) {
  const isLayout = children !== undefined
  const navigate = useNavigate()
  const location = useLocation()
  const { pathname } = location
  const checkoutPath = /^\/(?:checkout|basket)\/?$/i.test(pathname)
  const [params] = useSearchParams()
  const [accountTab, setAccountTab] = useState<'licenses' | 'payments' | 'delete'>(() => params.get('tab') === 'licenses' ? 'licenses' : params.get('tab') === 'delete' ? 'delete' : 'payments')
  useEffect(() => { setAccountTab(params.get('tab') === 'licenses' ? 'licenses' : params.get('tab') === 'delete' ? 'delete' : 'payments') }, [params])
  const [session, setSession] = useState<Session | null>(null)
  const currentAccountIdRef = useRef<string | null>(null)
  currentAccountIdRef.current = session?.user.id ?? null
  const { claims: manualClaims, error: manualClaimsError, reload: reloadManualClaims } = useManualCheckoutClaims(session?.user.id)
  const approvalRefreshRef = useRef('')
  const pendingManualCodes = pendingManualTracks(manualClaims)
  const [sessionChecked, setSessionChecked] = useState(!supabase)
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine)
  const offlineAdmin = useOfflineAdminAccess(!online, session?.user.id)
  // License access and account authentication have different lifetimes. A
  // verified device-bound offline pass must not be described as a guest login.
  const licenseOwnerId = useLicenseStore(state => state.entitlementUserId)
  const savedLicenseActive = useLicenseStore(state =>
    state.entitlementsVerified && (state.isAllAccessUnlocked || state.cloudTrackIds.length > 0))
  // A signed, current device license is meaningful even when network detection
  // says "online" and Supabase Auth is still waiting for a token refresh.
  const hasSavedOfflineAccess = !session && savedLicenseActive && Boolean(licenseOwnerId)
  const hasMatchingSavedLicense = savedLicenseActive && Boolean(licenseOwnerId) && (!session || session.user.id === licenseOwnerId)
  const [offlineSnapshot, setOfflineSnapshot] = useState<CachedOfflineEntitlementSnapshot | null>(null)
  const [basket, setBasket] = useState<BasketItem[]>(() => {
    try {
      const raw = localStorage.getItem('hyperion-account-basket-v1')
      const saved: unknown = raw ? JSON.parse(raw) : []
      if (!Array.isArray(saved)) return []
      const normalized: BasketItem[] = saved.flatMap((entry: unknown) => {
        if (typeof entry === 'string' && PAID_PRODUCTS.some(item => item.code === entry)) {
          return [{ code: entry as PaidTrack, term: 'year' as const }]
        }
        if (!entry || typeof entry !== 'object') return []
        const item = entry as { code?: unknown; term?: unknown }
        if (typeof item.code !== 'string' || !PAID_PRODUCTS.some(product => product.code === item.code)) return []
        const term: LicenseTerm = item.term === 'week' || item.term === 'month' || item.term === 'year' ? item.term : 'year'
        return [{ code: item.code as PaidTrack, term }]
      })
      return [...new Map(normalized.map(item => [item.code, item] as const)).values()]
    } catch {
      return []
    }
  })
  const [fullName, setFullName] = useState('')
  const [company, setCompany] = useState('')
  const [school, setSchool] = useState('')
  const [trackCategory, setTrackCategory] = useState<TrackCategory | ''>('')
  const [savedTrackCategory, setSavedTrackCategory] = useState<TrackCategory | ''>('')
  const [profileExpanded, setProfileExpanded] = useState(() => typeof window === 'undefined' || !window.matchMedia('(max-width: 800px)').matches)
  const [savedProfile, setSavedProfile] = useState({ fullName: '', company: '', school: '' })
  const profileHasChanges = fullName.trim() !== savedProfile.fullName.trim()
    || company.trim() !== savedProfile.company.trim()
    || school.trim() !== savedProfile.school.trim()
    || trackCategory !== savedTrackCategory
  const [profileFeedback, setProfileFeedback] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const checkoutAvailability = useWebsiteCheckoutAvailability(!isLayout && accountTab === 'payments')
  const canBuyOnWebsite = isAdmin || (checkoutAvailability.checked && canPerformPwaPaymentAction('buy', checkoutAvailability.enabled))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [deletionSuccess, setDeletionSuccess] = useState(false)
  const [signedOutSuccess, setSignedOutSuccess] = useState(false)
  const [successClosing, setSuccessClosing] = useState(false)
  const keepSuccessBackdropRef = useRef(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [licenseDisplay, setLicenseDisplay] = useState<{ userId: string; owned: OwnedTrack[]; inactiveLicenses: OwnedTrack[] } | null>(null)
  const { owned, inactiveLicenses } = getAccountLicenseVisibleRows(session?.user.id ?? null, licenseDisplay)
  const [licenseOverviewRead, setLicenseOverviewRead] = useState<{ userId: string; failed: boolean } | null>(null)
  const [renewalGraceUntil, setRenewalGraceUntil] = useState<string | null>(null)
  const [selectedTerms, setSelectedTerms] = useState<Record<PaidTrack, LicenseTerm>>(() => Object.fromEntries(PAID_PRODUCTS.map(item => [item.code, basket.find(entry => entry.code === item.code)?.term ?? 'year'])) as Record<PaidTrack, LicenseTerm>)
  const [selectedLifetime, setSelectedLifetime] = useState<Partial<Record<PaidTrack, boolean>>>({})
  const [expandedStorePerks, setExpandedStorePerks] = useState<PaidTrack | null>(null)
  const [accountOrders, setAccountOrders] = useState<{ userId: string; rows: Order[] } | null>(null)
  const orders = getAccountOrderRows(session?.user.id ?? null, accountOrders)
  const [pendingLifetimeOrders, setPendingLifetimeOrders] = useState<Array<{id: string; product_code: string}>>([])
  const [lifetimeRefreshRevision, setLifetimeRefreshRevision] = useState(0)
  const refreshCloudEntitlements = useLicenseStore(s => s.refreshCloudEntitlements)
  const entitlementExpiryRevision = useLicenseStore(s => s.entitlementExpiryRevision)
  const licenseEmptyMode = getAccountLicenseEmptyMode({
    accountUserId: session?.user.id ?? null,
    overviewRead: licenseOverviewRead,
    signedLicenseUserId: licenseOwnerId,
    savedSnapshotUserId: offlineSnapshot?.userId ?? null,
    savedLicenseActive
  })
  useEffect(() => {
    let active = true
    if (!hasMatchingSavedLicense || !licenseOwnerId) {
      setOfflineSnapshot(null)
      return
    }
    // Only the signed owner/expiry claims can supply offline license details.
    // This is local cryptographic verification, not a Supabase request.
    void getCachedOfflineEntitlementSnapshot(licenseOwnerId)
      .then(snapshot => { if (active) setOfflineSnapshot(snapshot?.userId === licenseOwnerId ? snapshot : null) })
      .catch(() => { if (active) setOfflineSnapshot(null) })
    return () => { active = false }
  }, [hasMatchingSavedLicense, licenseOwnerId, entitlementExpiryRevision])
  useEffect(() => {
    // Checkout owns cart persistence when this screen supplies only the profile layout.
    if (isLayout) return
    try {
      if (basket.length) localStorage.setItem('hyperion-account-basket-v1', JSON.stringify(basket))
      else localStorage.removeItem('hyperion-account-basket-v1')
    } catch { /* basket remains available for this page session */ }
  }, [basket, isLayout])

  const buyNow = (code: PaidTrack, term: LicenseTerm) => {
    if (!canBuyOnWebsite || !sessionChecked) return
    const nextItem: BasketItem = { code, term }
    const availableBasket = basket.filter(item => !pendingManualCodes.has(item.code))
    const nextBasket = availableBasket.some(item => item.code === code)
      ? availableBasket.map(item => item.code === code ? nextItem : item)
      : [...availableBasket, nextItem]
    try {
      if (nextBasket.length) localStorage.setItem('hyperion-account-basket-v1', JSON.stringify(nextBasket))
    } catch {
      // A Google redirect would discard an unsaved guest selection.
      if (!session) {
        setMessage('Your browser could not save this selection. Allow site storage and try again.')
        return
      }
    }
    setBasket(nextBasket)
    if (!session) {
      void signInWithGoogle('/checkout')
      return
    }
    navigate('/checkout')
  }
  const clearBasketItems = (codes: string[]) => setBasket(current => current.filter(item => !codes.includes(item.code)))

  // Historic pending PayMongo Lifetime orders can still be cancelled safely;
  // new Lifetime payments use the same server-controlled QR checkout as subscriptions.
  useEffect(() => {
    if (!session?.user.id || isLayout || !supabase) {
      setPendingLifetimeOrders([])
      return
    }
    const client = supabase
    const ownerId = session.user.id
    let active = true
    const load = async () => {
      const pending = await client.from('lifetime_orders').select('id,product_code')
        .eq('user_id', ownerId).eq('status','pending').limit(10)
      if (!active) return
      setPendingLifetimeOrders(pending.error ? [] : pending.data ?? [])
    }
    void load()
    return () => { active = false }
  }, [session?.user.id, lifetimeRefreshRevision, isLayout])

  const buyLifetime = (code: PaidTrack) => {
    if (!canBuyOnWebsite || !sessionChecked) return
    if (!PAID_PRODUCTS.some(product => product.code === code)) return
    const path = `/checkout?lifetime_product=${encodeURIComponent(code)}`
    if (!session) {
      void signInWithGoogle(path)
      return
    }
    navigate(path)
  }
  const cancelLifetimeCheckout = async (orderId: string) => {
    if (!supabase || busy) return
    setBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke('create-lifetime-checkout', {
        body: { action: 'cancel', orderId }
      })
      if (error || data?.status !== 'cancelled') {
        throw new Error((await edgeFunctionErrorMessage(error)) || data?.error || 'The former checkout provider did not confirm cancellation.')
      }
      setLifetimeRefreshRevision(v => v + 1)
      setMessage('The earlier Lifetime checkout was cancelled. No Lifetime license was added.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not safely cancel the checkout.')
    } finally { setBusy(false) }
  }

  useEffect(() => {
    const client = supabase
    if (!client) return
    let mounted = true
    let authEventRevision = 0
    let pending: Promise<void> | null = null

    // Auth events are authoritative for the UI. A slower getSession() (for
    // example after an iOS PWA wakes from sleep) must never overwrite a later
    // SIGNED_IN/TOKEN_REFRESHED with an older null session.
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return
      authEventRevision++
      if (event === 'SIGNED_OUT') accountOverviewCache.clear()
      // Preserve the sign-out confirmation until the user dismisses it.
      if (nextSession || !keepSuccessBackdropRef.current) setSession(nextSession)
      setSessionChecked(true)
    })

    const checkSavedSession = () => {
      if (pending) return pending
      const lookupRevision = authEventRevision
      const task = client.auth.getSession().then(({ data, error }) => {
        if (!mounted || authEventRevision !== lookupRevision || error) return
        if (data.session || !keepSuccessBackdropRef.current) setSession(data.session)
      }).catch(() => {
        // Offline or failed refresh is not a deliberate logout. The existing
        // signed local license is shown independently, not erased.
      }).finally(() => {
        if (mounted) setSessionChecked(true)
      })
      pending = task
      void task.finally(() => { if (pending === task) pending = null })
      return task
    }
    void checkSavedSession()
    // A guest account screen needn't poll Auth. When a disconnected device
    // reconnects, ask the existing client once to restore its saved session.
    const onReconnect = () => { setOnline(true); void checkSavedSession() }
    const onDisconnect = () => setOnline(false)
    window.addEventListener('online', onReconnect)
    window.addEventListener('offline', onDisconnect)
    const fallback = window.setTimeout(() => {
      if (mounted) setSessionChecked(true)
    }, 5000)

    return () => {
      mounted = false
      window.clearTimeout(fallback)
      window.removeEventListener('online', onReconnect)
      window.removeEventListener('offline', onDisconnect)
      listener.subscription.unsubscribe()
    }
  }, [])


  useEffect(() => {
    const metadata = session?.user.user_metadata ?? {}
    const identityNames = (session?.user.identities ?? [])
      .filter(identity => identity.provider === 'google')
      .map(identity => {
        const data = identity.identity_data as Record<string, unknown> | null
        return data?.full_name ?? data?.name
      })
    const metadataGivenName = [metadata.given_name, metadata.family_name]
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .join(' ')
    const emailName = (session?.user.email?.split('@')[0] ?? '')
      .replace(/[._+-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, letter => letter.toUpperCase())
    const nameCandidate = [
      metadata.full_name,
      metadata.name,
      metadataGivenName,
      ...identityNames,
      emailName,
    ].find((value): value is string => typeof value === 'string' && value.trim().length > 0)
    const resolvedFullName = nameCandidate?.trim() ?? ''
    const resolvedCompany = typeof metadata.company === 'string' ? metadata.company : ''
    const resolvedSchool = typeof metadata.school === 'string' ? metadata.school : ''
    setFullName(resolvedFullName)
    setCompany(resolvedCompany)
    setSchool(resolvedSchool)
    setSavedProfile({ fullName: resolvedFullName, company: resolvedCompany, school: resolvedSchool })
  }, [session?.user.id])
  useEffect(() => {
    const category = parseTrackCategory(session?.user.user_metadata?.track_category) || ''
    setTrackCategory(category)
    setSavedTrackCategory(category)
  }, [session?.user.id, session?.user.user_metadata?.track_category])
  useEffect(() => {
    if (!online || !supabase || !session) { setIsAdmin(false); return }
    let active = true
    void supabase.functions.invoke('admin-payment-review', { body: { action: 'check-admin' } })
      .then(({ data, error }) => { if (active) setIsAdmin(!error && data?.isAdmin === true) })
      .catch(() => { if (active) setIsAdmin(false) })
    return () => { active = false }
  }, [online, session?.user.id])
  const cancelProfileChanges = () => {
    setFullName(savedProfile.fullName)
    setCompany(savedProfile.company)
    setSchool(savedProfile.school)
    setTrackCategory(savedTrackCategory)
    setMessage('')
    setProfileFeedback('Changes discarded.')
  }
  const saveProfile = async () => withPageLoading('Saving profile', async () => {
    if (!supabase || !session || !profileHasChanges) return
    if (!fullName.trim()) { setProfileFeedback('Please enter your full name.'); return }
    if (!trackCategory) { setProfileFeedback('Please choose your track category.'); return }
    setBusy(true); setMessage('Saving your profile…'); setProfileFeedback('Saving changes…')
    try {
      const { data, error } = await supabase.auth.updateUser({ data: { full_name: fullName.trim(), company: company.trim(), school: school.trim(), track_category: trackCategory } })
      if (error) throw error
      if (data.user) setSession(current => current ? { ...current, user: data.user! } : current)
      setSavedProfile({ fullName: fullName.trim(), company: company.trim(), school: school.trim() })
      setSavedTrackCategory(trackCategory)
      setMessage('Your profile has been saved.')
      setProfileFeedback('Your profile has been saved.')
    } catch { setMessage('Unable to save profile details. Please try again.'); setProfileFeedback('Unable to save profile details. Please try again.') }
    finally { setBusy(false) }
  })
  const refreshAccount = async (quiet = false, refreshEntitlements = false) => {
    if (isLayout) return
    const loadAccount = async () => {
    if (!supabase || !session?.user.id) { setLicenseDisplay(null); setAccountOrders(null); setRenewalGraceUntil(null); setLicenseOverviewRead(null); return }
    const ownerId = session.user.id
    // Explicit Sync and verified payment refresh the signed grant FIRST. That
    // invalidates previously displayed rows before retrieving fresh details.
    if (refreshEntitlements) await refreshCloudEntitlements()
    if (currentAccountIdRef.current !== ownerId) return
    const fetchedAt = Date.now()
    const cached = refreshEntitlements ? undefined : accountOverviewCache.get(ownerId)
    if (cached) {
      const now = Date.now()
      const active = cached.entitlementRows.filter(row => isCurrentLicense(row, now))
      const inactive = cached.entitlementRows.filter(row => !isCurrentLicense(row, now))
      const latestExpired = cached.entitlementRows.reduce((latest, row) => {
        if (row.status === 'revoked') return latest
        const expiry = row.expires_at ? Date.parse(row.expires_at) : 0
        return Number.isFinite(expiry) && expiry > 0 && expiry <= now ? Math.max(latest, expiry) : latest
      }, 0)
      const graceUntil = latestExpired + 30 * 24 * 60 * 60 * 1000
      setLicenseDisplay({ userId: ownerId, owned: active, inactiveLicenses: inactive })
      setAccountOrders({ userId: ownerId, rows: cached.orders })
      setRenewalGraceUntil(active.length === 0 && latestExpired > 0 && graceUntil > now ? new Date(graceUntil).toISOString() : null)
      setLicenseOverviewRead({ userId: ownerId, failed: false })
      return
    }
    const orderColumns = 'id,product_code,license_term,amount_php,status,payment_reference,payment_method,customer_name,customer_company,customer_school,created_at,paid_at,checkout_batch_id'
    const [entitlements, playEntitlements, lifetimeEntitlements, orderResult] = await Promise.all([
      supabase.from('entitlements')
        .select('product_code,order_id,license_term,status,granted_at,expires_at,renewed_at')
        .eq('user_id', session.user.id),
      supabase.from('google_play_entitlements')
        .select('product_code,status,granted_at,expires_at,updated_at')
        .eq('user_id', session.user.id),
      supabase.from('lifetime_entitlements')
        .select('product_code,provider,status,purchased_at,revoked_at')
        .eq('user_id', session.user.id),
      supabase.from('orders')
        .select(orderColumns)
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(50),
    ])
    if (currentAccountIdRef.current !== ownerId) return

    // The Google Play table is optional until its backend migration is released.
    // Ignore only PostgREST's exact missing-table/schema-cache response.
    const playTableMissing = isMissingGooglePlayEntitlementsTable(playEntitlements.error)
    const entitlementError = entitlements.error || (playTableMissing ? null : playEntitlements.error) || lifetimeEntitlements.error
    const mergeNow = Date.now()
    const fetchedEntitlements: OwnedTrack[] = [
      ...((entitlements.data ?? []) as Omit<OwnedTrack, 'source'>[]).map(row => ({ ...row, source: 'website' as const })),
      ...((playTableMissing ? [] : (playEntitlements.data ?? [])).map(row => ({
        product_code: row.product_code,
        order_id: null,
        license_term: null,
        status: row.status,
        granted_at: row.granted_at,
        expires_at: row.expires_at,
        renewed_at: row.updated_at,
        source: 'google_play' as const,
      }))),
      ...((lifetimeEntitlements.data ?? []).map(row => ({
        product_code: row.product_code,
        order_id: null,
        license_term: null,
        status: row.status,
        granted_at: row.purchased_at,
        expires_at: '9999-12-31T23:59:59Z',
        renewed_at: row.revoked_at,
        source: 'lifetime' as const,
        lifetimeProvider: row.provider as OwnedTrack['lifetimeProvider'],
      })))
    ]
    // Preserve the last known license display during network outages, then re-evaluate expiry locally.
    const entitlementRows = !entitlementError
      ? Array.from(fetchedEntitlements.reduce((map, row) => {
          const previous = map.get(row.product_code)
          if (!previous) {
            map.set(row.product_code, row)
            return map
          }
          const rowIsCurrent = isCurrentLicense(row, mergeNow)
          const previousIsCurrent = isCurrentLicense(previous, mergeNow)
          if ((rowIsCurrent && !previousIsCurrent) ||
              (rowIsCurrent === previousIsCurrent && Date.parse(row.expires_at || '') > Date.parse(previous.expires_at || ''))) {
            map.set(row.product_code, row)
          }
          return map
        }, new Map<string, OwnedTrack>()).values())
      : [...owned, ...inactiveLicenses]
    const now = Date.now()
    const activeLicenses = entitlementRows.filter(item => isCurrentLicense(item, now))
    const pastLicenses = entitlementRows
      .filter(item => !isCurrentLicense(item, now))
      .sort((a, b) => Date.parse(b.expires_at || '') - Date.parse(a.expires_at || ''))
    const latestExpiredAt = entitlementRows.reduce((latest, item) => {
      if (item.status === 'revoked') return latest
      const expiry = item.expires_at ? Date.parse(item.expires_at) : 0
      return Number.isFinite(expiry) && expiry > 0 && expiry <= now ? Math.max(latest, expiry) : latest
    }, 0)
    const graceUntil = latestExpiredAt + 30 * 24 * 60 * 60 * 1000
    setRenewalGraceUntil(activeLicenses.length === 0 && latestExpiredAt > 0 && graceUntil > now ? new Date(graceUntil).toISOString() : null)
    setLicenseDisplay({ userId: ownerId, owned: activeLicenses, inactiveLicenses: pastLicenses })
    setLicenseOverviewRead({ userId: ownerId, failed: Boolean(entitlementError) })
    if (entitlementError) {
      setMessage('Unable to refresh account details. Please try again.')
    }

    let linkedOrders: Order[] = []
    const linkedOrderIds = [...new Set(entitlementRows.map(item => item.order_id).filter(Boolean))]
    if (linkedOrderIds.length > 0) {
      const { data, error } = await supabase.from('orders').select(orderColumns).in('id', linkedOrderIds)
      if (currentAccountIdRef.current !== ownerId) return
      if (error) setMessage('Unable to refresh license transaction details. Please try again.')
      else linkedOrders = (data ?? []) as Order[]
    }

    if (orderResult.error) setMessage('Unable to refresh payment history. Please try again.')
    const recentOrders = (orderResult.data ?? []) as Order[]
    const combinedOrders = [...recentOrders, ...linkedOrders.filter(linked => !recentOrders.some(recent => recent.id === linked.id))]
    combinedOrders.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    setAccountOrders({ userId: ownerId, rows: combinedOrders })
    if (!entitlementError && !orderResult.error) {
      accountOverviewCache.set(ownerId, { entitlementRows, orders: combinedOrders, fetchedAt })
    }
    }
    return quiet ? loadAccount() : withPageLoading('Loading account and licenses', loadAccount)
  }
  useEffect(() => { void refreshAccount() }, [session?.user.id, isLayout])
  useEffect(() => {
    if (isLayout || !online || !session?.user.id) return
    const latestApproval = manualClaims.reduce((latest, claim) => claim.status === 'approved' && claim.reviewed_at
      ? Math.max(latest, Date.parse(claim.reviewed_at) || 0) : latest, 0)
    const cache = accountOverviewCache.get(session.user.id)
    if (!cache || latestApproval <= cache.fetchedAt) return
    const key = `${session.user.id}:${latestApproval}`
    if (approvalRefreshRef.current === key) return
    approvalRefreshRef.current = key
    void refreshAccount(true, true)
  }, [session?.user.id, manualClaims, isLayout, online])
  useEffect(() => {
    if (entitlementExpiryRevision > 0) void refreshAccount(true, false)
  }, [entitlementExpiryRevision, isLayout])

  // A checkout return triggers direct server-to-PayMongo verification. The return URL
  // itself grants nothing; only a paid session checked by the server or signed webhook can activate a license.
  useEffect(() => {
    if (isLayout) return
    const paymentState = params.get('payment')
    const orderId = params.get('order_id')
    if (!session) return
    if (!paymentState) return
    let cancelled = false

    if (paymentState === 'cancelled') {
      setMessage('Your earlier hosted checkout returned you to Hyperion. Leaving checkout does not close the payment session automatically. Use CANCEL CHECKOUT below before switching payment methods.')
      void refreshAccount()
      return () => { cancelled = true }
    }
    if (paymentState !== 'success') return

    setMessage('Returned from an earlier checkout. Verifying your payment with Hyperion…')
    const checkPayment = async () => {
      if (!supabase || !orderId) {
        await refreshAccount()
        if (!cancelled) setMessage('Your checkout return was received, but we could not verify an order from this link. Check Active licenses or refresh your order status.')
        return
      }

      let lastVerificationMessage = ''
      for (let attempt = 0; attempt < 6; attempt++) {
        const { data, error } = await supabase.functions.invoke('verify-checkout', { body: { orderId } })
        if (cancelled) return
        if (!error && data?.status === 'paid') {
          const paidCodes: string[] = Array.isArray(data.productCodes)
            ? data.productCodes
            : typeof data.productCode === 'string' ? [data.productCode] : []
          clearBasketItems(paidCodes)
          await refreshAccount(false, true)
          const purchased = paidCodes.map(code => PAID_PRODUCTS.find(item => item.code === code)?.label ?? code)
          if (!cancelled) setMessage(`Payment confirmed. Activated: ${purchased.join(', ')}. No manual approval is needed.`)
          return
        }
        if (error) lastVerificationMessage = (await edgeFunctionErrorMessage(error)) || 'Historical payment verification is temporarily unavailable.'
        else if (typeof data?.error === 'string') lastVerificationMessage = data.error
        else if (data?.status === 'pending') lastVerificationMessage = data.message || 'The earlier checkout provider has not confirmed payment yet.'
        if (attempt < 5) await new Promise(resolve => window.setTimeout(resolve, 1800))
      }

      await refreshAccount()
      if (!cancelled) setMessage(`${lastVerificationMessage || 'Payment is still awaiting provider confirmation.'} Hyperion will activate only the track attached to this paid order. Do not pay again. Use Refresh status to check again.`)
    }
    void checkPayment()
    return () => { cancelled = true }
  }, [session?.user.id, params, isLayout])
  // The return URL is informational; only the authenticated verifier can grant access.
  useEffect(() => {
    if (isLayout || !session || !supabase) return
    const state = params.get('lifetime_payment')
    const orderId = params.get('lifetime_order_id')
    if (!state) return
    let active = true
    if (state === 'cancelled') {
      setMessage('You returned from an earlier hosted checkout without confirming payment. Refresh or safely cancel the pending Lifetime checkout below.')
      setLifetimeRefreshRevision(v => v + 1)
      return
    }
    if (state !== 'success' || !orderId) return
    setMessage('Checking your earlier one-time payment with the provider…')
    const client = supabase
    const verify = async () => {
      let lastError = ''
      for (let attempt = 0; attempt < 5 && active; attempt++) {
        const { data, error } = await client.functions.invoke('verify-lifetime-checkout', { body: { orderId } })
        if (!active) return
        if (!error && data?.status === 'paid') {
          await refreshAccount(false, true)
          setLifetimeRefreshRevision(v => v + 1)
          if (active) setMessage('Lifetime payment confirmed. Your purchased track has been unlocked permanently for the supported lifetime of Hyperion.')
          return
        }
        if (data?.status === 'refunded' || data?.status === 'reconciliation_required') {
          setMessage('This earlier payment requires account support review. Do not pay again.')
          return
        }
        lastError = (await edgeFunctionErrorMessage(error)) || data?.error || data?.message || 'Payment confirmation is pending.'
        if (attempt < 4) await new Promise(resolve => window.setTimeout(resolve, 1500))
      }
      if (active) setMessage(lastError + ' Do not pay twice. Refresh the Lifetime checkout status or contact support.')
    }
    void verify()
    return () => { active = false }
  }, [session?.user.id, params, isLayout])

  const signInWithGoogle = async (checkoutReturnTo?: string) => {
    if (!supabase) {
      setMessage('Sign-in is temporarily unavailable. Please try again later.')
      return
    }

    const requestedReturnTo = checkoutReturnTo ?? `${location.pathname}${location.search}${location.hash}`
    const returnTo = requestedReturnTo.startsWith('/') && !requestedReturnTo.startsWith('//') ? requestedReturnTo : '/'
    try {
      localStorage.setItem('hyperion-oauth-return-to', JSON.stringify({
        path: returnTo,
        startedAt: Date.now(),
        mode: 'redirect',
      }))
    } catch {
      // The callback will fall back to the dashboard if browser storage is unavailable.
    }

    setBusy(true)
    setMessage('')
    try {
      // Let Supabase navigate this same tab to Google, then back to our callback.
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: 'https://hyperionmaritime.org/auth/callback',
          // Always show Google's account chooser instead of silently reusing the last account.
          queryParams: { prompt: 'select_account' },
        },
      })
      if (error) throw error
    } catch {
      try { localStorage.removeItem('hyperion-oauth-return-to') } catch { /* ignore */ }
      setMessage('Sign-in could not be completed. Please try again.')
      setBusy(false)
    }
  }

  const card: React.CSSProperties = { background: 'var(--bg-card)', border: '1px solid var(--border)', padding: '1rem', marginBottom: '1rem', borderRadius: 0 }
  const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 40, padding: '.45rem .55rem', marginTop: '.25rem', background: 'var(--bg-elevated)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 6, font: 'inherit', fontSize: '.85rem' }
  const label: React.CSSProperties = { display: 'block', marginTop: '.5rem', fontSize: '.8rem', lineHeight: 1.35 }
  const compactProfileLabel: React.CSSProperties = { ...label, marginTop: '.3rem', fontSize: '.77rem' }
  const compactProfileField: React.CSSProperties = { ...field, minHeight: 36, padding: '.32rem .5rem', marginTop: '.15rem', borderRadius: 0 }
  const pendingPayMongoOrders = orders.filter(order => order.status === 'pending' && order.payment_method === 'PayMongo Checkout')
  const pendingCheckoutIds = pendingPaymentCheckoutIds(orders)
  const paymentPolling = useRef<{ userId: string; state: ReturnType<typeof createPaymentPollingState> } | null>(null)

  // Keep checking pending PayMongo sessions while the user is in their account.
  // The signed webhook remains primary; this server-side verification is the automatic fallback.
  useEffect(() => {
    if (isLayout) return
    const client = supabase
    if (!session?.user.id) { paymentPolling.current = null; return }
    if (!client || !pendingCheckoutIds) return
    if (paymentPolling.current?.userId !== session.user.id) {
      paymentPolling.current = { userId: session.user.id, state: createPaymentPollingState() }
    }
    let active = true
    let checking = false
    const checkPending = async (isCurrent: () => boolean) => {
      if (checking) return
      checking = true
      try {
        const activated: string[] = []
        for (const orderId of pendingPaymentCheckoutIds(orders).split(',').filter(Boolean)) {
          if (!active) return
          if (!isCurrent()) break
          const { data, error } = await client.functions.invoke('verify-checkout', { body: { orderId } })
          if (!active) return
          if (error || data?.status !== 'paid') continue
          const codes: string[] = Array.isArray(data.productCodes)
            ? data.productCodes
            : typeof data.productCode === 'string' ? [data.productCode] : []
          activated.push(...codes)
        }
        if (active && activated.length) {
          const uniqueCodes = [...new Set(activated)]
          const labels = uniqueCodes.map(code => PAID_PRODUCTS.find(item => item.code === code)?.label ?? code)
          setMessage(`Payment confirmed automatically. Activated: ${labels.join(', ')}.`)
          clearBasketItems(uniqueCodes)
          await refreshAccount(false, true)
        }
      } catch {
        // A transient network or provider issue is retried with bounded backoff.
      } finally {
        checking = false
      }
    }
    const stop = startPaymentPolling(checkPending, { state: paymentPolling.current.state })
    return () => { active = false; stop() }
  }, [session?.user.id, pendingCheckoutIds, isLayout])

  const signOut = async () => withPageLoading('Signing out', async () => {
    if (!supabase) {
      setMessage('Sign-out is temporarily unavailable. Please try again.')
      return
    }
    setBusy(true)
    try {
      keepSuccessBackdropRef.current = true
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
      // Clear the device-bound offline grant only for an intentional user sign-out.
      useLicenseStore.getState().clearLicense()
      setMessage('')
      setSuccessClosing(false)
      setSignedOutSuccess(true)
    } catch {
      keepSuccessBackdropRef.current = false
      setMessage('Unable to sign out. Please check your connection and try again.')
    } finally {
      setBusy(false)
    }
  })
  const closeSuccessModal = () => {
    setSuccessClosing(true)
    window.setTimeout(() => {
      keepSuccessBackdropRef.current = false
      setSession(null)
      setLicenseDisplay(null)
      setLicenseOverviewRead(null)
      setAccountOrders(null)
      setSignedOutSuccess(false)
      setDeletionSuccess(false)
      setSuccessClosing(false)
      navigate('/account', { replace: true })
    }, 220)
  }

  const deleteAccount = async () => withPageLoading('Deleting account', async () => {
    if (!supabase || !session || deleteConfirmation !== 'DELETE') return
    setBusy(true)
    setMessage('Deleting your account and associated account data…')
    try {
      keepSuccessBackdropRef.current = true
      const { data, error } = await supabase.functions.invoke('delete-account', { body: { confirmation: 'DELETE' } })
      if (error) throw error
      if (data?.error) throw new Error(data.error)
      if (data?.success !== true) throw new Error('Account deletion could not be confirmed. Please try again or contact support.')
      useLicenseStore.getState().clearLicense()
      await supabase.auth.signOut()
      setDeleteConfirmOpen(false)
      setDeleteConfirmation('')
      setMessage('')
      setSuccessClosing(false)
      setDeletionSuccess(true)
    } catch (error) {
      keepSuccessBackdropRef.current = false
      setMessage(safeAccountError(error, 'Unable to delete your account. Please try again or contact support.'))
    } finally {
      setBusy(false)
    }
  })




  return <div className="screen account-page" style={{ width: isLayout ? 'min(calc(100% - 2rem), 1320px)' : 'min(calc(100% - 2rem), 1540px)', maxWidth: isLayout ? 1320 : 1540, margin: '0 auto', paddingTop: '.75rem', paddingBottom: '2rem' }}>
    <style>{`
      .account-page .account-layout{display:grid;grid-template-columns:minmax(230px,19%) minmax(0,1fr);gap:clamp(.75rem,1.1vw,1rem);align-items:start}
      .account-page > [role="status"] + .account-layout{margin-top:1.1rem}
      .account-page .account-sidebar{display:grid;gap:1rem;align-content:start;position:sticky;top:80px;min-width:0;align-self:start}
      .account-page .account-main{min-width:0}
      .account-page .account-main > .screen{width:100%!important;max-width:none!important;margin:0!important;padding:0!important}
      @media(max-width:1180px){.account-page .basket-page .basket-layout{grid-template-columns:minmax(0,1fr)}.account-page .basket-page .basket-summary{position:static}}
      .account-page .account-section-tabs{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;min-width:0}
      .account-page .account-section-tabs button{min-height:48px;padding:.7rem 1rem;font-weight:850;font-size:.9rem;border-radius:var(--store-control-radius);white-space:nowrap}
      .account-page .account-section-tabs button[aria-selected="true"]{background:#147d43;border-color:#147d43;color:#fff}
      .account-page .account-toolbar-actions{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
      .account-page .account-toolbar-actions button{min-height:42px}
      .account-page .account-products-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));width:100%;gap:clamp(.55rem,.75vw,.9rem);isolation:isolate;align-items:start}
      .account-page .account-product-slot{min-width:0}
      .account-page .account-product-card{position:relative;min-width:0;display:flex;flex-direction:column;padding:clamp(.58rem,.8vw,.8rem);border:1px solid var(--border);border-radius:var(--store-card-radius);background:var(--bg-card);box-sizing:border-box}
      .account-page .account-product-card:focus-within{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
      @media(prefers-reduced-motion:reduce){.account-page .store-benefits-list{transition:none}}
      .account-page .account-panel-title{display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex-wrap:wrap;margin-bottom:.7rem}
      .account-page .account-cart-row{display:flex;align-items:center;justify-content:space-between;gap:.8rem;border-bottom:1px solid var(--border);padding:.75rem 0}
      .account-page .account-cart-row:last-child{border-bottom:0}
      .account-page .account-total-row{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding-top:1rem;margin-top:.4rem;border-top:1px solid var(--border)}
      .account-page .profile-avatar{width:44px;height:44px;flex-shrink:0;display:grid;place-items:center;border-radius:12px;background:#042353;color:#4ade80;font-weight:950;font-size:.95rem;letter-spacing:.03em}
      .account-page .profile-mobile-toggle{display:none;width:100%;min-height:44px;box-sizing:border-box;margin-bottom:.6rem;border:1px solid var(--border);border-radius:9px;background:var(--bg-elevated);color:var(--text);padding:.65rem .8rem;font-size:.8rem;font-weight:850;align-items:center;justify-content:space-between;gap:.6rem;cursor:pointer}
      .account-page .profile-mobile-toggle:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
      .account-page .profile-mobile-toggle svg{flex-shrink:0;transition:transform .18s ease}
      .account-page .profile-mobile-toggle[aria-expanded="true"] svg{transform:rotate(180deg)}
      @media(prefers-reduced-motion:reduce){.account-page .profile-mobile-toggle svg{transition:none}}
      .account-page .account-profile-content{display:block}
      .account-page .account-profile-categories{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;border:1px solid var(--border);background:var(--bg-elevated)}
      .account-page .account-profile-categories button{min-width:0;min-height:44px;padding:.45rem .1rem;border:0;border-right:1px solid var(--border);border-bottom:3px solid transparent;border-radius:0;background:transparent;color:var(--text-muted);font-size:clamp(.7rem,.75vw,.8rem);font-weight:750;cursor:pointer}
      .account-page .account-profile-categories button:last-child{border-right:0}
      .account-page .account-profile-categories button[aria-pressed="true"]{background:var(--accent-soft);border-bottom-color:var(--accent);color:var(--text)}
      .account-page .account-profile-categories button:focus-visible,.account-page .account-profile-utilities button:focus-visible,.account-page .account-profile-cancel:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
      .account-page .account-profile-categories button:disabled,.account-page .account-profile-utilities button:disabled{opacity:.5;cursor:not-allowed}
      .account-page .account-profile-actions{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.3fr);gap:.55rem;margin-top:.65rem}
      .account-page .account-profile-actions .btn{min-width:0;width:100%;min-height:44px;padding:.4rem .25rem;font-size:clamp(.72rem,.8vw,.82rem);line-height:1.2;white-space:nowrap}
      .account-page .account-profile-actions .account-profile-cancel{border:0;background:transparent;color:var(--text-muted);font-weight:750}
      .account-page .account-profile-actions .account-profile-cancel:hover{background:var(--bg-elevated)}
      .account-page .account-profile-utilities{display:flex;gap:.35rem;align-items:center;justify-content:space-between;margin-top:.7rem;padding-top:.45rem;border-top:1px solid var(--border)}
      .account-page .account-profile-utilities button{flex:1;min-width:0;min-height:44px;padding:.4rem .15rem;border:0;border-radius:0;background:transparent;color:var(--text-muted);font:inherit;font-size:.78rem;font-weight:700;cursor:pointer}
      .account-page .account-profile-utilities button:hover{background:var(--bg-elevated)}
      .account-page .account-profile-utilities .account-profile-delete{color:var(--danger, #dc2626)}
      .account-page .account-profile-fields input{width:100%}
      .account-page .account-section-tabs{display:flex;gap:.5rem;flex-wrap:wrap;margin:0 0 1rem}
      .account-page .account-section-tabs button{min-height:48px;padding:.75rem 1rem;font-weight:850;border-radius:var(--store-control-radius)}
      .account-page .profile-side-links{font-size:.76rem;color:var(--text-muted);line-height:1.4}
      .account-cart-fab{position:fixed;right:max(1.25rem,env(safe-area-inset-right));bottom:max(1.25rem,env(safe-area-inset-bottom));z-index:160;display:grid;place-items:center;width:56px;height:56px;padding:0;border:2px solid #e2e8f0;border-radius:50%;background:#fff;color:#147d43;line-height:1;box-shadow:0 8px 24px rgba(4,35,83,.24);cursor:pointer;touch-action:manipulation;transition:box-shadow .2s ease}
      [data-theme='dark'] .account-cart-fab{background:#147d43;border-color:#147d43;color:#fff}
      .account-cart-fab:focus-visible{outline:3px solid var(--text);outline-offset:4px}
      body:has([aria-modal="true"]) .account-cart-fab{display:none}
      .account-cart-icon{display:block;width:28px;height:28px;transform-origin:50% 75%}
      @keyframes account-cart-wiggle{0%,18%,100%{transform:rotate(0)}3%{transform:translateX(-2px) rotate(-12deg)}6%{transform:translateX(2px) rotate(10deg)}9%{transform:translateX(-1px) rotate(-7deg)}12%{transform:rotate(4deg)}15%{transform:rotate(-2deg)}}
      @media(prefers-reduced-motion:no-preference){.account-cart-icon{animation:account-cart-wiggle 8s ease-in-out .6s infinite}}
      @media(hover:hover){.account-cart-fab:hover{box-shadow:0 12px 28px rgba(4,35,83,.3)}}
      @media(prefers-reduced-motion:reduce){.account-cart-fab{transition:none}}
      @media(max-width:899px){.account-cart-fab{bottom:calc(82px + env(safe-area-inset-bottom))}}
      .account-page .payment-method-pills{display:flex;flex-wrap:wrap;gap:.4rem}
      .account-page .payment-method-pills span{padding:.3rem .5rem;border:1px solid var(--border);background:var(--bg-elevated);border-radius:6px;font-size:.7rem;font-weight:750}
      @media(max-width:1279px){.account-page .account-products-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
      @media(max-width:950px){.account-page .account-products-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:800px){.account-page .account-layout{grid-template-columns:minmax(0,1fr)}.account-page .account-sidebar{position:static;grid-template-columns:minmax(0,1fr)}.account-page .account-profile-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 .8rem}.account-page .account-profile-fields input{min-height:44px!important}.account-page .account-toolbar-actions{display:flex;justify-content:flex-end}.account-page .profile-mobile-toggle{display:inline-flex}.account-page .account-profile-content{display:none}.account-page .account-profile-content.is-expanded{display:block}.account-page .account-section-tabs{display:grid;grid-template-columns:1fr;gap:.45rem}.account-page .account-section-tabs button{text-align:left}}
      @media(max-width:520px){.account-page .account-products-grid{grid-template-columns:minmax(0,1fr)}.account-page .account-profile-fields{grid-template-columns:minmax(0,1fr)}.account-page .account-product-card .product-art{min-height:64px}.account-page .account-cart-row{align-items:flex-start}}
      /* Checkout is a focused mobile purchase flow, not the profile overview. */
      @media(max-width:800px){
        .account-page:has(.basket-page) .account-layout{grid-template-columns:minmax(0,1fr);gap:0}
        .account-page:has(.basket-page) .account-sidebar{display:none}
        .account-page:has(.basket-page){padding-top:.3rem!important}
      }

      .account-page .account-success-backdrop{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:1rem;box-sizing:border-box;background:radial-gradient(ellipse at 50% 36%,rgba(34,197,94,.13),transparent 48%),linear-gradient(135deg,rgba(4,15,35,.94),rgba(8,20,39,.92));backdrop-filter:blur(12px) saturate(125%);-webkit-backdrop-filter:blur(12px) saturate(125%);animation:hyperion-backdrop-enter 260ms ease-out both}
      .account-page .account-success-card{position:relative;overflow:hidden;border-radius:20px!important;border-color:rgba(148,163,184,.28)!important;box-shadow:0 30px 90px rgba(0,0,0,.42),0 0 0 1px rgba(255,255,255,.035)!important;animation:hyperion-success-card-enter 380ms cubic-bezier(.18,.89,.32,1.12) both}
      .account-page .account-success-card:before{content:"";position:absolute;top:0;left:0;right:0;height:4px;background:linear-gradient(90deg,#15803d,#4ade80,#15803d)}
      .account-page .account-success-check{animation:hyperion-success-check-enter 440ms cubic-bezier(.18,.89,.32,1.28) 80ms both}
      .account-page .account-success-backdrop--closing{animation:hyperion-backdrop-exit 220ms ease-in both}
      .account-page .account-success-backdrop--closing .account-success-card{animation:hyperion-success-card-exit 190ms ease-in both}
      @keyframes hyperion-backdrop-enter{from{opacity:0}to{opacity:1}}
      @keyframes hyperion-backdrop-exit{from{opacity:1}to{opacity:0}}
      @keyframes hyperion-success-card-enter{from{opacity:0;transform:translateY(16px) scale(.955);filter:blur(3px)}to{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}}
      @keyframes hyperion-success-card-exit{from{opacity:1;transform:translateY(0) scale(1);filter:blur(0)}to{opacity:0;transform:translateY(8px) scale(.98);filter:blur(2px)}}
      @keyframes hyperion-success-check-enter{from{opacity:0;transform:scale(.55)}to{opacity:1;transform:scale(1)}}
      @media(prefers-reduced-motion:reduce){.account-page .account-success-backdrop,.account-page .account-success-card,.account-page .account-success-check{animation-duration:.01ms!important;animation-delay:0ms!important}.account-page .account-success-backdrop--closing{animation-duration:.01ms!important}.account-page .account-success-backdrop--closing .account-success-card{animation-duration:.01ms!important}}
    `}</style>

    {signedOutSuccess && <div
      role="presentation"
      className={`account-success-backdrop${successClosing ? ' account-success-backdrop--closing' : ''}`}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-out-success-title"
        className="account-success-card"
        style={{ width: 'min(100%, 440px)', boxSizing: 'border-box', padding: '1.65rem', background: 'var(--bg-card)', color: 'var(--text)', border: '1px solid var(--border)', textAlign: 'center' }}
      >
        <div className="account-success-check" aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: 58, height: 58, margin: '0 auto .9rem', borderRadius: '50%', background: 'rgba(20,125,67,.14)', color: '#16834a', fontSize: '2rem', fontWeight: 900 }}>✓</div>
        <h2 id="sign-out-success-title" style={{ margin: '0 0 .6rem' }}>Signed out successfully</h2>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: '0 0 1.25rem' }}>You have been signed out of your Hyperion account.</p>
        <button type="button" className="btn btn-primary" autoFocus onClick={closeSuccessModal} style={{ width: '100%', minHeight: 46 }}>Continue</button>
      </section>
    </div>}

    {deletionSuccess && <div
      role="presentation"
      className={`account-success-backdrop${successClosing ? ' account-success-backdrop--closing' : ''}`}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-deletion-success-title"
        className="account-success-card"
        style={{ width: 'min(100%, 440px)', boxSizing: 'border-box', padding: '1.65rem', background: 'var(--bg-card)', color: 'var(--text)', border: '1px solid var(--border)', textAlign: 'center' }}
      >
        <div className="account-success-check" aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: 58, height: 58, margin: '0 auto .9rem', borderRadius: '50%', background: 'rgba(20,125,67,.14)', color: '#16834a', fontSize: '2rem', fontWeight: 900 }}>✓</div>
        <h2 id="account-deletion-success-title" style={{ margin: '0 0 .6rem' }}>Account deletion successful</h2>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: '0 0 1rem' }}>Your Hyperion account has been deleted successfully.</p>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, margin: '0 0 1.25rem' }}>You can now sign in again and choose any Google account.</p>
        <button type="button" className="btn btn-primary" autoFocus onClick={closeSuccessModal} style={{ width: '100%', minHeight: 46 }}>Continue</button>
      </section>
    </div>}

    <>
      {message && <div role="status" style={{ ...card, lineHeight: 1.5, marginTop: '.8rem', marginBottom: 0 }}>{message}</div>}
      {session && renewalGraceUntil && <div role="status" style={{ ...card, lineHeight: 1.55, marginTop: '.8rem', marginBottom: 0, borderColor: 'var(--warning, #c2410c)' }}>
        <strong style={{ display: 'block', marginBottom: '.25rem' }}>Your license has expired</strong>
        Paid-track access ended at expiry. Your account is in its 30-day retention grace period until <strong>{new Date(renewalGraceUntil).toLocaleDateString()}</strong>, giving you time to purchase an eligible website license. This is an account-retention safeguard, not extra paid access. Account deletion is considered only after the separate inactivity and grace requirements are met.
        <button type="button" className="btn btn-primary" style={{ width: '100%', marginTop: '.65rem' }} onClick={() => setAccountTab('payments')}>View available licenses</button>
      </div>}

      <div className="account-layout">
        <aside className="account-sidebar">
          {session && <section style={{ ...card, padding: 'clamp(.6rem,.75vw,.8rem)', marginBottom: 0 }}>
            <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', marginBottom: '.4rem' }}>
              <div className="profile-avatar">{(fullName || 'H').split(/\s+/).filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase()}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2 style={{ margin: 0, fontSize: '1rem', overflowWrap: 'anywhere' }}>{fullName || 'Hyperion Member'}</h2>
                {savedTrackCategory && <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '.35rem', marginTop: '.3rem' }}>
                  <TrackCategoryBadge category={savedTrackCategory} />
                </div>}
                <div style={{ color: 'var(--text-muted)', fontSize: '.78rem', overflowWrap: 'anywhere', marginTop: '.2rem' }}>{session.user.email}</div>
                {(online ? isAdmin : offlineAdmin.allowed) && <button type="button" title="Open admin dashboard" aria-label="Admin" onClick={() => navigate(online ? '/admin/licenses' : '/admin/posters')} style={{ display: 'inline-flex', alignItems: 'center', marginTop: '.35rem', border: '1px solid #86cba0', borderRadius: 999, background: '#dcfce7', color: '#166534', padding: '.15rem .5rem', fontWeight: 800, fontSize: '.68rem', lineHeight: 1.2, cursor: 'pointer' }}>Admin</button>}
              </div>
            </div>
            <button type="button" className="profile-mobile-toggle" aria-expanded={profileExpanded} aria-controls="account-profile-content" onClick={() => setProfileExpanded(value => !value)}>
              {profileExpanded ? 'Hide profile' : 'Show profile'}
              <svg aria-hidden="true" focusable="false" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <div id="account-profile-content" className={`account-profile-content${profileExpanded ? ' is-expanded' : ''}`}>
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '.4rem' }}>
              <h3 style={{ margin: '0 0 .2rem', fontSize: '.85rem' }}>Your profile</h3>
              <p className="profile-side-links" style={{ margin: '0 0 .25rem' }}>Saved details appear on your checkout records.</p>
              <div className="account-profile-fields">
                <label style={compactProfileLabel}>Full name<input required maxLength={160} value={fullName} onChange={e => { setFullName(e.target.value); setProfileFeedback('') }} style={compactProfileField} /></label>
                <label style={compactProfileLabel}>Company (optional)<input maxLength={160} value={company} onChange={e => { setCompany(e.target.value); setProfileFeedback('') }} style={compactProfileField} /></label>
                <label style={compactProfileLabel}>School (optional)<input maxLength={160} value={school} onChange={e => { setSchool(e.target.value); setProfileFeedback('') }} style={compactProfileField} /></label>
                <div role="group" aria-label="Your track categories" style={{ display: 'grid', gap: '.2rem' }}>
                  <span style={compactProfileLabel}>Track categories</span>
                  <div className="account-profile-categories">
                    {TRACK_CATEGORIES.map(category => <button key={category} type="button" aria-label={category} aria-pressed={hasTrackCategory(trackCategory, category)} disabled={busy}
                      onClick={() => { setTrackCategory(current => toggleTrackCategory(current, category) || ''); setProfileFeedback('') }}>
                      {hasTrackCategory(trackCategory, category) ? '✓ ' : ''}{category}
                    </button>)}
                  </div>
                </div>
              </div>
              {profileHasChanges && <div className="account-profile-actions">
                <button type="button" className="btn account-profile-cancel" disabled={busy} onClick={cancelProfileChanges}>CANCEL</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveProfile()}>{busy ? 'Please wait…' : 'SAVE CHANGES'}</button>
              </div>}
              {profileFeedback && <p role="status" className="profile-side-links" style={{ margin: '.3rem 0 0' }}>{profileFeedback}</p>}
              <div className="account-profile-utilities" role="group" aria-label="Account actions">
                <button type="button" disabled={busy} onClick={() => void signOut()}>{busy ? 'Signing out…' : 'Sign out'}</button>
                <button type="button" className="account-profile-delete" disabled={busy} aria-controls={accountTab === 'delete' ? 'account-delete-panel' : undefined} aria-expanded={accountTab === 'delete'} onClick={() => setAccountTab(accountTab === 'delete' ? 'payments' : 'delete')}>Delete account</button>
              </div>
              {accountTab === 'delete' && <section id="account-delete-panel" style={{ ...card, marginTop: '1rem', borderColor: 'var(--danger, #dc2626)' }}>
                <h3 style={{ marginTop: 0, color: 'var(--danger, #dc2626)' }}>Delete account</h3>
                <p style={{ color: 'var(--text-muted)', lineHeight: 1.55 }}>Permanently delete your Hyperion account, linked licenses, and payment submissions associated with this account. This action cannot be undone. It does not delete records retained independently by Google Play, Google, or Facebook.</p>
                {!deleteConfirmOpen ? <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setDeleteConfirmation(''); setDeleteConfirmOpen(true) }} style={{ width: '100%', borderColor: 'var(--danger, #dc2626)', color: 'var(--danger, #dc2626)' }}>DELETE MY ACCOUNT</button> : <div>
                  <label style={label}>To confirm, type DELETE below<input autoComplete="off" value={deleteConfirmation} onChange={e => setDeleteConfirmation(e.target.value)} style={field} /></label>
                  <div style={{ display: 'flex', gap: 8, marginTop: '1rem' }}>
                    <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setDeleteConfirmOpen(false); setDeleteConfirmation('') }} style={{ flex: 1 }}>Cancel</button>
                    <button type="button" className="btn btn-primary" disabled={busy || deleteConfirmation !== 'DELETE'} onClick={() => void deleteAccount()} style={{ flex: 1, background: 'var(--danger, #dc2626)', borderColor: 'var(--danger, #dc2626)' }}>{busy ? 'Deleting…' : 'Permanently delete'}</button>
                  </div>
                </div>}
              </section>}
            </div>
            </div>
          </section>}
          {!session && <section style={{ ...card, padding: '.8rem', marginBottom: 0 }}>
            <div style={{ display: 'flex', gap: '.8rem', alignItems: 'center', marginBottom: '.8rem' }}>
              <div className="profile-avatar">H</div>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ margin: 0, fontSize: '1rem' }}>{hasSavedOfflineAccess ? 'Saved Hyperion account' : !sessionChecked ? 'Restoring your account…' : 'Welcome to Hyperion'}</h2>
                <div style={{ color: 'var(--text-muted)', fontSize: '.78rem', marginTop: '.2rem' }}>
                  {hasSavedOfflineAccess ? 'Valid offline license on this device' : !sessionChecked ? 'Checking your saved session' : 'Guest visitor'}
                </div>
              </div>
            </div>
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '.85rem' }}>
              <h3 style={{ margin: '0 0 .25rem', fontSize: '.98rem' }}>Your profile</h3>
              {hasSavedOfflineAccess
                ? <p className="profile-side-links" role="status" style={{ margin: '0 0 .8rem' }}>Your saved track access remains available offline until its verified expiry. Google account details and purchases need an online sign-in; your license and study progress have not been cleared.</p>
                : <p className="profile-side-links" style={{ margin: '0 0 .8rem' }}>{sessionChecked ? 'Sign in with Google to manage your Hyperion account, sync licenses, and complete purchases.' : 'Checking your saved Google session before offering sign-in.'}</p>}
              <button type="button" className="btn btn-primary" disabled={!sessionChecked || !supabaseConfigured || busy || !online} onClick={() => void signInWithGoogle()} style={{ width: '100%', minHeight: 46 }}>
                {!sessionChecked ? 'Checking session…' : !online ? 'Reconnect when online' : busy ? 'Opening Google…' : hasSavedOfflineAccess ? 'Reconnect Google account' : 'Sign in with Google'}
              </button>
              {offlineAdmin.allowed && <button type="button" className="btn btn-outline" onClick={() => navigate('/admin/posters')}>Admin · Poster Generator</button>}
              {!hasSavedOfflineAccess && sessionChecked && <p className="profile-side-links" style={{ margin: '.7rem 0 0' }}>You can browse the Bond Store without signing in. Selecting BUY NOW or opening Checkout requires Google sign-in.</p>}
            </div>
          </section>}
        </aside>

        <main className="account-main">
          {session && <ManualCheckoutNotice key={session.user.id} claims={manualClaims} onCancelled={reloadManualClaims} />}
          {session && manualClaimsError && <p role="alert" style={{ padding: '.6rem .75rem', border: '1px solid var(--border)' }}>{manualClaimsError}</p>}
          {isLayout ? checkoutPath && !session ? <section style={{ ...card, maxWidth: 560, margin: 0, padding: 'clamp(1rem, 4%, 1.5rem)' }} aria-labelledby="checkout-sign-in-title">
            {!sessionChecked ? <p role="status" style={{ margin: 0 }}>Checking your saved Google session…</p> : <>
              <h1 id="checkout-sign-in-title" style={{ margin: '0 0 .5rem', fontSize: 'clamp(1.3rem, 3vw, 1.6rem)' }}>Sign in to checkout</h1>
              <p style={{ margin: '0 0 1rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>Sign in with your Google account to view your checkout, pay, and link your purchase to your Hyperion license.</p>
              <button type="button" className="btn btn-primary" disabled={!supabaseConfigured || busy || !online} onClick={() => void signInWithGoogle()} style={{ minHeight: 46, width: '100%', maxWidth: 340 }}>
                {!online ? 'RECONNECT WHEN ONLINE' : busy ? 'OPENING GOOGLE…' : 'SIGN IN WITH GOOGLE'}
              </button>
            </>}
          </section> : children : <>
          {(session || hasSavedOfflineAccess) && <AccountSectionTabs active={accountTab === 'licenses' ? 'licenses' : 'store'} />}
          {hasSavedOfflineAccess && accountTab === 'licenses' ? (
            <section style={card} aria-label="Saved offline licenses">
              <div className="account-panel-title">
                <div>
                  <div style={{ color: 'var(--accent)', fontWeight: 900, fontSize: '.68rem', letterSpacing: '.12em' }}>VERIFIED ON THIS DEVICE</div>
                  <h2 style={{ margin: '.2rem 0 0', fontSize: '1.25rem' }}>My licenses · offline access</h2>
                </div>
              </div>
              <p style={{ lineHeight: 1.55, color: 'var(--text-muted)' }}>
                Your locally verified licenses are still active. You can use downloaded reviewer content without a Google connection.
                Orders, profile changes and new purchases require online sign-in.
              </p>
              {offlineSnapshot ? <SavedOfflineLicenseRows snapshot={offlineSnapshot} /> : <p role="status">Verifying saved license details on this device…</p>}
              <p style={{ margin: '1rem 0 0', fontSize: '.82rem', color: 'var(--text-muted)' }}>
                License expiry is enforced locally. Reconnect Google when online to update account details; no automatic license-sync traffic is required for offline study.
              </p>
            </section>
          ) : session && accountTab === 'licenses' ? <>
          {manualClaims.length > 0 && <section style={{ ...card, marginBottom: '1rem' }} aria-label="Payment request status">
            <div className="account-panel-title">
              <div><div style={{ color: 'var(--accent)', fontWeight: 900, fontSize: '.68rem', letterSpacing: '.12em' }}>PAYMENT STATUS</div><h2 style={{ margin: '.2rem 0 0', fontSize: '1.12rem' }}>Payment requests</h2></div>
              <Link className="btn btn-outline" to="/orders">VIEW HISTORY</Link>
            </div>
            <ManualCheckoutRequestList claims={manualClaims} limit={5} />
          </section>}
          <section style={card}>
            <div className="account-panel-title">
              <div><div style={{ color: 'var(--accent)', fontWeight: 900, fontSize: '.68rem', letterSpacing: '.12em' }}>YOUR LICENSES</div><h2 style={{ margin: '.2rem 0 0', fontSize: '1.25rem' }}>Active licenses</h2></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap' }}>
                <span style={{ borderRadius: 999, border: '1px solid var(--border)', padding: '.35rem .65rem', fontWeight: 850, fontSize: '.78rem' }}>
                  {licenseEmptyMode === 'checking' ? 'Checking…' : licenseEmptyMode === 'saved' || licenseEmptyMode === 'unavailable' ? 'Sync unavailable' : `${owned.length} active`}
                </span>
                <button type="button" className="btn btn-outline" style={{ padding: '.35rem .7rem', minHeight: 38, fontSize: '.78rem' }}
                  onClick={() => { reloadManualClaims(); void withPageLoading('Syncing licenses', () => refreshAccount(false, true)) }}>
                  Sync licenses
                </button>
              </div>
            </div>
            {owned.length > 0 && (licenseEmptyMode === 'saved' || licenseEmptyMode === 'unavailable') &&
              <p role="status" style={{ color: 'var(--text-muted)' }}>Could not refresh your licenses. Showing previously loaded details; select Sync licenses when connected.</p>}
            {owned.length ? owned.map(item => {
              const transaction = orders.find(order => order.id === item.order_id)
              const expiry = licenseExpiryDetails(item.expires_at)
              const lifetime = item.source === 'lifetime'
              const adminGrant = lifetime && item.lifetimeProvider === 'admin'
              const expiringSoon = !lifetime && expiry.daysRemaining !== null && expiry.daysRemaining <= 7
              return <div key={item.product_code} style={{ padding: '.9rem 0', borderBottom: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong>✓ {PAID_PRODUCTS.find(p => p.code === item.product_code)?.label ?? item.product_code}</strong>
                  <span style={{ color: expiringSoon ? 'var(--warning, #c2410c)' : 'var(--success, #15803d)', fontSize: '.82rem', fontWeight: 850 }}>{lifetime ? 'LIFETIME' : expiringSoon ? 'EXPIRING SOON' : 'ACTIVE'}</span>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '.9rem', marginTop: '.35rem' }}>{lifetime
                    ? 'Lifetime access · ' + (adminGrant ? 'Admin grant' : item.lifetimeProvider === 'google_play' ? 'Google Play one-time purchase' : 'Website one-time purchase') + ' · No renewal'
                    : (item.source === 'google_play' ? 'Google Play subscription' : (item.license_term === 'week' ? 'Weekly' : item.license_term === 'month' ? 'Monthly' : 'Yearly') + ' website access') + ' · Valid until ' + (item.expires_at ? new Date(item.expires_at).toLocaleDateString() : 'date unavailable')}</div>
                <div role="status" style={{ marginTop: '.45rem', padding: '.55rem .7rem', borderRadius: 8, background: expiringSoon ? 'var(--bg-elevated)' : 'transparent', border: expiringSoon ? '1px solid var(--border)' : '1px solid transparent', color: expiringSoon ? 'var(--warning, #c2410c)' : 'var(--text-muted)', fontSize: '.84rem', fontWeight: expiringSoon ? 800 : 600 }}>
                  {lifetime ? 'Access for the supported lifetime of Hyperion, including future question-bank updates.' : expiry.label}{item.source === 'website' ? ' · Extend now to keep all remaining days.' : ''}
                </div>
                <div style={{ marginTop: '.75rem', padding: '.75rem', borderRadius: 8, background: 'var(--bg-elevated)', lineHeight: 1.6 }}>
                  <strong style={{ display: 'block', marginBottom: '.25rem' }}>{item.source === 'google_play' ? 'Subscription details' : adminGrant ? 'Grant details' : 'Transaction details'}</strong>
                  {adminGrant ? <div>Granted: {new Date(item.granted_at).toLocaleString()}</div> : lifetime ? <>
                    <div>Purchase: One-time, non-renewing</div>
                    <div>Source: {item.lifetimeProvider === 'google_play' ? 'Google Play' : item.lifetimeProvider === 'admin' ? 'Administrator' : item.lifetimeProvider === 'manual' ? 'Verified manual checkout' : 'Earlier website checkout'}</div>
                    <div>Purchased: {new Date(item.granted_at).toLocaleString()}</div>
                  </> : transaction ? <>
                    {transaction.customer_name && <div>Customer name: {transaction.customer_name}</div>}
                    <div>Access duration: {transaction.license_term === 'week' ? 'Weekly' : transaction.license_term === 'month' ? 'Monthly' : 'Yearly'}</div>
                    <div>Amount paid: ₱{transaction.amount_php}</div>
                    <div>Purchase date: {new Date(transaction.paid_at || transaction.created_at).toLocaleString()}</div>
                    <div>Payment method: {transaction.payment_method || 'Not recorded'}</div>
                    <div>Reference number: {transaction.payment_reference || 'Not provided'}</div>
                    <div style={{ fontSize: '.8rem', overflowWrap: 'anywhere' }}>Order ID: {transaction.id}</div>
                    {transaction.customer_company && <div>Company: {transaction.customer_company}</div>}
                    {transaction.customer_school && <div>School: {transaction.customer_school}</div>}
                  </> : item.source === 'google_play' ? <>
                    <div>Source: Google Play</div>
                    <div>Subscription state: checked against Google Play during the last account sync</div>
                    <div>Access expiry: {item.expires_at ? new Date(item.expires_at).toLocaleString() : 'Unavailable'}</div>
                  </> : <div style={{ color: 'var(--text-muted)' }}>Order reference: {item.order_id || 'Not recorded'}</div>}
                </div>
              </div>
            }) : licenseEmptyMode === 'checking' ?
              <p role="status" style={{ color: 'var(--text-muted)' }}>Checking your account licenses…</p>
              : licenseEmptyMode === 'saved' && offlineSnapshot ? <div>
                <p role="status" style={{ color: 'var(--text-muted)' }}>Could not refresh your licenses, but your verified offline access is still saved for this account. You can continue reviewing downloaded questions. Select Sync licenses when connected.</p>
                <SavedOfflineLicenseRows snapshot={offlineSnapshot} />
              </div>
              : licenseEmptyMode === 'unavailable' ?
                <p role="status" style={{ color: 'var(--text-muted)' }}>Unable to verify your licenses right now. This does not mean your subscription was removed. Reconnect and select Sync licenses to try again.</p>
              : <p style={{ color: 'var(--text-muted)' }}>No active licenses are linked to this account yet. Any previous licenses appear below.</p>}
          </section>
          {inactiveLicenses.length > 0 && <section style={{ ...card, marginTop: '1rem' }}>
            <div className="account-panel-title">
              <div>
                <div style={{ color: 'var(--text-muted)', fontWeight: 900, fontSize: '.68rem', letterSpacing: '.12em' }}>LICENSE HISTORY</div>
                <h2 style={{ margin: '.2rem 0 0', fontSize: '1.12rem' }}>Expired and revoked licenses</h2>
              </div>
              <span style={{ borderRadius: 999, border: '1px solid var(--border)', padding: '.35rem .65rem', fontWeight: 850, fontSize: '.78rem' }}>{inactiveLicenses.length} ended</span>
            </div>
            {inactiveLicenses.map(item => {
              const transaction = orders.find(order => order.id === item.order_id)
              const revoked = item.status === 'revoked'
              return <div key={item.product_code} style={{ padding: '.85rem 0', borderBottom: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{PAID_PRODUCTS.find(p => p.code === item.product_code)?.label ?? item.product_code}</strong>
                  <span style={{ color: revoked ? 'var(--danger, #b91c1c)' : 'var(--text-muted)', fontSize: '.8rem', fontWeight: 850 }}>{revoked ? (item.source === 'google_play' ? 'INACTIVE' : 'REVOKED') : 'EXPIRED'}</span>
                </div>
                <div style={{ color: 'var(--text-muted)', fontSize: '.88rem', marginTop: '.3rem' }}>
                  {revoked ? (item.source === 'lifetime' && item.lifetimeProvider !== 'admin' ? 'This one-time purchase was revoked or refunded.' : item.source === 'google_play' ? 'Google Play no longer reports this subscription as active.' : 'Access was revoked by an administrator.') : item.expires_at ? `Access ended on ${new Date(item.expires_at).toLocaleDateString()}.` : 'No valid expiry date is recorded.'}
                </div>
                {transaction && <div style={{ marginTop: '.5rem', color: 'var(--text-muted)', fontSize: '.82rem' }}>
                  {transaction.amount_php > 0 ? `Last recorded purchase: ₱${transaction.amount_php} · ` : ''}{new Date(transaction.paid_at || transaction.created_at).toLocaleDateString()}
                </div>}
              </div>
            })}
            <button type="button" className="btn btn-outline" style={{ width: '100%', marginTop: '.9rem' }} onClick={() => setAccountTab('payments')}>Browse available licenses</button>
          </section>}
          </> : <>
            <section style={{ ...card, marginBottom: '1rem' }}>
              <div className="account-panel-title">
                <div><h3 style={{ margin: 0, fontSize: '1.05rem' }}>Available reviewer tracks</h3><p style={{ margin: '.25rem 0 0', color: 'var(--text-muted)', fontSize: '.82rem' }}>{canBuyOnWebsite ? 'Choose a track and continue to QR Ph or bank transfer checkout.' : 'Review the available tracks and plans. Website purchases are temporarily paused.'}</p></div>
                <span style={{ fontSize: '.75rem', color: 'var(--text-muted)', fontWeight: 800 }}>WEEK · MONTH · YEAR · LIFETIME</span>
              </div>
              {!canBuyOnWebsite && checkoutAvailability.checked && <p role="status" style={{ margin: '0 0 1rem', padding: '.8rem', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>{PWA_PURCHASE_PAUSE_NOTICE}</p>}
              <div className="account-products-grid">
                {PAID_PRODUCTS.map(item => {
                  const currentLicense = owned.find(license => license.product_code === item.code)
                  const isOwned = Boolean(currentLicense)
                  const isGooglePlayOwned = currentLicense?.source === 'google_play'
                  const alreadyLifetime = owned.some(license => license.product_code === item.code && license.source === 'lifetime')
                  const isLifetime = selectedLifetime[item.code] === true
                  const pendingLifetime = pendingLifetimeOrders.find(order => order.product_code === item.code)
                  const basketItem = basket.find(entry => entry.code === item.code)
                  const inBasket = Boolean(basketItem)
                  const selectedTerm = selectedTerms[item.code]
                  const manualPending = pendingManualCodes.has(item.code) || orders.some(order => order.product_code === item.code && ['submitted','pending'].includes(order.status) && order.payment_method !== 'PayMongo Checkout')
                  const paymongoPending = pendingPayMongoOrders.some(order => order.product_code === item.code)
                  return <div className="account-product-slot" key={item.code}>
                    <article className={`account-product-card bond-store-card${expandedStorePerks === item.code ? ' perks-expanded' : ''}`} aria-label={`${item.label} reviewer plan`}>
                      <BondStoreCardContent
                        product={item}
                        showLifetimeOffer
                        lifetimeSelected={isLifetime}
                        onLifetimeSelect={() => setSelectedLifetime(old => ({ ...old, [item.code]: true }))}
                        term={selectedTerm}
                        disabled={busy || alreadyLifetime || manualPending}
                        termOptionsDisabled={isGooglePlayOwned || manualPending}
                        onTermChange={newTerm => {
                          setSelectedTerms(old => ({ ...old, [item.code]: newTerm }))
                          setSelectedLifetime(old => ({ ...old, [item.code]: false }))
                        }}
                        expanded={expandedStorePerks === item.code}
                        benefitsId={`store-benefits-${item.code}`}
                        onToggleBenefits={() => setExpandedStorePerks(current => current === item.code ? null : item.code)}
                      />
                    <span className="product-status" style={manualPending ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : isOwned ? { color: 'var(--success, #15803d)', borderColor: '#86cba0' } : !isLifetime && inBasket ? { color: 'var(--accent)', borderColor: 'rgba(34,197,94,.5)', background: 'rgba(34,197,94,.1)' } : undefined}>
                      {alreadyLifetime ? '✓ LIFETIME OWNED' : manualPending ? 'PENDING VERIFICATION' : isLifetime ? (pendingLifetime ? 'LIFETIME CHECKOUT OPEN' : 'NO EXPIRATION') : isOwned ? '✓ LICENSE ACTIVE' : inBasket ? '✓ IN YOUR BASKET' : paymongoPending ? 'CHECKOUT ALREADY OPEN' : 'AVAILABLE'}
                    </span>
                    <button type="button" className="btn btn-primary store-buy-button"
                      disabled={!canBuyOnWebsite || !sessionChecked || busy || alreadyLifetime || manualPending || (!isLifetime && isGooglePlayOwned)}
                      onClick={() => isLifetime ? buyLifetime(item.code) : buyNow(item.code, selectedTerm)}>
                      {alreadyLifetime ? 'LIFETIME OWNED' : manualPending ? 'PENDING VERIFICATION' : isLifetime
                        ? 'BUY NOW'
                        : isGooglePlayOwned ? 'GOOGLE PLAY ACTIVE' : isOwned ? 'EXTEND LICENSE' : 'BUY NOW'}
                    </button>
                    {isLifetime && !alreadyLifetime && <>
                      {pendingLifetime && <button type="button" className="btn btn-outline store-lifetime-cancel" disabled={busy}
                        onClick={() => void cancelLifetimeCheckout(pendingLifetime.id)}>Cancel pending Lifetime checkout</button>}
                    </>}

                    </article>
                  </div>
                })}
              </div>
              <p style={{ margin: '.8rem 0 0', fontSize: '.73rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
                Features unlock only for the purchased track during its active license. Offline review requires downloading that track, and cross-device progress uses the same Google account.
              </p>
            </section>



          </>}
          </>}
        </main>
      </div>
    </>
    {!signedOutSuccess && !deletionSuccess && !/^\/(?:checkout|basket)\/?$/i.test(pathname) && createPortal(<button type="button" className="account-cart-fab" aria-label="Shopping cart" title="Shopping cart" onClick={() => navigate('/checkout')}><span className="account-cart-icon" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3h2l2.4 12h11.2l2-8H6" /><circle cx="9" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg></span></button>, document.body)}
  </div>
}
