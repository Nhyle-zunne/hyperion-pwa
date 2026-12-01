import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import AdminNavigation from '../components/AdminNavigation'
import { supabase } from '../lib/supabase'
import { withPageLoading } from '../lib/pageLoading'
import TrackCategoryBadge from '../components/TrackCategoryBadge'
import type { TrackCategory } from '../lib/accountTrackCategory'

type ProductCode = 'oic_nw' | 'gmdss' | 'engine_ew' | 'deck_mgt' | 'engine_mgt'
type LicenseTerm = 'week' | 'month' | 'year' | 'lifetime'
type LicenseStatus = 'active' | 'expired' | 'revoked' | 'none'
type LicenseRecord = {
  product_code: ProductCode
  track_id: string
  exists: boolean
  status: LicenseStatus
  license_term: LicenseTerm | null
  granted_at: string | null
  expires_at: string | null
  order_id: string | null
  source?: string
  has_active_google_play?: boolean
  has_manual_lifetime?: boolean
  has_purchased_lifetime?: boolean
  has_revocable_website?: boolean
}
type ManagedUser = {
  id: string
  email: string
  display_name: string | null
  track_category: TrackCategory | null
  created_at: string
  last_accessed_at: string
  last_access_source: 'website_activity' | 'last_sign_in_baseline' | 'created_at_baseline'
  retention_status: 'active_license_protected' | 'renewal_grace' | 'deletion_due' | 'free_account_active' | 'free_account_grace' | 'pending_payment_hold' | 'admin_protected' | 'admin_audit_hold'
  retention_due_at: string | null
  admin_access?: 'owner' | 'configured' | 'appointed' | 'none'
  email_verified?: boolean
  licenses: Record<ProductCode, LicenseRecord>
}
type AuditRecord = {
  id: string
  user_email: string
  product_code: ProductCode
  track_id: string
  action: 'grant' | 'extend' | 'revoke'
  prior_status: string | null
  new_status: string
  prior_expires_at: string | null
  new_expires_at: string | null
  license_term: LicenseTerm | null
  admin_email: string
  note: string | null
  created_at: string
}
const TRACKS: { code: ProductCode; track: string; label: string }[] = [
  { code: 'oic_nw', track: 'DECK_OIC_NW', label: 'Deck OIC-NW' },
  { code: 'gmdss', track: 'GMDSS_GOC', label: 'GMDSS GOC' },
  { code: 'engine_ew', track: 'ENGINE_OIC_EW', label: 'Engine OIC-EW' },
  { code: 'deck_mgt', track: 'DECK_MGT', label: 'Deck Management' },
  { code: 'engine_mgt', track: 'ENGINE_MGT', label: 'Engine Management' }
]
export function hydrateManagedUser(user: Omit<ManagedUser, 'licenses'> & { licenses?: Partial<Record<ProductCode, LicenseRecord>> }): ManagedUser {
  return {
    ...user,
    licenses: Object.fromEntries(TRACKS.map(track => [track.code, user.licenses?.[track.code] || {
      product_code: track.code, track_id: track.track, exists: false, status: 'none',
      license_term: null, granted_at: null, expires_at: null, order_id: null
    }])) as Record<ProductCode, LicenseRecord>
  }
}
const TERM_OPTIONS: { value: LicenseTerm; label: string }[] = [
  { value: 'week', label: '1 Week' },
  { value: 'month', label: '1 Month' },
  { value: 'year', label: '1 Year' },
  { value: 'lifetime', label: 'Lifetime' }
]
const TERM_LABEL: Record<LicenseTerm, string> = { week: 'Weekly', month: 'Monthly', year: 'Yearly', lifetime: 'Lifetime' }
const SOURCE_LABEL: Record<string, string> = {
  website: 'Website/Admin', google_play: 'Google Play', admin_lifetime: 'Admin lifetime',
  google_play_lifetime: 'Google Play lifetime', paymongo_lifetime: 'Website lifetime', manual_lifetime: 'Verified manual lifetime'
}
const STATUS_LABEL: Record<LicenseStatus, string> = { active: 'ACTIVE', expired: 'EXPIRED', revoked: 'REVOKED', none: 'NOT LICENSED' }
function dateLabel(value: string | null) {
  if (!value) return 'No expiry recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unknown expiry' : date.toLocaleString()
}
function lastAccessLabel(user: ManagedUser) {
  if (user.last_access_source === 'website_activity') return 'Last accessed'
  if (user.last_access_source === 'last_sign_in_baseline') return 'Last sign-in (baseline)'
  return 'Created (baseline)'
}
function retentionLabel(user: ManagedUser) {
  switch (user.retention_status) {
    case 'active_license_protected': return 'ACTIVE LICENSE · PROTECTED'
    case 'renewal_grace': return `RENEWAL GRACE · ${dateLabel(user.retention_due_at)}`
    case 'free_account_grace': return `FREE ACCOUNT · GRACE UNTIL ${dateLabel(user.retention_due_at)}`
    case 'free_account_active': return `FREE ACCOUNT · RECENT ACTIVITY · RETENTION DATE ${dateLabel(user.retention_due_at)}`
    case 'deletion_due': return 'DELETION ELIGIBLE'
    case 'pending_payment_hold': return 'PENDING PAYMENT · ON HOLD'
    case 'admin_protected': return 'ADMIN · PROTECTED'
    case 'admin_audit_hold': return 'ADMIN AUDIT · ON HOLD'
    default: return `FREE ACCOUNT · RETENTION DATE ${dateLabel(user.retention_due_at)}`
  }
}
function retentionTone(status: ManagedUser['retention_status']): React.CSSProperties {
  if (status === 'active_license_protected' || status === 'admin_protected') {
    return { color: 'var(--success, #15803d)', borderColor: 'color-mix(in srgb, var(--success, #15803d) 35%, var(--border))', background: 'var(--accent-soft)' }
  }
  if (status === 'deletion_due') {
    return { color: 'var(--danger, #b91c1c)', borderColor: 'color-mix(in srgb, var(--danger, #b91c1c) 35%, var(--border))', background: 'var(--bg-elevated)' }
  }
  return { color: 'var(--text-muted)', borderColor: 'var(--border)', background: 'var(--bg-elevated)' }
}
function safeMessage(error: unknown) {
  const value = error instanceof Error ? error.message : ''
  return !value || /supabase|postgrest|postgres|sqlstate|edge function|jwt|fetch failed|row[- ]level security/i.test(value)
    ? 'License administration is temporarily unavailable. Please refresh and try again.'
    : value
}
export default function AdminLicensesScreen() {
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'users' | 'activity'>('users')
  const [audit, setAudit] = useState<AuditRecord[]>([])
  const [query, setQuery] = useState('')
  const [userSort, setUserSort] = useState<'name-asc' | 'joined-desc' | 'joined-asc'>('joined-desc')
  const [activeLicenseOnly, setActiveLicenseOnly] = useState(false)
  const [retentionFilter, setRetentionFilter] = useState<'all' | ManagedUser['retention_status']>('all')
  const [terms, setTerms] = useState<Record<string, LicenseTerm>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busyKey, setBusyKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [authorized, setAuthorized] = useState(false)
  const [message, setMessage] = useState('')
  const [auditWarning, setAuditWarning] = useState('')
  const [canManageAdminAccess, setCanManageAdminAccess] = useState(false)
  const [adminAccessFeedback, setAdminAccessFeedback] = useState<{ userId: string; message: string } | null>(null)
  const call = useCallback(async (body: Record<string, unknown>) => {
    if (!supabase) throw new Error('License administration is not configured.')
    const { data, error } = await supabase.functions.invoke('admin-license-management', { body })
    if (error) {
      if (body.action === 'set-admin-access' && error.context instanceof Response) {
        const failure = await error.context.json().catch(() => null)
        if (typeof failure?.error === 'string') throw new Error(failure.error)
      }
      throw error
    }
    if (data?.error) throw new Error(data.error)
    return data
  }, [])
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await call({ action: 'list', compact: true })
      setUsers(Array.isArray(result.users) ? result.users.map(hydrateManagedUser) : [])
      setAudit(Array.isArray(result.audit) ? result.audit : [])
      setAuditWarning(result.auditWarning || '')
      setCanManageAdminAccess(result.can_manage_admin_access === true)
      setAuthorized(true)
    } catch (error) {
      setCanManageAdminAccess(false)
      setAuthorized(false)
      setMessage(safeMessage(error))
    } finally {
      setLoading(false)
    }
  }, [call])
  useEffect(() => { void withPageLoading('Loading license administration', () => load()) }, [load])
  const filteredUsers = useMemo(() => {
    const value = query.trim().toLowerCase()
    const matching = users.filter(user => {
      const matchesSearch = !value || (user.email + ' ' + (user.display_name || '') + ' ' + user.id).toLowerCase().includes(value)
      const hasActiveLicense = Object.values(user.licenses || {}).some(license => license?.status === 'active')
      const matchesRetention = retentionFilter === 'all' || user.retention_status === retentionFilter
      return matchesSearch && (!activeLicenseOnly || hasActiveLicense) && matchesRetention
    })

    return matching.sort((a, b) => {
      if (userSort === 'joined-desc' || userSort === 'joined-asc') {
        const aDate = Date.parse(a.created_at) || 0
        const bDate = Date.parse(b.created_at) || 0
        const delta = userSort === 'joined-desc' ? bDate - aDate : aDate - bDate
        if (delta !== 0) return delta
      }

      const nameOrder = (a.display_name || '').localeCompare(b.display_name || '', undefined, { sensitivity: 'base' })
      return nameOrder || (a.email || '').localeCompare(b.email || '', undefined, { sensitivity: 'base' })
    })
  }, [users, query, userSort, activeLicenseOnly, retentionFilter])
  const totals = useMemo(() => {
    const counts = { active: 0, expired: 0, revoked: 0, none: 0 }
    for (const user of users) for (const track of TRACKS) counts[user.licenses[track.code]?.status || 'none']++
    return counts
  }, [users])
  const statusStyle = (status: LicenseStatus): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', padding: '.25rem .4rem',
    border: '1px solid ' + (status === 'active' ? 'var(--success, #15803d)' : status === 'revoked' ? 'var(--danger, #b91c1c)' : 'var(--border)'),
    color: status === 'active' ? 'var(--success, #15803d)' : status === 'revoked' ? 'var(--danger, #b91c1c)' : 'var(--text-muted)',
    background: 'var(--bg-elevated)', fontSize: '.68rem', fontWeight: 900, letterSpacing: '.03em'
  })
  const updateAdminAccess = async (user: ManagedUser) => {
    const enabled = user.admin_access !== 'appointed'
    const confirmation = enabled
      ? 'Appoint ' + user.email + ' as an admin? They will be able to manage licenses, review payments, and edit the question bank.'
      : 'Remove admin access for ' + user.email + '?'
    if (!window.confirm(confirmation)) return
    setBusyKey(user.id + ':admin')
    setAdminAccessFeedback(null)
    try {
      await call({ action: 'set-admin-access', userId: user.id, targetEmail: user.email, enabled })
      await load()
      setAdminAccessFeedback({ userId: user.id, message: enabled ? 'Admin access granted.' : 'Admin access removed.' })
    } catch (error) {
      setAdminAccessFeedback({ userId: user.id, message: safeMessage(error) })
    } finally {
      setBusyKey('')
    }
  }
  const grant = async (user: ManagedUser, track: typeof TRACKS[number], term: LicenseTerm) => {
    const key = user.id + ':' + track.code
    const license = user.licenses[track.code]
    const lifetime = term === 'lifetime'
    const extend = license.status === 'active' && license.license_term !== 'lifetime'
    const prompt = lifetime
      ? 'Grant lifetime access to ' + track.label + ' for ' + user.email + '?'
      : (extend ? 'Extend ' : 'Activate ') + track.label + ' for ' + user.email + ' (' + TERM_LABEL[term] + ')?'
    if (!window.confirm(prompt)) return
    setBusyKey(key)
    setMessage('')
    try {
      const result = await withPageLoading('Updating license', () => call({ action: 'grant', userId: user.id, productCode: track.code, term, note: notes[key] || '' }))
      setMessage(track.label + ' license updated for ' + user.email + '. ' + (lifetime ? 'Lifetime access.' : 'Expires ' + dateLabel(result.expiresAt)) + (result.warning ? ' Warning: ' + result.warning : ''))
      await load()
    } catch (error) {
      setMessage(safeMessage(error))
    } finally {
      setBusyKey('')
    }
  }
  const revoke = async (
    user: ManagedUser,
    track: typeof TRACKS[number],
    source: 'website' | 'admin-lifetime' | 'purchased-lifetime' = 'website'
  ) => {
    const key = user.id + ':' + track.code
    const purchased = source === 'purchased-lifetime'
    const label = purchased ? 'purchased lifetime access' : source === 'admin-lifetime' ? 'manual lifetime grant' : 'website license'
    const confirmation = 'Revoke ' + label + ' for ' + track.label + ' for ' + user.email + '?'
    const detail = purchased ? ' This changes reviewer access only. Any separate license for this track stays active.' : ''
    if (!window.confirm(confirmation + detail)) return
    setBusyKey(key)
    setMessage('')
    try {
      const result = await withPageLoading('Revoking license', () => call({
        action: purchased ? 'revoke-purchased-lifetime' : 'revoke',
        userId: user.id,
        productCode: track.code,
        ...(source === 'admin-lifetime' ? { term: 'lifetime' } : {}),
        note: notes[key] || ''
      }))
      setMessage(purchased && result.changed === false
        ? 'No active lifetime purchase access remains for ' + track.label + ' for ' + user.email + '.'
        : track.label + ' ' + label + ' revoked for ' + user.email + (result.warning ? ' Warning: ' + result.warning : ''))
      await load()
    } catch (error) {
      setMessage(safeMessage(error))
    } finally {
      setBusyKey('')
    }
  }
  const card: React.CSSProperties = {
    background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 10,
    padding: '1rem', marginBottom: '1rem', minWidth: 0
  }
  const field: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '.65rem .7rem', marginTop: '.3rem',
    background: 'var(--bg-elevated)', color: 'var(--text)', border: '1px solid var(--border)',
    borderRadius: 6, font: 'inherit', minHeight: 40
  }
  return <div className="screen" style={{ width: 'min(calc(100% - 1rem), 1180px)', maxWidth: 1180, margin: '0 auto', paddingBottom: '2rem' }}>
    <style>{`
      .admin-users-toolbar{display:grid;gap:.7rem;margin-bottom:.7rem}
      .admin-license-filters{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) max-content max-content;align-items:end;gap:.65rem}
      .admin-license-filters label{display:grid;gap:.35rem;min-width:0;color:var(--text-muted);font-size:.8rem;font-weight:800}
      .admin-license-filters>button{height:44px;min-width:0;padding:.55rem .8rem}
      .admin-active-license-toggle{white-space:nowrap;border:1px solid var(--border)}
      .admin-active-license-toggle[aria-pressed="true"]{border-color:var(--accent)}
      .admin-active-license-toggle__check{display:inline-block;width:1em;flex-shrink:0}
      @media(max-width:900px){.admin-license-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:520px){.admin-license-filters{grid-template-columns:minmax(0,1fr)}}
      .admin-user-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.5rem}
      .admin-user-card{display:block;width:100%;min-width:0;text-align:left;background:var(--bg-card);border:1px solid var(--border);border-radius:8px;padding:.7rem .8rem;color:var(--text);cursor:pointer}
      .admin-user-card:hover{border-color:var(--accent);background:var(--bg-elevated)}
      .admin-license-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.65rem}
      .admin-license-tile{border:1px solid var(--border);padding:.7rem;min-width:0;background:var(--bg-card)}
      .admin-license-tile button{min-height:38px}
      .admin-license-modal{width:min(100%,900px);max-height:90dvh;overflow:hidden;display:flex;flex-direction:column;background:var(--bg-card);color:var(--text);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:12px;box-shadow:0 24px 70px rgba(0,0,0,.4)}
      .admin-license-modal-body{overflow:auto;padding:1rem}
      @media(max-width:900px){.admin-user-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:760px){.admin-license-grid{grid-template-columns:1fr}.admin-license-modal{max-height:92dvh}.admin-license-modal-body{padding:.7rem}}
      @media(max-width:520px){.admin-user-grid{grid-template-columns:1fr}}
    `}</style>
    <AdminNavigation />
    <h1 className="page-title" style={{ textAlign: 'left' }}>User License Management</h1>
    <p className="subtitle">Manage every registered Hyperion account and its track access. Manual changes apply immediately and are recorded separately from payment submissions.</p>
    {message && <div role="status" aria-live="polite" style={{ ...card, borderColor: /Warning:/i.test(message) ? 'var(--warning, #c2410c)' : 'var(--border)' }}>{message}</div>}
    {!authorized ? <section style={card}>
      <p>{loading ? 'Loading accounts and license statuses…' : 'The user-license dashboard could not load. Confirm that you are signed in with an email listed in the server-side ADMIN_EMAILS secret.'}</p>
      <button type="button" className="btn btn-outline" disabled={loading} onClick={() => { setMessage(''); void load() }}>Retry</button>
    </section> : <>
      <section style={{ ...card, background: 'var(--bg-elevated)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: '.5rem' }}>
          {[
            ['USERS', users.length],
            ['ACTIVE TRACK LICENSES', totals.active],
            ['EXPIRED', totals.expired],
            ['REVOKED', totals.revoked]
          ].map(([label, value]) => <div key={label} style={{ minWidth: 0, border: '1px solid var(--border)', background: 'var(--bg-card)', padding: '.65rem' }}>
            <div style={{ fontWeight: 900, fontSize: '1.2rem' }}>{value}</div>
            <div style={{ fontSize: '.62rem', fontWeight: 850, color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{label}</div>
          </div>)}
        </div>
      </section>
      <div role="tablist" aria-label="License administration sections" style={{ display: 'flex', gap: 6, borderBottom: '1px solid var(--border)', marginBottom: '1rem', overflowX: 'auto' }}>
        <button
          type="button"
          role="tab"
          id="admin-license-users-tab"
          aria-selected={activeTab === 'users'}
          aria-controls="admin-license-users-panel"
          onClick={() => { setActiveTab('users'); setSelectedUserId(null) }}
          style={{ flex: '1 0 160px', padding: '.8rem .9rem', border: '1px solid var(--border)', borderBottom: activeTab === 'users' ? '3px solid var(--accent)' : '1px solid var(--border)', background: activeTab === 'users' ? 'var(--bg-card)' : 'var(--bg-elevated)', color: 'var(--text)', fontWeight: 900, cursor: 'pointer', textAlign: 'center' }}
        >REGISTERED USERS ({users.length})</button>
        <button
          type="button"
          role="tab"
          id="admin-license-activity-tab"
          aria-selected={activeTab === 'activity'}
          aria-controls="admin-license-activity-panel"
          onClick={() => { setActiveTab('activity'); setSelectedUserId(null) }}
          style={{ flex: '1 0 190px', padding: '.8rem .9rem', border: '1px solid var(--border)', borderBottom: activeTab === 'activity' ? '3px solid var(--accent)' : '1px solid var(--border)', background: activeTab === 'activity' ? 'var(--bg-card)' : 'var(--bg-elevated)', color: 'var(--text)', fontWeight: 900, cursor: 'pointer', textAlign: 'center' }}
        >ADMIN LICENSE ACTIVITY ({audit.length})</button>
      </div>
      {activeTab === 'users' && <div id="admin-license-users-panel" role="tabpanel" aria-labelledby="admin-license-users-tab">
      <label style={{ display: 'block', marginBottom: '1rem', color: 'var(--text-muted)', fontWeight: 800 }}>SEARCH USERS BY NAME, EMAIL, OR USER ID
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Type an email, name, or user ID…" style={field} />
      </label>
      <div className="admin-users-toolbar">
        <h2 style={{ margin: 0, fontSize: '1rem' }}>{retentionFilter === 'deletion_due' ? 'Deletion-eligible users' : retentionFilter === 'all' ? (activeLicenseOnly ? 'Users with active licenses' : 'Registered users') : retentionFilter === 'renewal_grace' || retentionFilter === 'free_account_grace' ? 'Users in grace period' : 'Filtered registered users'} ({filteredUsers.length})</h2>
        <div className="admin-license-filters">
          <label>
            RETENTION
            <select aria-label="Filter by account retention status" value={retentionFilter} onChange={event => { setRetentionFilter(event.target.value as typeof retentionFilter); setSelectedUserId(null) }} style={{ ...field, minWidth: 0, minHeight: 44, margin: 0, padding: '.55rem .65rem', fontSize: '.82rem' }}>
              <option value="all">All retention statuses</option>
              <option value="deletion_due">Deletion eligible</option>
              <option value="free_account_grace">Free-account grace period</option>
              <option value="renewal_grace">License renewal grace</option>
              <option value="free_account_active">Within inactivity period</option>
              <option value="active_license_protected">Active license protected</option>
              <option value="pending_payment_hold">Pending payment hold</option>
              <option value="admin_protected">Admin protected</option>
              <option value="admin_audit_hold">Admin audit hold</option>
            </select>
          </label>
          <label>
            SORT
            <select aria-label="Sort users" value={userSort} onChange={event => setUserSort(event.target.value as typeof userSort)} style={{ ...field, minWidth: 0, minHeight: 44, margin: 0, padding: '.55rem .65rem', fontSize: '.82rem' }}>
              <option value="name-asc">Alphabetical (A–Z)</option>
              <option value="joined-desc">Date joined (newest first)</option>
              <option value="joined-asc">Date joined (oldest first)</option>
            </select>
          </label>
          <button
            type="button"
            className={`btn admin-active-license-toggle ${activeLicenseOnly ? 'btn-primary' : 'btn-outline'}`}
            aria-pressed={activeLicenseOnly}
            onClick={() => { setActiveLicenseOnly(value => !value); setSelectedUserId(null) }}
          >
            <span className="admin-active-license-toggle__check" aria-hidden="true" style={{ visibility: activeLicenseOnly ? 'visible' : 'hidden' }}>✓</span>
            Active licenses only
          </button>
          <button type="button" className="btn btn-outline" disabled={loading} onClick={() => void withPageLoading('Refreshing users and licenses', () => load())}>{loading ? 'Refreshing…' : 'Refresh users'}</button>
        </div>
      </div>
      {loading ? <section style={card}>Loading license records…</section> : filteredUsers.length ? (
        <div className="admin-user-grid">
          {filteredUsers.map(user => <button
            key={user.id}
            type="button"
            className="admin-user-card"
            onClick={() => { setAdminAccessFeedback(null); setSelectedUserId(user.id) }}
            aria-label={'Manage licenses for ' + (user.display_name || user.email || 'Hyperion user')}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '.4rem', flexWrap: 'wrap' }}><strong style={{ fontSize: '.9rem', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{user.display_name || 'Hyperion user'}</strong><TrackCategoryBadge category={user.track_category} />{user.admin_access && user.admin_access !== 'none' && <span style={statusStyle('active')}>{user.admin_access === 'owner' ? 'OWNER' : 'ADMIN'}</span>}</span>
            <span style={{ display: 'block', marginTop: '.2rem', color: 'var(--text-muted)', fontSize: '.8rem', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{user.email || '(email unavailable)'}</span>
            <span style={{ display: 'block', marginTop: '.45rem', color: 'var(--text-muted)', fontSize: '.72rem', lineHeight: 1.4, overflowWrap: 'anywhere' }}>{lastAccessLabel(user)}: {dateLabel(user.last_accessed_at)}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', marginTop: '.4rem', padding: '.22rem .4rem', border: '1px solid', borderRadius: 999, fontSize: '.62rem', lineHeight: 1.3, fontWeight: 850, ...retentionTone(user.retention_status) }}>{retentionLabel(user)}</span>
          </button>)}
        </div>
      ) : <section style={card}>No registered users match this search.</section>}

      {selectedUserId && (() => {
        const user = users.find(item => item.id === selectedUserId)
        if (!user) return null
        const adminAccessMessage = adminAccessFeedback?.userId === user.id ? adminAccessFeedback.message : ''
        return createPortal(<div
          role="presentation"
          onClick={() => setSelectedUserId(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 20000, display: 'grid', placeItems: 'center', padding: '1rem', background: 'rgba(3,8,18,.76)', boxSizing: 'border-box', overflowY: 'auto' }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-license-modal-title"
            className="admin-license-modal"
            onClick={event => event.stopPropagation()}
            style={{ position: 'relative', zIndex: 1, width: 'min(900px, calc(100vw - 2rem))', maxHeight: 'calc(100dvh - 2rem)', minHeight: 220, overflow: 'hidden', display: 'flex', flexDirection: 'column', background: 'var(--bg-card)', color: 'var(--text)', border: '1px solid var(--border)', borderTop: '3px solid var(--accent)', borderRadius: 12, boxShadow: '0 24px 70px rgba(0,0,0,.5)' }}
          >
            <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '1rem', borderBottom: '1px solid var(--border)', background: 'var(--bg-elevated)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}><h2 id="admin-license-modal-title" style={{ margin: 0, fontSize: '1.15rem', overflowWrap: 'anywhere' }}>{user.display_name || 'Hyperion user'}</h2><TrackCategoryBadge category={user.track_category} /></div>
                <div style={{ marginTop: '.25rem', color: 'var(--text-muted)', fontSize: '.88rem', overflowWrap: 'anywhere' }}>{user.email || '(email unavailable)'}</div>
                <div style={{ marginTop: '.25rem', color: 'var(--text-muted)', fontSize: '.72rem' }}>Joined {dateLabel(user.created_at)}</div>
                <div style={{ marginTop: '.35rem', color: 'var(--text-muted)', fontSize: '.78rem', lineHeight: 1.45 }}>{lastAccessLabel(user)}: {dateLabel(user.last_accessed_at)}</div>
                <div style={{ display: 'inline-flex', marginTop: '.4rem', padding: '.25rem .45rem', border: '1px solid', borderRadius: 999, fontSize: '.65rem', fontWeight: 850, ...retentionTone(user.retention_status) }}>{retentionLabel(user)}</div>
              </div>
              <button type="button" className="btn btn-outline" onClick={() => setSelectedUserId(null)} aria-label="Close user license details" style={{ flexShrink: 0 }}>CLOSE ✕</button>
            </header>
            <div className="admin-license-modal-body">
              {canManageAdminAccess && <section aria-label="Admin access" style={{ ...card, padding: '.75rem' }}>
                <strong>ADMIN ACCESS</strong>
                {user.admin_access === 'owner' || user.admin_access === 'configured' ? (
                  <p style={{ margin: '.4rem 0 0', fontSize: '.82rem' }}>{user.admin_access === 'owner' ? 'Owner account' : 'Admin access managed in server settings'}</p>
                ) : (
                  <div style={{ marginTop: '.5rem' }}>
                    <button type="button" className="btn btn-outline"
                      style={{ minHeight: 44 }}
                      disabled={!!busyKey || !user.email || (user.admin_access !== 'appointed' && !user.email_verified)}
                      onClick={() => void updateAdminAccess(user)}>
                      {busyKey === user.id + ':admin' ? 'Saving…' : user.admin_access === 'appointed' ? 'Remove admin access' : 'Appoint as admin'}
                    </button>
                    {user.admin_access !== 'appointed' && !user.email_verified && <p style={{ margin: '.4rem 0 0', fontSize: '.82rem' }}>This user must verify their email first.</p>}
                  </div>
                )}
                <div role="status" style={{ marginTop: adminAccessMessage ? '.4rem' : 0, fontSize: '.82rem' }}>{adminAccessMessage}</div>
              </section>}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: '.9rem' }}>
                <strong>LICENSES &amp; SUBSCRIPTIONS</strong>
                <details>
                  <summary style={{ cursor: 'pointer', color: 'var(--accent)', fontSize: '.75rem', fontWeight: 800 }}>USER ID</summary>
                  <code style={{ display: 'block', maxWidth: 360, overflowWrap: 'anywhere', fontSize: '.7rem', marginTop: '.3rem' }}>{user.id}</code>
                </details>
              </div>
              <div className="admin-license-grid">
                {TRACKS.map(track => {
                  const license = user.licenses[track.code]
                  const key = user.id + ':' + track.code
                  const grantOptions = license.has_manual_lifetime
                    ? TERM_OPTIONS.filter(option => option.value !== 'lifetime')
                    : TERM_OPTIONS
                  const term = grantOptions.find(option => option.value === terms[key])?.value ?? 'month'
                  const busy = busyKey === key
                  return <div key={track.code} className="admin-license-tile">
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '.85rem' }}>{track.label}</strong>
                      <span style={statusStyle(license.status)}>{STATUS_LABEL[license.status]}</span>
                    </div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '.78rem', lineHeight: 1.45, margin: '.45rem 0' }}>
                      {license.source ? (license.source.split('+').map(source => SOURCE_LABEL[source] || source).join(' + ') + ' · ') : ''}
                      {license.license_term ? TERM_LABEL[license.license_term] + ' · ' : ''}
                      {license.exists ? (license.license_term === 'lifetime' ? 'No expiry' : license.expires_at ? 'Expires ' + dateLabel(license.expires_at) : 'No expiry recorded') : 'No license record'}
                    </div>
                    <label style={{ display: 'block', fontSize: '.72rem', fontWeight: 800, color: 'var(--text-muted)' }}>DURATION TO GRANT
                      <select value={term} onChange={event => setTerms(old => ({ ...old, [key]: event.target.value as LicenseTerm }))} style={{ ...field, marginBottom: '.55rem' }}>
                        {grantOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    <label style={{ display: 'block', fontSize: '.72rem', fontWeight: 800, color: 'var(--text-muted)' }}>ADMIN NOTE (OPTIONAL)
                      <input value={notes[key] || ''} onChange={event => setNotes(old => ({ ...old, [key]: event.target.value }))} placeholder="Reason for manual change" style={field} />
                    </label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: '.65rem' }}>
                      <button type="button" className="btn btn-primary" disabled={!!busyKey} onClick={() => void grant(user, track, term)} style={{ flex: '1 1 145px', fontSize: '.72rem' }}>{busy ? 'SAVING…' : term === 'lifetime' ? 'GRANT LIFETIME' : license.status === 'active' && license.license_term !== 'lifetime' ? 'EXTEND LICENSE' : 'ACTIVATE LICENSE'}</button>
                      {(license.has_revocable_website ?? (license.exists && license.status !== 'revoked')) && !license.has_active_google_play && <button type="button" className="btn btn-outline" disabled={!!busyKey} onClick={() => void revoke(user, track)} style={{ flex: '1 1 95px', borderColor: 'var(--danger, #b91c1c)', color: 'var(--danger, #b91c1c)', fontSize: '.72rem' }}>REVOKE</button>}
                      {license.has_manual_lifetime && <button type="button" className="btn btn-outline" disabled={!!busyKey} onClick={() => void revoke(user, track, 'admin-lifetime')} style={{ flex: '1 1 145px', borderColor: 'var(--danger, #b91c1c)', color: 'var(--danger, #b91c1c)', fontSize: '.72rem' }}>REVOKE LIFETIME GRANT</button>}
                      {license.has_purchased_lifetime && <button type="button" className="btn btn-outline" disabled={!!busyKey} onClick={() => void revoke(user, track, 'purchased-lifetime')} style={{ flex: '1 1 145px', borderColor: 'var(--danger, #b91c1c)', color: 'var(--danger, #b91c1c)', fontSize: '.72rem' }}>REVOKE PURCHASED LIFETIME</button>}
                      {license.has_active_google_play && <div style={{ flexBasis: '100%', color: 'var(--text-muted)', fontSize: '.72rem', lineHeight: 1.4 }}>Google Play access is verified server-side. Cancel or revoke the subscription through Google Play; access remains until its verified entitlement ends.</div>}
                    </div>
                  </div>
                })}
              </div>
            </div>
          </section>
        </div>, document.body)
      })()}
      </div>}
      {activeTab === 'activity' && <section id="admin-license-activity-panel" role="tabpanel" aria-labelledby="admin-license-activity-tab" style={card}>
        <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Recent admin license activity</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: '.8rem' }}>Manual activation, extension, and revocation actions are listed here independently from payment records.</p>
        {auditWarning && <p role="status" style={{ color: 'var(--warning, #c2410c)' }}>{auditWarning}</p>}
        {audit.length ? <div style={{ display: 'grid', gap: '.5rem' }}>
          {audit.map(item => <div key={item.id} style={{ padding: '.65rem', border: '1px solid var(--border)', background: 'var(--bg-elevated)' }}>
            <strong style={{ fontSize: '.8rem' }}>{item.action.toUpperCase()} · {TRACKS.find(track => track.code === item.product_code)?.label || item.product_code}</strong>
            <div style={{ color: 'var(--text-muted)', fontSize: '.78rem', overflowWrap: 'anywhere', marginTop: '.2rem' }}>{item.user_email} · by {item.admin_email}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: '.72rem', marginTop: '.2rem' }}>{dateLabel(item.created_at)}{item.new_expires_at ? ' · Expires ' + dateLabel(item.new_expires_at) : ''}{item.license_term ? ' · ' + TERM_LABEL[item.license_term] : ''}</div>
            {item.note && <div style={{ fontSize: '.75rem', marginTop: '.25rem' }}>Note: {item.note}</div>}
          </div>)}
        </div> : <p style={{ color: 'var(--text-muted)', fontSize: '.82rem' }}>No manual license changes have been recorded yet.</p>}
      </section>}
    </>}
  </div>
}
