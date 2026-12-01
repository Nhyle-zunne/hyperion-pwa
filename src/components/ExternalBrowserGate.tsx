import { useRef, useState } from 'react'
import { chromeHandoff, type InAppBrowser } from '../lib/externalBrowser'
import './ExternalBrowserGate.css'

export default function ExternalBrowserGate({ browser, destination }: { browser: InAppBrowser; destination: URL }) {
  const [copyState, setCopyState] = useState<'ready' | 'copied' | 'manual'>('ready')
  const linkInput = useRef<HTMLInputElement>(null)
  const handoff = chromeHandoff(destination, browser.platform)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(destination.href)
      setCopyState('copied')
    } catch {
      setCopyState('manual')
      requestAnimationFrame(() => {
        linkInput.current?.focus()
        linkInput.current?.select()
      })
    }
  }

  return <main className="external-browser-gate">
    <section className="external-browser-gate__panel" aria-labelledby="external-browser-heading">
      <div className="external-browser-gate__brand">
        <img src="/logo.png?v=2" width="44" height="44" alt="" />
        <span>Hyperion Maritime</span>
      </div>
      <h1 id="external-browser-heading">Open Hyperion in your browser</h1>
      <p>{browser.app ? `You’re using ${browser.app}’s in-app browser.` : 'You’re viewing this page inside another app.'} Open this link in a separate browser to continue.</p>
      {handoff && <a className="btn btn-primary external-browser-gate__action" href={handoff}>Open in Chrome</a>}
      <p className="external-browser-gate__help">
        In the app menu, choose <strong>{browser.platform === 'ios' ? 'Open in Safari' : 'Open in browser'}</strong> or a similar option. You can also copy the link and paste it into your browser.
      </p>
      <button type="button" className="btn btn-outline external-browser-gate__action" onClick={() => void copyLink()}>Copy link</button>
      <p role="status" aria-live="polite" className="external-browser-gate__status">
        {copyState === 'copied' ? 'Link copied. Paste it into your browser.' : copyState === 'manual' ? 'Select and copy the link below.' : ''}
      </p>
      {copyState === 'manual' && <input ref={linkInput} className="external-browser-gate__link" aria-label="Link to copy"
        type="text" readOnly value={destination.href} />}
    </section>
  </main>
}
