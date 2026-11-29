import { useState } from 'react'
import { Link } from 'react-router-dom'
import DesktopInstallBadge from '../components/DesktopInstallBadge'
import GooglePlayBadge from '../components/GooglePlayBadge'
import { getManualInstallInstructions, useInstallPrompt } from '../hooks/useInstallPrompt'
import './InstallGuideScreen.css'

type Device = 'android' | 'ios' | 'computer'

function DeviceIcon({ device }: { device: Device }) {
  if (device === 'ios') {
    return <svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor" aria-hidden="true">
      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79s-2 .76-3.25.82c-1.3.05-2.29-1.34-3.13-2.57-1.72-2.5-3.04-7.07-1.27-10.16.87-1.23 2.42-2.01 4.1-2.04 1.28-.03 2.49.86 3.28.86s2.26-1.06 3.81-.91c.65.03 2.48.26 3.65 1.98-.1.06-2.18 1.27-2.15 3.78.03 3.01 2.64 4.01 2.67 4.02-.03.07-.42 1.44-1.37 2.54M13.7 3.63c.7-.8 1.86-1.41 2.84-1.46.13 1.14-.33 2.29-1 3.12-.67.82-1.77 1.46-2.85 1.38-.15-1.11.4-2.28 1.01-3.04Z" />
    </svg>
  }

  return <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {device === 'android' ? (
      <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M10 18h4" /></>
    ) : (
      <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /></>
    )}
  </svg>
}

export function InstallDeviceLinks({ active }: { active?: Device }) {
  return <nav aria-label="Choose installation device" className={`install-guide__devices${active ? ' install-guide__devices--compact' : ''}`}>
    <Link to="/install/android" aria-current={active === 'android' ? 'page' : undefined} className="install-guide__device">
      <span className="install-guide__icon"><DeviceIcon device="android" /></span>
      <strong>Android</strong>
      {!active && <span>Google Play or Add to Home Screen</span>}
    </Link>
    <Link to="/install/ios" aria-current={active === 'ios' ? 'page' : undefined} className="install-guide__device">
      <span className="install-guide__icon"><DeviceIcon device="ios" /></span>
      <strong>Apple</strong>
      {!active && <span>iPhone and iPad · Safari guide</span>}
    </Link>
    <Link to="/install/computer" aria-current={active === 'computer' ? 'page' : undefined} className="install-guide__device">
      <span className="install-guide__icon"><DeviceIcon device="computer" /></span>
      <strong>Computer</strong>
      {!active && <span>Windows, Mac and Linux</span>}
    </Link>
  </nav>
}

export default function InstallGuideScreen() {
  return <main className="install-guide">
    <header className="install-guide__header">
      <p className="install-guide__eyebrow">HYPERION MARITIME</p>
      <h1>How to install Hyperion</h1>
      <p>Choose your device to see the installation steps. You can use Hyperion on Android, iPhone, iPad, Windows, Mac, and Linux.</p>
    </header>
    <h2 className="install-guide__section-title">Select your device</h2>
    <InstallDeviceLinks />
  </main>
}

function DetailLayout({ device, title, intro, children }: { device: Device; title: string; intro: string; children: React.ReactNode }) {
  return <main className="install-guide">
    <Link to="/install" className="install-guide__back">← All devices</Link>
    <header className="install-guide__header">
      <p className="install-guide__eyebrow">HYPERION MARITIME · INSTALLATION GUIDE</p>
      <h1>{title}</h1>
      <p>{intro}</p>
    </header>
    <InstallDeviceLinks active={device} />
    {children}
  </main>
}

export function AndroidInstallGuideScreen() {
  const { isAndroid, installed, canNativePrompt, promptInstall } = useInstallPrompt()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const installWebsite = async () => {
    if (!isAndroid) {
      setMessage('Open this guide on your Android phone or tablet to add Hyperion to its Home Screen.')
      return
    }
    if (installed) {
      setMessage('Hyperion is already installed on this device.')
      return
    }
    if (!canNativePrompt) {
      setMessage('Your browser does not offer a one-tap install here. Follow the steps below to add Hyperion to your Home Screen.')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      if (!await promptInstall()) setMessage('Use the browser menu steps below if the install prompt is unavailable or was dismissed.')
    } finally {
      setBusy(false)
    }
  }

  return <DetailLayout device="android" title="Install Hyperion on Android" intro="Choose the Google Play app or add the Hyperion website to your Home Screen. Both options are available on Android phones and tablets.">
    <div className="install-guide__options">
      <section className="install-guide__panel">
        <span className="install-guide__option-label">OPTION 1</span>
        <h2>Get the Android app</h2>
        <div className="install-guide__badge"><GooglePlayBadge /></div>
        <ol className="install-guide__steps">
          <li>Open the <strong>Google Play Store</strong> on your Android device, or tap the button above.</li>
          <li>Search for <strong>Hyperion Maritime Reviewer</strong>.</li>
          <li>Tap <strong>Install</strong>, then <strong>Open</strong> to start using the app.</li>
        </ol>
      </section>
      <section className="install-guide__panel">
        <span className="install-guide__option-label">OPTION 2</span>
        <h2>Add the website to your Home Screen</h2>
        <button type="button" className="btn btn-primary install-guide__action" disabled={busy} onClick={() => void installWebsite()}>{busy ? 'Opening install prompt…' : 'ADD TO HOME SCREEN'}</button>
        {message && <p role="status" className="install-guide__note">{message}</p>}
        <ol className="install-guide__steps">
          <li>Open <a href="https://hyperionmaritime.org">hyperionmaritime.org</a> in <strong>Chrome</strong> (or Samsung Internet) on your Android phone or tablet.</li>
          <li>Tap your browser's <strong>menu (⋮)</strong>.</li>
          <li>Select <strong>Install app</strong> or <strong>Add to Home screen</strong>. Samsung Internet may show <strong>Add page to</strong>.</li>
          <li>Confirm, then open the Hyperion icon from your Home Screen.</li>
        </ol>
        <p className="install-guide__note">If the install option is missing, try Chrome. Your browser controls whether an installation prompt is available.</p>
      </section>
    </div>
  </DetailLayout>
}

export function ComputerInstallGuideScreen() {
  const { isAndroid, isIos, installed, canNativePrompt, promptInstall } = useInstallPrompt()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const installWebsite = async () => {
    setBusy(true)
    setMessage('')
    try {
      if (!await promptInstall()) setMessage(canNativePrompt ? 'The browser prompt was dismissed. You can also use the manual steps below.' : getManualInstallInstructions())
    } finally {
      setBusy(false)
    }
  }

  return <DetailLayout device="computer" title="Install Hyperion on your computer" intro="Use Hyperion like a desktop app on Windows, Mac, or Linux. Installation is done through your browser.">
    <section className="install-guide__panel install-guide__panel--full">
      <h2>Install from your browser</h2>
      <p>Open <a href="https://hyperionmaritime.org">hyperionmaritime.org</a> on the computer you want to install it on.</p>
      <div className="install-guide__browser-grid">
        <div>
          <h3>Chrome or Edge</h3>
          {!isAndroid && !isIos && !installed && <div className="install-guide__badge"><DesktopInstallBadge busy={busy} disabled={busy} onClick={() => void installWebsite()} /></div>}
          {!isAndroid && !isIos && installed && <p role="status" className="install-guide__note">Hyperion is already installed on this device.</p>}
          {message && <p role="status" className="install-guide__note">{message}</p>}
          <ol className="install-guide__steps">
            <li>Open Hyperion in Chrome or Microsoft Edge.</li>
            <li>Click the <strong>Install</strong> icon near the address bar, if shown.</li>
            <li>Otherwise open the browser's <strong>⋮ / ⋯ menu</strong> and look for <strong>Install page as app</strong> or <strong>Apps → Install this site as an app</strong>.</li>
            <li>Confirm the installation, then launch Hyperion from your desktop or app menu.</li>
          </ol>
        </div>
        <div>
          <h3>Safari on Mac</h3>
          <ol className="install-guide__steps">
            <li>Open Hyperion in Safari on macOS Sonoma 14 or later.</li>
            <li>Choose <strong>Share → Add to Dock</strong>.</li>
            <li>Click <strong>Add</strong>, then launch Hyperion from the Dock.</li>
          </ol>
          <p className="install-guide__note">On older macOS versions, use Chrome or Edge instead.</p>
        </div>
      </div>
    </section>
  </DetailLayout>
}
