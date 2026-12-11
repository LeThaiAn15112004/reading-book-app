import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Suspense, lazy, useEffect, useRef, type ReactNode } from 'react'
import { ImportQueueCard } from './components/import/ImportQueueCard'
import { AppToast } from './components/chrome/AppToast'
import { timeRouteChange } from './hooks/app/responsivenessTiming'
import { startTranslationProgress } from './screens/Reader/logic/translation/translationStore'
import { useTranslationModelReadyToast } from './hooks/app/useTranslationModelReadyToast'
import { MiniPlayerBar } from './components/audio/MiniPlayerBar'
import { startMiniPlayerSync } from './screens/AudioBook/logic/miniPlayerSync'
import { startMediaSessionBridge } from './screens/AudioBook/logic/mediaSessionBridge'
import { miniPlayerReservedHeight, useMiniPlayerUiStore } from './screens/AudioBook/logic/miniPlayerUiStore'
import { startImportQueue } from './hooks/library/importQueueStore'
import { startConnectivity } from './hooks/app/connectivityStore'
import { startConnectivityNotice } from './hooks/app/connectivityNoticeStore'
import { registerCloudLinkCheck } from './hooks/app/useLinkedLibraries'
import { ConnectivityNotice } from './components/chrome/ConnectivityNotice'
import {
  AppAppearanceBridge,
  AppMenubar,
  AppNavProvider,
  AppTitlebar,
  AppTitleProvider,
  GlobalReadingPrefsProvider,
  ImmersiveReadingProvider,
  OpenReadingProvider,
  PhoneNav,
  ReaderChromeMenuProvider,
  ReminderNavigationBridge,
  SessionFlushBridge,
  useImmersiveReading,
} from './components/chrome'
import { isFeatureAvailable, isMobileHost } from './platforms/host'
import { announceUiReady } from './platforms/ui-ready'
import { LibraryScreen } from './screens/Library/LibraryScreen'
import { ReaderRoute } from './screens/ReaderRoute'
import { SettingsScreen } from './screens/Settings/SettingsScreen'
import { SplashScreen } from './screens/Splash/SplashScreen'
import { ShortcutsBridge } from './shortcuts'
import { usePremiumStore } from './hooks/app/premiumStore'
import { useAdsStore } from './hooks/app/adsStore'
import { SpikeEpubScreen } from './spikes/epub-engine/SpikeEpubScreen'
import { RouteErrorBoundary } from './components/errors/RouteErrorBoundary'
import { flushReaderBeforeError } from './screens/Reader/logic/session/flushBeforeError'

/**
 * Device trial pages: in development, or in a phone UI built with `npm run android:trial` (`build-web.mjs --trials`
 * sets `VITE_READMATE_TRIALS=1`): `npm run android` builds the WebView UI in production mode, where `DEV` is false.
 * Any other build drops the imports.
 */
const TRIALS = import.meta.env.DEV || import.meta.env.VITE_READMATE_TRIALS === '1'

/** Spec 020-4: the Typewriter keyboard trial page — trial builds only (see `TRIALS`). */
const SpikeTypewriterScreen = TRIALS
  ? lazy(() => import('./spikes/typewriter-keyboard/SpikeTypewriterScreen').then((m) => ({ default: m.SpikeTypewriterScreen })))
  : null
/** Spec 020-5 (T021): the book index device trial page — trial builds only. */
const BookIndexTrialPage = TRIALS
  ? lazy(() => import('./screens/Reader/phone/debug/BookIndexTrialPage').then((m) => ({ default: m.BookIndexTrialPage })))
  : null

/** Spec 020-9 (T013): the TXT typing-speed trial T1 — trial builds only. */
const TxtEditTrialPage = TRIALS
  ? lazy(() => import('./screens/Reader/phone/debug/TxtEditTrialPage').then((m) => ({ default: m.TxtEditTrialPage })))
  : null

/** Spec 020-7 (T038): the translation device trial page — trial builds on the phone only. */
const TranslationTrialPage = TRIALS
  ? lazy(() => import('./screens/Reader/phone/debug/TranslationTrialPage').then((m) => ({ default: m.TranslationTrialPage })))
  : null

function AppChromeFrame({ children }: { children: ReactNode }) {
  const { immersive } = useImmersiveReading()
  // Spec 016: the import queue runs for the whole app session (and restores the phone's saved queue).
  // Spec 021: mirror Main's connectivity state (the phone has none and stays online).
  useEffect(() => {
    void startConnectivity()
    // Spec 021 (FR-015): one short notice when the connection changes while URL / cloud imports are affected.
    return startConnectivityNotice()
  }, [])
  useEffect(() => {
    // Spec 021 (research R5): a restored cloud job checks that its provider is still linked (Desktop only).
    if (isFeatureAvailable('urlImport')) registerCloudLinkCheck()
    void startImportQueue()
  }, [])
  // Spec 020-7 FR-018i: translation model loads are followed for the whole session ("{model} is ready" on any screen).
  useEffect(() => startTranslationProgress(), [])
  // Spec 020-7 FR-018f: a phone model download that finishes is announced on every screen (no-op on the computer).
  useTranslationModelReadyToast()
  // Spec 018: the listening session reaches Main (floating window, tray) for the whole app session — Desktop only.
  useEffect(() => startMiniPlayerSync(), [])
  // Spec 018 US3: the same session in the system's media controls (media flyout, media keys).
  useEffect(() => startMediaSessionBridge(), [])
  // FR-020: the mini player bar never covers content. The text reader keeps its own text clear of the bar (above its
  // footer); every other screen is laid out above it here.
  const { pathname } = useLocation()
  const reserved = useMiniPlayerUiStore(miniPlayerReservedHeight)
  const padBottom = pathname.startsWith('/reader/') ? 0 : reserved

  return (
    <div
      className="app-frame flex h-screen flex-col overflow-hidden"
      data-immersive-reading={immersive ? '' : undefined}
    >
      <div
        className={`relative z-[200] shrink-0 overflow-hidden transition-[max-height,opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          immersive
            ? 'pointer-events-none max-h-0 -translate-y-full opacity-0'
            : 'max-h-[200px] translate-y-0 opacity-100'
        }`}
        aria-hidden={immersive || undefined}
      >
        {/* Desktop window chrome; the Mobile host has a bottom tab bar instead (spec 008 T070, spec 013 US5). */}
        {isFeatureAvailable('desktopChrome') ? (
          <>
            <AppTitlebar />
            <AppMenubar />
          </>
        ) : null}
      </div>
      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{ paddingBottom: padBottom, ['--mini-player-height' as string]: `${reserved}px` }}
      >
        {children}
        <MiniPlayerBar />
        {/* Spec 016: background import progress — above every route, inside the content area (clear of PhoneNav). */}
        <ImportQueueCard />
        {/* Spec 020-7 (R9): the app-wide message ("{model} is ready"), on every screen. */}
        <AppToast />
        {/* Spec 021 (FR-015): the connection notice (polite live region, never takes focus). */}
        <ConnectivityNotice />
      </div>
      {/* Phone tab bar: after the content, so it stays fixed at the bottom while the screen scrolls (FR-021). */}
      {isFeatureAvailable('desktopChrome') ? null : <PhoneNav />}
    </div>
  )
}

/**
 * Spec 020-7 (R13): developer timing of a screen change, from the render that sees the new route (this bridge renders
 * before the routes) to the next animation frame. A no-op unless timing is on.
 */
function RouteTimingBridge() {
  const { pathname } = useLocation()
  const lastRef = useRef<string | null>(null)
  if (lastRef.current !== pathname) {
    if (lastRef.current !== null) timeRouteChange()
    lastRef.current = pathname
  }
  return null
}

/** Once the first route after the boot splash is on screen, the phone host may hide its system splash. */
function UiReadyBridge() {
  const { pathname } = useLocation()
  useEffect(() => {
    if (pathname !== '/') {
      announceUiReady()
      // Spec 023: phone ads start after the first real screen has painted (a no-op on Desktop and when started).
      void useAdsStore.getState().start()
      // Spec 025: Premium checks the store after the first screen (the record already answered before it).
      usePremiumStore.getState().start()
    }
  }, [pathname])
  return null
}

function App() {
  return (
    <HashRouter>
      <AppTitleProvider>
        <AppNavProvider>
          <GlobalReadingPrefsProvider>
            <AppAppearanceBridge />
            <OpenReadingProvider>
              <ReaderChromeMenuProvider>
                <ImmersiveReadingProvider>
                  <UiReadyBridge />
                  <RouteTimingBridge />
                  <SessionFlushBridge />
                  <ReminderNavigationBridge />
                  <ShortcutsBridge />
                  <AppChromeFrame>
                    <Routes>
                      <Route
                        path="/"
                        element={
                          <RouteErrorBoundary place="route.splash">
                            <SplashScreen />
                          </RouteErrorBoundary>
                        }
                      />
                      <Route
                        path="/library"
                        element={
                          <RouteErrorBoundary place="route.library">
                            <LibraryScreen />
                          </RouteErrorBoundary>
                        }
                      />
                      <Route
                        path="/reader/:bookId"
                        element={
                          <RouteErrorBoundary place="route.reader" onCaught={flushReaderBeforeError}>
                            <ReaderRoute />
                          </RouteErrorBoundary>
                        }
                      />
                      <Route
                        path="/settings/:section?"
                        element={
                          <RouteErrorBoundary place="route.settings">
                            <SettingsScreen />
                          </RouteErrorBoundary>
                        }
                      />
                      {/* T3.1 spike harness — not linked from Library → Reader */}
                      <Route path="/spike/epub" element={<SpikeEpubScreen />} />
                      {SpikeTypewriterScreen ? (
                        <Route
                          path="/spike/typewriter"
                          element={
                            <Suspense fallback={null}>
                              <SpikeTypewriterScreen />
                            </Suspense>
                          }
                        />
                      ) : null}
                      {BookIndexTrialPage ? (
                        <Route
                          path="/spike/book-index"
                          element={
                            <Suspense fallback={null}>
                              <BookIndexTrialPage />
                            </Suspense>
                          }
                        />
                      ) : null}
                      {TxtEditTrialPage ? (
                        <Route
                          path="/spike/txt-edit"
                          element={
                            <Suspense fallback={null}>
                              <TxtEditTrialPage />
                            </Suspense>
                          }
                        />
                      ) : null}
                      {TranslationTrialPage && isMobileHost() ? (
                        <Route
                          path="/spike/translation"
                          element={
                            <Suspense fallback={null}>
                              <TranslationTrialPage />
                            </Suspense>
                          }
                        />
                      ) : null}
                      <Route
                        path="*"
                        element={<Navigate to="/library" replace />}
                      />
                    </Routes>
                  </AppChromeFrame>
                </ImmersiveReadingProvider>
              </ReaderChromeMenuProvider>
            </OpenReadingProvider>
          </GlobalReadingPrefsProvider>
        </AppNavProvider>
      </AppTitleProvider>
    </HashRouter>
  )
}

export default App
