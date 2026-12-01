import { localProgressReady, subscribeLocalProgressReady } from './lib/localProgressIdentity'
import CookieConsent from './components/CookieConsent'
import AdminOnlineSection from './components/AdminOnlineSection'
import AccountTrackCategoryPrompt from './components/AccountTrackCategoryPrompt'
import { savedQuestionsReturnPath } from './lib/savedQuestionSets'
import { resolveTrackRouteSelection } from './lib/trackRouteSelection.mjs'
import type { Question } from './types/question'
import QuestionBookmarkButton from './components/QuestionBookmarkButton'
import QuestionMasteryButton from './components/QuestionMasteryButton'
import KeywordHighlightSetting from './components/KeywordHighlightSetting'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLicenseStore } from './stores/licenseStore'
import { shouldRefreshLicenseForAuthEvent } from './lib/licenseRefreshPolicy.mjs'
import { shouldRecordAccountActivity, canAttemptAccountActivity } from './lib/accountActivityPolicy.mjs'
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom'
import InstallPrompt from './components/InstallPrompt'
import RouteErrorBoundary from './components/RouteErrorBoundary'
import PaywallDialog from './components/PaywallDialog'
import TrackPurchaseDialog from './components/TrackPurchaseDialog'
import BottomNav from './components/BottomNav'
import TopLoadingIndicator from './components/TopLoadingIndicator'
import ResultsProcessing from './components/ResultsProcessing'
import { useUIStore } from './stores/uiStore'
import { usePracticeStore } from './stores/practiceStore'
import {
  AUTO_NEXT_MIN_DELAY_MS, AUTO_NEXT_MAX_DELAY_MS, DEFAULT_PRACTICE_AUTOMATIONS,
  PRACTICE_AUTOMATIONS_STORAGE_KEY, formatAutoNextDelayMs, loadPracticeAutomations,
  normalizeAutoNextDelayMs, stepAutoNextDelayMs,
  type PracticeAutomations
} from './lib/practiceAutomations'
import { supabase } from './lib/supabase'
import { startLearningProgressSync } from './lib/progressSync'
import { observeLocalQuestionMastery } from './stores/questionMasteryStore'
import { sessionRunnerPath } from './lib/sessionRunnerRoute'
import { useStudyTimeStore } from './stores/studyTimeStore'
import { withPageLoading } from './lib/pageLoading'
import { clearPaidQuestionCache } from './lib/questionBank'
import { getCachedOfflineEntitlementSnapshot } from './lib/offlineQuestionCache'
import { buyNowCheckoutPath, clearMatchingBuyNowReturn, clearPendingBuyNow, readPendingBuyNow } from './lib/pendingBuyNow'

const SavedQuestionConfigScreen = lazy(() => import('./screens/SavedQuestionConfigScreen'))
const HomeScreen = lazy(() => import('./screens/HomeScreen'))
const TrackSelectionScreen = lazy(() => import('./screens/TrackSelectionScreen'))
const AccountScreen = lazy(() => import('./screens/AccountScreen'))
const BasketScreen = lazy(() => import('./screens/BasketScreen'))
const AdminQrCheckoutScreen = lazy(() => import('./screens/AdminQrCheckoutScreen'))
const ManualPaymentScreen = lazy(() => import('./screens/ManualPaymentScreen'))
const OrdersPaymentHistoryScreen = lazy(() => import('./screens/OrdersPaymentHistoryScreen'))
const OAuthCallbackScreen = lazy(() => import('./screens/OAuthCallbackScreen'))
const AdminPaymentsScreen = lazy(() => import('./screens/AdminPaymentsScreen'))
const AdminLicensesScreen = lazy(() => import('./screens/AdminLicensesScreen'))
const AdminQuestionBankScreen = lazy(() => import('./screens/AdminQuestionBankScreen'))
const AdminPosterGeneratorScreen = lazy(() => import('./screens/AdminPosterGeneratorScreen'))
const AdminQrEditorScreen = lazy(() => import('./screens/AdminQrEditorScreen'))
const TrackHubScreen = lazy(() => import('./screens/TrackHubScreen'))
const AboutScreen = lazy(() => import('./screens/AboutScreen'))
const TermsScreen = lazy(() => import('./screens/TermsScreen'))
const PrivacyPolicyScreen = lazy(() => import('./screens/PrivacyPolicyScreen'))
const PracticeConfigScreen = lazy(() => import('./screens/PracticeConfigScreen'))
const PracticeCompetenceScreen = lazy(() => import('./screens/PracticeCompetenceScreen'))
const PracticeQuizScreen = lazy(() => import('./screens/PracticeQuizScreen'))
const DrillScreen = lazy(() => import('./screens/DrillScreen'))
const QuickScanCompetenceScreen = lazy(() => import('./screens/QuickScanCompetenceScreen'))
const QuickScanViewerScreen = lazy(() => import('./screens/QuickScanViewerScreen'))
const MockExamScreen = lazy(() => import('./screens/MockExamScreen'))
const MockExamRunner = lazy(() => import('./screens/MockExamScreen').then((module) => ({ default: module.MockExamRunner })))
const HistoryScreen = lazy(() => import('./screens/HistoryScreen'))
const FlashcardsScreen = lazy(() => import('./screens/FlashcardsScreen'))
const BookmarksScreen = lazy(() => import('./screens/BookmarksScreen'))
const MasteredQuestionsScreen = lazy(() => import('./screens/MasteredQuestionsScreen'))
const VaultScreen = lazy(() => import('./screens/VaultScreen'))
const SearchScreen = lazy(() => import('./screens/SearchScreen'))
const StudyTimeScreen = lazy(() => import('./screens/StudyTimeScreen'))
const InstallGuideScreen = lazy(() => import('./screens/InstallGuideScreen'))
const AndroidInstallGuideScreen = lazy(() => import('./screens/InstallGuideScreen').then(module => ({ default: module.AndroidInstallGuideScreen })))
const ComputerInstallGuideScreen = lazy(() => import('./screens/InstallGuideScreen').then(module => ({ default: module.ComputerInstallGuideScreen })))
const IOSInstallGuideScreen = lazy(() => import('./screens/IOSInstallGuideScreen'))

// Supabase may fall back to the configured Site URL (/) when the requested
// OAuth callback URL is absent from the Auth redirect allowlist. The dashboard
// must recover a guest's recently selected Buy Now checkout after sign-in.
function DashboardLanding() {
  const navigate = useNavigate()
  const location = useLocation()
  const [checkingPurchase, setCheckingPurchase] = useState(() => readPendingBuyNow() !== null)

  useEffect(() => {
    const pending = readPendingBuyNow()
    if (!pending || !supabase) {
      setCheckingPurchase(false)
      return
    }

    let active = true
    let redirected = false
    const resumePurchase = (hasSession: boolean) => {
      if (!active || redirected) return
      if (!hasSession) {
        setCheckingPurchase(false)
        return
      }
      const selection = readPendingBuyNow()
      if (!selection) {
        setCheckingPurchase(false)
        return
      }
      const destination = buyNowCheckoutPath(selection.code, selection.term)
      redirected = true
      clearPendingBuyNow()
      clearMatchingBuyNowReturn(destination)
      navigate(destination, { replace: true })
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      // A late OAuth SIGNED_IN can arrive after the initial session check.
      if (session?.user) resumePurchase(true)
    })
    void supabase.auth.getSession()
      .then(({ data, error }) => resumePurchase(!error && Boolean(data.session?.user)))
      .catch(() => resumePurchase(false))

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [navigate])

  if (checkingPurchase) {
    return <div className="screen" role="status" aria-live="polite" style={{ minHeight: 220, display: 'grid', placeItems: 'center' }}>
      Completing sign-in and opening Checkout…
    </div>
  }
  return <>{location.pathname === '/' && <InstallPrompt variant="modal" iosOnly />}<TrackSelectionScreen /></>
}

export default function App() {
  const localOwnerReady = useSyncExternalStore(subscribeLocalProgressReady, localProgressReady, () => false)
  const refreshCloudEntitlements = useLicenseStore((s) => s.refreshCloudEntitlements)
  const cloudTrackIds = useLicenseStore((s) => s.cloudTrackIds)
  const entitlementsVerified = useLicenseStore((s) => s.entitlementsVerified)
  const isAllAccessUnlocked = useLicenseStore((s) => s.isAllAccessUnlocked)
  const currentTrack = usePracticeStore((s) => s.track)
  const activeSessionId = usePracticeStore((s) => s.sessionId)
  const sessionSource = usePracticeStore(s => s.source)
  const sessionFinished = usePracticeStore(s => s.finished)
  const completionError = usePracticeStore(s => s.completionError)
  const finishing = usePracticeStore(s => s.finishing)
  const isFreeSession = usePracticeStore((s) => s.isFreeSession)
  const sessionLoading = usePracticeStore((s) => s.loading)
  const sessionQuestionCount = usePracticeStore((s) => s.questions.length)
  const showPaywall = useUIStore((s) => s.showPaywall)
  const location = useLocation()
  const navigate = useNavigate()
  const isInstallGuide = location.pathname === '/install' || location.pathname.startsWith('/install/')
  const showOwnerContent = localOwnerReady || isInstallGuide || /^\/(account|auth|checkout|basket|orders|manual-payment|admin)(\/|$)/.test(location.pathname)
  const [resumeSession, setResumeSession] = useState<{ mode: 'PRACTICE' | 'DRILL' | 'MOCK'; track: string | null; competenceId: string | null } | null>(null)
  useEffect(() => { if (!localOwnerReady) setResumeSession(null) }, [localOwnerReady])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine)
  const theme = useUIStore((s) => s.theme)
  const toggleTheme = useUIStore((s) => s.toggleTheme)
  const q = usePracticeStore((s) => s.questions[s.currentIndex])
  const [quickScanQuestion, setQuickScanQuestion] = useState<Question | null>(null)
  const [textScale, setTextScale] = useState(() => Number(localStorage.getItem('hyperion-question-text-scale')) || 100)
  const [automations, setAutomations] = useState(loadPracticeAutomations)
  const persistAutomations = (updated: PracticeAutomations) => {
    localStorage.setItem(PRACTICE_AUTOMATIONS_STORAGE_KEY, JSON.stringify(updated))
    window.dispatchEvent(new CustomEvent('hyperion:practice-settings', { detail: updated }))
  }
  const updateAutomation = (key: 'directAnswer' | 'autoNextCorrect' | 'autoNextWrong', value: boolean) => setAutomations(old => {
    const updated = { ...old, [key]: value }
    persistAutomations(updated)
    return updated
  })
  const updateAutoNextDelay = (key: 'delayCorrectMs' | 'delayWrongMs', delayMs: number) => setAutomations(old => {
    const defaultDelay = DEFAULT_PRACTICE_AUTOMATIONS[key]
    const updated = { ...old, [key]: normalizeAutoNextDelayMs(delayMs, defaultDelay) }
    persistAutomations(updated)
    return updated
  })

  const [entitlementsChecked, setEntitlementsChecked] = useState(false)
  const lastCloudTrackIds = useRef<string[]>([])
  useEffect(() => {
    let alive = true
    let refreshInFlight: Promise<void> | null = null
    let forcedRefreshQueued = false
    let observedAuthUserId: string | null = null

    const refresh = async (showLoadingIndicator = false, force = false) => {
      // Focus and visibility events often fire together. Share one request and avoid
      // repeatedly querying entitlements while the app is already active.
      if (refreshInFlight) {
        // If the signed-in account changes during a request, run one fresh check
        // after the current request finishes so an old account cannot win the race.
        if (force) forcedRefreshQueued = true
        return refreshInFlight
      }

      const task = (async () => {
        try {
          if (showLoadingIndicator) {
            await withPageLoading('Checking licenses and access', () => refreshCloudEntitlements())
          } else {
            await refreshCloudEntitlements()
          }
        } catch {
          // A failed refresh must not leave protected routes displaying their
          // question directory forever. Unverified access is never paid access.
        } finally {
          if (alive) setEntitlementsChecked(true)
        }
      })()
      refreshInFlight = task
      try {
        await task
      } finally {
        if (refreshInFlight === task) refreshInFlight = null
        if (forcedRefreshQueued && alive) {
          forcedRefreshQueued = false
          void refresh(false, true)
        }
      }
    }

    // One authoritative check during app startup. Supabase emits INITIAL_SESSION
    // as part of initialization; it must NOT cause a second identical request.
    void refresh(true, true)
    const authListener = supabase?.auth.onAuthStateChange((event, session) => {
      const nextUserId = session?.user?.id ?? null
      if (event === 'INITIAL_SESSION') {
        observedAuthUserId = nextUserId
        return
      }
      const previousUserId = observedAuthUserId
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') observedAuthUserId = nextUserId
      if (!shouldRefreshLicenseForAuthEvent(event, previousUserId, nextUserId)) return
      clearPaidQuestionCache()
      if (event === 'SIGNED_OUT') {
        // Auth can report SIGNED_OUT after a transient refresh-token failure.
        // Do not destroy an otherwise valid signed offline lease. Explicit
        // Sign Out buttons revoke that lease through clearLicense() themselves.
        void useLicenseStore.getState().refreshCachedEntitlements()
        setEntitlementsChecked(true)
        return
      }
      setEntitlementsChecked(false)
      // Defer the async auth lookup out of Supabase's auth-event callback.
      window.setTimeout(() => { void refresh(false, true) }, 0)
    })
    const refreshOnWake = () => {
      if (document.visibilityState === 'visible') {
        // Never call Supabase just because the tab regained focus.
        // Re-check signed local expiry (including timers suspended during sleep).
        void useLicenseStore.getState().refreshCachedEntitlements()
      }
    }
    const refreshOnOnline = () => {
      // Connectivity returning must not auto-poll licenses. Failed manual/login
      // sync remains retryable from the account page.
      void useLicenseStore.getState().refreshCachedEntitlements()
    }
    window.addEventListener('focus', refreshOnWake)
    document.addEventListener('visibilitychange', refreshOnWake)
    window.addEventListener('online', refreshOnOnline)
    return () => {
      alive = false
      window.removeEventListener('focus', refreshOnWake)
      document.removeEventListener('visibilitychange', refreshOnWake)
      window.removeEventListener('online', refreshOnOnline)
      authListener?.data.subscription.unsubscribe()
    }
  }, [refreshCloudEntitlements])

  useEffect(() => startLearningProgressSync(), [])
  useEffect(() => observeLocalQuestionMastery(), [])

  useEffect(() => {
    const updateConnectionState = () => setIsOnline(navigator.onLine)
    window.addEventListener('online', updateConnectionState)
    window.addEventListener('offline', updateConnectionState)
    return () => {
      window.removeEventListener('online', updateConnectionState)
      window.removeEventListener('offline', updateConnectionState)
    }
  }, [])

  useEffect(() => {
    const client = supabase
    // Free/expired accounts have no reason to write optional activity data.
    // The only necessary Supabase traffic for them is account/licensing/payment traffic.
    if (!client || !entitlementsVerified || (!isAllAccessUnlocked && cloudTrackIds.length === 0)) return
    let active = true
    let inFlight = false

    const recordActivity = async () => {
      if (!active || inFlight || document.visibilityState !== 'visible') return
      // Claim the in-flight slot before resolving Auth or validating the local
      // grant: focus, visibility and token refresh can fire together.
      inFlight = true
      try {
        const { data: { session } } = await client.auth.getSession()
        const userId = session?.user?.id
        if (!userId || !active) return
        const storageKey = `hyperion:last-website-activity:${userId}`
        const attemptKey = `hyperion:website-activity-last-attempt:${userId}`
        // Cross-tab, per-account success hints avoid redundant Auth/Edge/SQL
        // work on route changes, token refreshes and repeated page loads.
        // Never allow a hint to grant a license: the signed lease is still
        // checked below before any cloud request.
        let lastReported = 0
        let lastAttempt = 0
        try {
          lastReported = Number(localStorage.getItem(storageKey) || 0)
          lastAttempt = Number(localStorage.getItem(attemptKey) || 0)
        } catch { /* optional hint */ }
        try {
          lastReported = Math.max(lastReported, Number(sessionStorage.getItem(storageKey) || 0))
          lastAttempt = Math.max(lastAttempt, Number(sessionStorage.getItem(attemptKey) || 0))
        } catch { /* optional hint */ }
        const now = Date.now()
        if (!shouldRecordAccountActivity(lastReported, now) || !canAttemptAccountActivity(lastAttempt, now)) return

        // The license store may briefly hold the previous account's grant
        // during a Google account switch. Verify the signed, account-bound
        // offline lease locally before making any network activity request.
        const lease = await getCachedOfflineEntitlementSnapshot(userId)
        if (!active || !lease || lease.userId !== userId ||
            (!lease.isAdmin && Object.keys(lease.trackExpiries).length === 0)) return
        // Mark an attempt before sending so a temporary Auth/network outage
        // cannot cause a burst of retries on every focus/visibility event.
        try { localStorage.setItem(attemptKey, String(Date.now())) } catch { /* optional cross-tab throttle */ }
        try { sessionStorage.setItem(attemptKey, String(Date.now())) } catch { /* optional throttle */ }
        const { error } = await client.functions.invoke('record-user-activity')
        if (!error && active) {
          const recordedAt = String(Date.now())
          try { localStorage.setItem(storageKey, recordedAt) } catch { /* optional cross-tab hint */ }
          try { sessionStorage.setItem(storageKey, recordedAt) } catch { /* optional reload hint */ }
        }
      } catch {
        // Tracking is best effort and must never prevent a page from loading.
      } finally {
        inFlight = false
      }
    }

    void recordActivity()
    const onResume = () => { void recordActivity() }
    window.addEventListener('focus', onResume)
    window.addEventListener('online', onResume)
    document.addEventListener('visibilitychange', onResume)
    // A continuously visible study tab may never get another focus event.
    // One inexpensive hourly local check keeps account-retention activity
    // fresh, while the six-hour owner-scoped hint prevents extra Edge writes.
    const activityHeartbeat = window.setInterval(onResume, 60 * 60 * 1000)
    const authListener = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') {
        window.setTimeout(() => { void recordActivity() }, 0)
      }
    })

    return () => {
      active = false
      window.removeEventListener('focus', onResume)
      window.removeEventListener('online', onResume)
      document.removeEventListener('visibilitychange', onResume)
      window.clearInterval(activityHeartbeat)
      authListener.data.subscription.unsubscribe()
    }
  // Route transitions do not require another activity check. Entitlement
  // changes and the focus/visibility/online events above cover revisits.
  }, [entitlementsVerified, cloudTrackIds, isAllAccessUnlocked])


  useEffect(() => {
    let alive = true
    let sessionKnown = false
    let hasSession = false
    let progressReady = false
    let initialCheckInRecorded = false
    let fallbackTimer: number | undefined

    const recordInitialCheckIn = () => {
      if (!alive || initialCheckInRecorded || !localProgressReady()) return
      initialCheckInRecorded = true
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
      useStudyTimeStore.getState().recordDailyCheckIn()
    }

    const reconcileInitialCheckIn = () => {
      if (!sessionKnown) return
      if (!hasSession || progressReady) {
        recordInitialCheckIn()
        return
      }
      if (fallbackTimer === undefined) {
        // Keep the app usable offline, but allow cloud progress to hydrate first when possible.
        fallbackTimer = window.setTimeout(recordInitialCheckIn, 12_000)
      }
    }

    const handleProgressReady = () => {
      progressReady = true
      reconcileInitialCheckIn()
      // A newly signed-in account may have been hydrated after an anonymous/local check-in.
      if (initialCheckInRecorded && localProgressReady()) useStudyTimeStore.getState().recordDailyCheckIn()
    }

    const handleAuthChange = (_event: string, session: { user?: { id: string } } | null) => {
      sessionKnown = true
      hasSession = Boolean(session?.user)
      if (!hasSession) {
        progressReady = true
        if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
        fallbackTimer = undefined
      }
      reconcileInitialCheckIn()
    }

    const handleResume = () => {
      if (initialCheckInRecorded && localProgressReady() && document.visibilityState === 'visible') {
        useStudyTimeStore.getState().recordDailyCheckIn()
      }
    }

    window.addEventListener('hyperion:learning-progress-ready', handleProgressReady)
    window.addEventListener('focus', handleResume)
    document.addEventListener('visibilitychange', handleResume)
    const authListener = supabase?.auth.onAuthStateChange(handleAuthChange)

    if (!supabase) {
      sessionKnown = true
      progressReady = true
      reconcileInitialCheckIn()
    } else {
      void supabase.auth.getSession().then(({ data }) => {
        if (!alive) return
        sessionKnown = true
        hasSession = Boolean(data.session?.user)
        if (!hasSession) progressReady = true
        reconcileInitialCheckIn()
      }).catch(() => {
        if (!alive) return
        sessionKnown = true
        hasSession = false
        progressReady = true
        reconcileInitialCheckIn()
      })
    }

    return () => {
      alive = false
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
      authListener?.data.subscription.unsubscribe()
      window.removeEventListener('hyperion:learning-progress-ready', handleProgressReady)
      window.removeEventListener('focus', handleResume)
      document.removeEventListener('visibilitychange', handleResume)
    }
  }, [])


  useEffect(() => {
    const handleProgressRestored = (event: Event) => {
      const detail = (event as CustomEvent<{
        hasActiveSession?: boolean
        mode?: 'PRACTICE' | 'DRILL' | 'MOCK' | null
        track?: string | null
        competenceId?: string | null
      }>).detail
      if (!detail?.hasActiveSession || !detail.mode) {
        setResumeSession(null)
        return
      }
      if (location.pathname === '/mock/exam' || location.pathname === '/practice/quiz') return
      setResumeSession({ mode: detail.mode, track: detail.track ?? null, competenceId: detail.competenceId ?? null })
    }
    window.addEventListener('hyperion:learning-progress-restored', handleProgressRestored)
    return () => window.removeEventListener('hyperion:learning-progress-restored', handleProgressRestored)
  }, [location.pathname])

  const isPracticeQuiz = location.pathname === '/practice/quiz'
  const isMockRunner = location.pathname === '/mock/exam'
  const requestedRunnerSessionId = (isPracticeQuiz || isMockRunner) ? new URLSearchParams(location.search).get('resume') : null
  // Cloud/local hydration can temporarily restore a different practice session.
  // Let the quiz screen load the URL-pinned session before any question is shown
  // or the entitlement guard decides whether to redirect the visitor.
  const isRestoringPinnedRunner = !!requestedRunnerSessionId && activeSessionId !== requestedRunnerSessionId
  const isQuestionRunner = isPracticeQuiz || isMockRunner
  const currentMode = usePracticeStore((s) => s.mode)
  const showPracticeMastery = isPracticeQuiz && currentMode === 'PRACTICE' && !sessionSource &&
    !sessionFinished && !sessionLoading && !isRestoringPinnedRunner
  const isQuickScanViewer = location.pathname === '/quick-scan/view'
  const isFlashcards = location.pathname === '/flashcards'
  const quickScanKeys: Record<string, string> = { oic_nw: 'DECK_OIC_NW', gmdss: 'GMDSS_GOC', engine_ew: 'ENGINE_OIC_EW', deck_mgt: 'DECK_MGT', engine_mgt: 'ENGINE_MGT' }
  const quickScanTrack = isQuickScanViewer ? quickScanKeys[new URLSearchParams(location.search).get('track') || 'oic_nw'] || 'DECK_OIC_NW' : null
  const flashcardTrack = isFlashcards ? quickScanKeys[new URLSearchParams(location.search).get('track') || 'oic_nw'] || 'DECK_OIC_NW' : null
  const guardedTrack = isQuestionRunner ? currentTrack : quickScanTrack ?? flashcardTrack
  const hasGuardedTrackLicense = !!guardedTrack && entitlementsVerified && (isAllAccessUnlocked || cloudTrackIds.includes('ALL') || cloudTrackIds.includes(guardedTrack))
  const permittedFreeRunner = isFreeSession && isPracticeQuiz && currentMode === 'PRACTICE'
  const showQuestionAccessCheck = !isRestoringPinnedRunner && !!guardedTrack && (isQuestionRunner || isQuickScanViewer || isFlashcards)
    && (!entitlementsChecked || (!hasGuardedTrackLicense && !permittedFreeRunner))

  useEffect(() => {
    const hadTrackAccessRemoved = lastCloudTrackIds.current.some(trackId => !cloudTrackIds.includes(trackId))
    if (hadTrackAccessRemoved || !entitlementsVerified) clearPaidQuestionCache()
    lastCloudTrackIds.current = cloudTrackIds
  }, [cloudTrackIds, entitlementsVerified])
  // License changes gate access in the screens and question-bank authorization.
  // They must never erase the user's saved study data or offline recovery copies.


  useEffect(() => {
    if (!localOwnerReady || !entitlementsChecked || isRestoringPinnedRunner || (!isQuestionRunner && !isQuickScanViewer && !isFlashcards) || !guardedTrack) return
    if (isQuestionRunner && (sessionLoading || sessionQuestionCount === 0)) return
    const allowed = entitlementsVerified && (isAllAccessUnlocked || cloudTrackIds.includes('ALL') || cloudTrackIds.includes(guardedTrack))
    if (allowed) return
    // Only Free Reviewer practice sessions may continue without a paid track.
    // Mock Exam is never a free runner, including old saved free-mock sessions.
    const isPermittedFreeRunner = isFreeSession && isPracticeQuiz && currentMode === 'PRACTICE'
    if (isQuestionRunner && isPermittedFreeRunner) return
    const trackParam: Record<string, string> = {
      DECK_OIC_NW: 'oic_nw', GMDSS_GOC: 'gmdss', ENGINE_OIC_EW: 'engine_ew',
      DECK_MGT: 'deck_mgt', ENGINE_MGT: 'engine_mgt'
    }
    clearPaidQuestionCache()
    // Closing access is not an intentional discard. Retain resumable answers locally.
    if (isQuestionRunner) void usePracticeStore.getState().saveProgress().catch(() => undefined)
    navigate('/track?track=' + (trackParam[guardedTrack] || 'oic_nw'), { replace: true })
    useUIStore.getState().openPaywall('This paid question view needs a current, verified license. Renew access or reconnect to check your subscription.')
  }, [localOwnerReady, entitlementsChecked, entitlementsVerified, cloudTrackIds, isAllAccessUnlocked, isRestoringPinnedRunner, isQuestionRunner, isQuickScanViewer, isFlashcards, guardedTrack, isFreeSession, currentMode, sessionLoading, sessionQuestionCount, navigate])

  // Free Reviewer is the only non-mock practice setup available without a license.
  // Direct URLs must obey the same access rule as the track-hub buttons.
  const isPracticeSetup = location.pathname === '/practice/competences' || location.pathname === '/practice'
  const setupParams = new URLSearchParams(location.search)
  const { key: setupTrackKey, track: setupTrack } = resolveTrackRouteSelection(
    setupParams.get('track'), quickScanKeys, 'oic_nw'
  )
  const setupMode = setupParams.get('mode') || ''
  const isExplicitFreeReviewerSetup = setupParams.get('free') === '1' && setupMode !== 'drill'
  // The unscoped Mistakes Notebook aggregates every licensed track and has its
  // own per-item access filtering. Only a track-scoped notebook requires this gate.
  const isOtherProtectedTrackScreen = ['/drill', '/quick-scan', '/search'].includes(location.pathname)
    || (location.pathname === '/vault' && setupParams.has('track'))
  const setupNeedsLicense = (isPracticeSetup && !isExplicitFreeReviewerSetup) || isOtherProtectedTrackScreen
  const hasActiveSetupLicense = entitlementsVerified && (
    isAllAccessUnlocked || cloudTrackIds.includes('ALL') ||
    (setupTrack != null && cloudTrackIds.includes(setupTrack))
  )
  // Do not mount protected pages, fetch private counts, or expose a competence
  // directory while entitlement restoration and the redirect are pending.
  const showTrackAccessCheck = setupNeedsLicense && (!entitlementsChecked || !hasActiveSetupLicense)

  useEffect(() => {
    if (!localOwnerReady || !entitlementsChecked || !setupNeedsLicense || hasActiveSetupLicense) return

    navigate('/track?track=' + setupTrackKey, { replace: true })
    useUIStore.getState().openPaywall(
      setupMode === 'drill' || location.pathname === '/drill'
        ? 'Drill requires an active license for this track.'
        : 'This feature requires an active license for this track. Free Reviewer remains available without a purchase. UNLOCK FULL REVIEWER to access Timed Mock Exam.'
    )
  }, [localOwnerReady, entitlementsChecked, setupNeedsLicense, hasActiveSetupLicense, setupTrackKey, setupMode, location.pathname, navigate])

  const hideNav = [
    '/practice/quiz',
    '/mock/exam',
    '/quick-scan/view',
    '/auth/callback'
  ].some((p) => location.pathname.startsWith(p))

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <TopLoadingIndicator />
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '0.45rem 1rem',
            textAlign: 'center',
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-card)',
            color: 'var(--warning, #b45309)',
            fontSize: '0.78rem',
            lineHeight: 1.45
          }}
        >
          <strong>OFFLINE MODE</strong>
          {' · '}Only questions already saved on this device and saved sessions are available. New sign-ins, checkout, license changes, and cloud sync need an internet connection.
        </div>
      )}
      {localOwnerReady && !showQuestionAccessCheck && (isQuestionRunner || isQuickScanViewer) && (
        <header
          aria-label="Question navigation"
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: showPracticeMastery ? 6 : 12,
            padding: showPracticeMastery ? '0.6rem 0.55rem' : '0.7rem 1rem',
            paddingTop: 'calc(0.7rem + env(safe-area-inset-top))',
            background: 'var(--bg-card)',
            borderBottom: '1px solid var(--border)',
            boxShadow: '0 2px 8px rgba(0,0,0,0.18)'
          }}
        >
          <button
            type="button"
            onClick={() => { if (isQuickScanViewer) navigate('/quick-scan?track=' + (new URLSearchParams(location.search).get('track') || 'oic_nw')); else if (isPracticeQuiz && sessionFinished) navigate(savedQuestionsReturnPath(sessionSource) || '/practice'); else if (isPracticeQuiz) window.dispatchEvent(new Event('hyperion:request-exit-practice')); else window.dispatchEvent(new Event('hyperion:request-exit-mock')) }}
            aria-label={isQuickScanViewer ? 'Back to Quick Scan competences' : isMockRunner ? 'Back to mock exam overview' : sessionSource?.collection === 'bookmarks' ? 'Back to Bookmarks' : sessionSource?.collection === 'mistakes' ? 'Back to Mistakes Notebook' : 'Back to practice setup'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              minHeight: 42,
              padding: '0.45rem 0.7rem',
              border: '1px solid var(--border)',
              borderRadius: 8,
              background: 'var(--bg-elevated)',
              color: 'var(--text)',
              fontWeight: 700
            }}
          >
            <span aria-hidden="true">←</span>
            Back
          </button>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', fontWeight: 700 }}>
            {isQuickScanViewer ? 'QUICK SCAN' : isMockRunner ? 'MOCK EXAM' : 'PRACTICE'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: showPracticeMastery ? 4 : 10, position: 'relative' }}>
            {!isMockRunner && <QuestionBookmarkButton question={isQuickScanViewer ? quickScanQuestion ?? undefined : isRestoringPinnedRunner ? undefined : q} paidAtSave={isQuickScanViewer || !isFreeSession} showLabel={showPracticeMastery} />}
            {showPracticeMastery && q && <QuestionMasteryButton question={q} free={isFreeSession} />}
            <button
              type="button"
              onClick={() => setSettingsOpen(v => !v)}
              aria-label="Question settings"
              aria-expanded={settingsOpen}
              title="Question settings"
              style={{ display: 'grid', placeItems: 'center', width: 44, height: 44, border: 0, borderRadius: 8, background: 'transparent', color: 'var(--text)', padding: 8, cursor: 'pointer' }}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" width="27" height="27" fill="currentColor">
                <path d="M19.14 12.94c.04-.31.06-.62.06-.94s-.02-.63-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.61l-1.92-3.32a.5.5 0 0 0-.58-.2l-2.39.96a7.3 7.3 0 0 0-1.63-.94l-.36-2.52a.49.49 0 0 0-.49-.4h-3.82a.49.49 0 0 0-.49.4L9.24 5.37c-.59.24-1.13.56-1.63.94L5.22 5.35a.5.5 0 0 0-.58.2L2.72 8.87a.5.5 0 0 0 .12.61l2.03 1.58c-.05.31-.07.63-.07.94s.02.63.07.94l-2.03 1.58a.5.5 0 0 0-.12.61l1.92 3.32a.5.5 0 0 0 .58.2l2.39-.96c.5.38 1.04.7 1.63.94l.36 2.52a.49.49 0 0 0 .49.4h3.82a.49.49 0 0 0 .49-.4l.36-2.52c.59-.24 1.13-.56 1.63-.94l2.39.96a.5.5 0 0 0 .58-.2l1.92-3.32a.5.5 0 0 0-.12-.61l-2.03-1.58ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" />
              </svg>
            </button>
            {settingsOpen && <div style={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0, zIndex: 300, width: 'min(310px, calc(100vw - 24px))', maxHeight: '75vh', overflowY: 'auto', background: 'var(--bg-card)', color: 'var(--text)', border: '1px solid var(--border)', boxShadow: '0 8px 28px rgba(0,0,0,.22)' }}>
              <div style={{ padding: 12, fontWeight: 800, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)', background: 'var(--bg-elevated)' }}>DISPLAY SETTINGS</div>
              <KeywordHighlightSetting />
              <div style={{ width: '100%', padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: 'transparent', borderBottom: '1px solid var(--border)', color: 'var(--text)' }}><span>{theme === 'light' ? '☀ Daylight' : '☾ Night Mode'}</span><button type="button" role="switch" aria-label="Night Mode" aria-checked={theme !== 'light'} onClick={toggleTheme} style={{ position: 'relative', width: 64, height: 30, flexShrink: 0, padding: 3, border: 0, borderRadius: 999, cursor: 'pointer', background: theme !== 'light' ? '#16c60c' : '#d1d5db', transition: 'background 180ms ease', boxShadow: 'inset 0 1px 2px rgba(0,0,0,.14)' }}><span style={{ position: 'absolute', top: 3, left: theme !== 'light' ? 37 : 3, width: 24, height: 24, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.28)', transition: 'left 180ms ease' }} /><span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: theme !== 'light' ? 'flex-start' : 'flex-end', padding: '0 8px', color: theme !== 'light' ? '#ffffff' : '#374151', fontSize: 9, fontWeight: 900, pointerEvents: 'none' }}>{theme !== 'light' ? 'ON' : 'OFF'}</span></button></div>
              <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }}><div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><strong>Ｔ Text Size</strong><strong style={{ color: 'var(--accent)' }}>{textScale}%</strong></div><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}><button type="button" disabled={textScale <= 50} onClick={() => { const size = Math.max(50, textScale - 10); setTextScale(size); localStorage.setItem('hyperion-question-text-scale', String(size)); window.dispatchEvent(new CustomEvent('hyperion:text-scale', { detail: size })) }} style={{ padding: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--accent)', opacity: textScale <= 50 ? .45 : 1 }}>A−</button><button type="button" onClick={() => { setTextScale(100); localStorage.setItem('hyperion-question-text-scale', '100'); window.dispatchEvent(new CustomEvent('hyperion:text-scale', { detail: 100 })) }} style={{ padding: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--accent)' }}>100%</button><button type="button" disabled={textScale >= 150} onClick={() => { const size = Math.min(150, textScale + 10); setTextScale(size); localStorage.setItem('hyperion-question-text-scale', String(size)); window.dispatchEvent(new CustomEvent('hyperion:text-scale', { detail: size })) }} style={{ padding: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--accent)', opacity: textScale >= 150 ? .45 : 1 }}>A+</button></div></div>
{!isMockRunner && !isQuickScanViewer && <>
              <div style={{ padding: 12, fontWeight: 800, color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>PRACTICE AUTOMATIONS</div>
              {([['directAnswer','Direct Answer','Confirm without Check button'],['autoNextCorrect','Auto-Next (Correct)','Advance when correct'],['autoNextWrong','Auto-Next (Wrong)','Advance when incorrect']] as const).map(([key,title,desc]) => <div key={key} style={{ width: '100%', padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: 'transparent', borderBottom: '1px solid var(--border)', color: 'var(--text)', textAlign: 'left' }}><span><strong>{title}</strong><small style={{ display: 'block', color: 'var(--text-muted)' }}>{desc}</small></span><button type="button" role="switch" aria-label={title} aria-checked={automations[key]} onClick={() => updateAutomation(key, !automations[key])} style={{ position: 'relative', width: 64, height: 30, flexShrink: 0, padding: 3, border: 0, borderRadius: 999, cursor: 'pointer', background: automations[key] ? '#16c60c' : '#d1d5db', transition: 'background 180ms ease', boxShadow: 'inset 0 1px 2px rgba(0,0,0,.14)' }}><span style={{ position: 'absolute', top: 3, left: automations[key] ? 37 : 3, width: 24, height: 24, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 3px rgba(0,0,0,.28)', transition: 'left 180ms ease' }} /><span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: automations[key] ? 'flex-start' : 'flex-end', padding: '0 8px', color: automations[key] ? '#ffffff' : '#374151', fontSize: 9, fontWeight: 900, pointerEvents: 'none' }}>{automations[key] ? 'ON' : 'OFF'}</span></button></div>)}
              {([
                ['delayCorrectMs', 'Correct Answer Delay'],
                ['delayWrongMs', 'Wrong Answer Delay']
              ] as const).map(([key, label]) => {
                const delayMs = automations[key]
                const defaultMs = DEFAULT_PRACTICE_AUTOMATIONS[key]
                return <div key={key} style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <strong>{label}</strong>
                    <strong style={{ color: 'var(--accent)' }}>{formatAutoNextDelayMs(delayMs)}</strong>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <button type="button" aria-label={'Decrease ' + label} disabled={delayMs <= AUTO_NEXT_MIN_DELAY_MS}
                      onClick={() => updateAutoNextDelay(key, stepAutoNextDelayMs(delayMs, -1))}
                      style={{ padding: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--accent)', opacity: delayMs <= AUTO_NEXT_MIN_DELAY_MS ? .45 : 1 }}>−</button>
                    <button type="button" aria-label={'Reset ' + label} onClick={() => updateAutoNextDelay(key, defaultMs)}
                      style={{ padding: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--accent)' }}>{formatAutoNextDelayMs(defaultMs)}</button>
                    <button type="button" aria-label={'Increase ' + label} disabled={delayMs >= AUTO_NEXT_MAX_DELAY_MS}
                      onClick={() => updateAutoNextDelay(key, stepAutoNextDelayMs(delayMs, 1))}
                      style={{ padding: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--accent)', opacity: delayMs >= AUTO_NEXT_MAX_DELAY_MS ? .45 : 1 }}>+</button>
                  </div>
                </div>
              })}
              </>}
            </div>}
          </div>
        </header>
      )}
      {localOwnerReady && completionError && <div role="alert" style={{ padding: '1rem', color: 'var(--danger)', background: 'var(--bg-card)' }}>
        <p>{completionError}</p><button type="button" className="btn btn-primary" disabled={finishing} onClick={() => usePracticeStore.getState().finish()}>Retry saving completed session</button>
      </div>}
      {!showOwnerContent && <div role="status" className="screen">Opening your saved progress…</div>}
      <main hidden={!showOwnerContent} style={{ display: showOwnerContent ? undefined : 'none', flex: 1, minHeight: 0, background: 'var(--bg)' }}>
        {showOwnerContent && <div key={/^\/admin\/posters\/?$/.test(location.pathname) ? location.pathname : `${location.pathname}${location.search}`} className="route-transition" style={{ minHeight: "100%" }}>
        <RouteErrorBoundary>
        <Suspense fallback={<div role="status" aria-live="polite" style={{ minHeight: 220, display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>Loading Hyperion…</div>}>
        <Routes>
          <Route path="/" element={<DashboardLanding />} />
          <Route path="/account" element={<AccountScreen />} />
          <Route path="/manual-payment" element={<ManualPaymentScreen />} />
          <Route path="/orders" element={<AccountScreen key="orders"><OrdersPaymentHistoryScreen /></AccountScreen>} />
          <Route path="/checkout" element={<AccountScreen key="checkout"><BasketScreen /></AccountScreen>} />
          <Route path="/checkout/qr" element={<AdminQrCheckoutScreen />} />
          <Route path="/basket" element={<AccountScreen key="basket"><BasketScreen /></AccountScreen>} />
          <Route path="/auth/callback" element={<OAuthCallbackScreen />} />
          <Route path="/admin/licenses" element={<AdminOnlineSection title="User Licenses"><AdminLicensesScreen /></AdminOnlineSection>} />
          <Route path="/admin/payments" element={<AdminOnlineSection title="Payment Submissions"><AdminPaymentsScreen /></AdminOnlineSection>} />
          <Route path="/admin/questions" element={<AdminOnlineSection title="Question Bank"><AdminQuestionBankScreen /></AdminOnlineSection>} />
          <Route path="/admin/posters" element={<AdminPosterGeneratorScreen />} />
          <Route path="/admin/qr-editor" element={<AdminQrEditorScreen />} />
          <Route path="/tracks" element={<DashboardLanding />} />
          <Route path="/track" element={<TrackHubScreen />} />
          <Route path="/home" element={<HomeScreen />} />
          <Route path="/about" element={<AboutScreen />} />
          <Route path="/terms" element={<TermsScreen />} />
          <Route path="/privacy-policy" element={<PrivacyPolicyScreen />} />
          <Route path="/practice/competences" element={showTrackAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <PracticeCompetenceScreen />} />
          <Route path="/practice" element={showTrackAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <PracticeConfigScreen />} />
          <Route path="/saved-questions/config" element={<SavedQuestionConfigScreen />} />
          <Route path="/practice/quiz" element={showQuestionAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <PracticeQuizScreen />} />
          <Route path="/drill" element={showTrackAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <DrillScreen />} />
          <Route path="/quick-scan" element={showTrackAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <QuickScanCompetenceScreen />} />
          <Route path="/quick-scan/view" element={showQuestionAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <QuickScanViewerScreen onQuestionChange={setQuickScanQuestion} />} />
          <Route path="/mock" element={<MockExamScreen />} />
          <Route path="/mock/exam" element={showQuestionAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <MockExamRunner />} />
          <Route path="/history" element={<HistoryScreen />} />
          <Route path="/flashcards" element={showQuestionAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <FlashcardsScreen />} />
          <Route path="/bookmarks" element={<BookmarksScreen />} />
          <Route path="/mastered" element={<MasteredQuestionsScreen />} />
          <Route path="/vault" element={showTrackAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <VaultScreen />} />
          <Route path="/search" element={showTrackAccessCheck ? <div role="status" className="screen">Checking track license…</div> : <SearchScreen />} />
          <Route path="/studytime" element={<StudyTimeScreen />} />
          <Route path="/install" element={<InstallGuideScreen />} />
          <Route path="/install/android" element={<AndroidInstallGuideScreen />} />
          <Route path="/install/ios" element={<IOSInstallGuideScreen />} />
          <Route path="/install/computer" element={<ComputerInstallGuideScreen />} />
          <Route path="/streak" element={<StudyTimeScreen />} />
          <Route path="*" element={<TrackSelectionScreen />} />
        </Routes>
        </Suspense>
        </RouteErrorBoundary>
        </div>}
      </main>

      {!hideNav && <BottomNav />}
      {!isInstallGuide && <CookieConsent />}
      {!isInstallGuide && <AccountTrackCategoryPrompt />}
      {!isInstallGuide && localOwnerReady && <ResultsProcessing />}
      {!isInstallGuide && localOwnerReady && resumeSession && <div role="presentation" style={{ position: 'fixed', inset: 0, zIndex: 5000, background: 'rgba(3,8,18,.72)', display: 'grid', placeItems: 'center', padding: 16, boxSizing: 'border-box' }}>
        <section role="dialog" aria-modal="true" aria-labelledby="resume-learning-title" className="card" style={{ width: 'min(100%, 460px)', boxSizing: 'border-box', padding: 24, background: 'var(--bg-card)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 14, boxShadow: '0 24px 70px rgba(0,0,0,.4)' }}>
          <h2 id="resume-learning-title" style={{ marginTop: 0 }}>{resumeSession.mode === 'MOCK' ? 'Resume your mock exam?' : resumeSession.mode === 'DRILL' ? 'Resume your drill?' : 'Resume your practice session?'}</h2>
          <p style={{ color: 'var(--text-muted)', lineHeight: 1.5 }}>Hyperion found an unfinished session saved to your account. You can continue where you left off.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-outline" onClick={() => setResumeSession(null)}>NOT NOW</button>
            <button type="button" className="btn btn-primary" onClick={() => {
              const savedId = usePracticeStore.getState().sessionId
              const destination = savedId
                ? sessionRunnerPath({ id: savedId, mode: resumeSession.mode })
                : '/history'
              setResumeSession(null)
              navigate(destination)
            }}>RESUME SESSION</button>
          </div>
        </section>
      </div>}
      {!isInstallGuide && showPaywall && <PaywallDialog />}
      {!isInstallGuide && <TrackPurchaseDialog />}
    </div>
  )
}
