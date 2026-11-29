import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { InstallDeviceLinks } from './InstallGuideScreen'

const steps = [
  {
    title: 'Step 1 · Open the Safari menu',
    image: '/install/ios/step-1.jpeg',
    alt: 'Safari browser menu on iPhone',
    text: 'Open hyperionmaritime.org in Safari. Tap the page menu beside the address bar.'
  },
  {
    title: 'Step 2 · Tap Share',
    image: '/install/ios/step-2.jpeg',
    alt: 'Share option in the Safari menu',
    text: 'Choose Share from the browser menu.'
  },
  {
    title: 'Step 3 · Show more actions',
    image: '/install/ios/step-3.jpeg',
    alt: 'Safari share sheet with the View More control',
    text: 'In the share sheet, tap the down arrow or View More to show the full list of actions.'
  },
  {
    title: 'Step 4 · Add to Home Screen',
    image: '/install/ios/step-4.jpeg',
    alt: 'Add to Home Screen option in Safari',
    text: 'Scroll through the actions and choose Add to Home Screen.'
  },
  {
    title: 'Step 5 · Tap Add',
    image: '/install/ios/step-5.jpeg',
    alt: 'Add to Home Screen confirmation screen',
    text: 'Keep the name Hyperion. Leave Open as Web App enabled if it is offered, then tap Add.'
  },
  {
    title: 'Step 6 · Launch Hyperion',
    image: '/install/ios/step-6.jpeg',
    alt: 'Hyperion Maritime icon on the iPhone Home Screen',
    text: 'Find the Hyperion icon on your Home Screen and tap it to open the app.'
  }
]

export default function IOSInstallGuideScreen() {
  const screenshotsRef = useRef<HTMLDivElement>(null)
  const [canScrollPrevious, setCanScrollPrevious] = useState(false)
  const [canScrollNext, setCanScrollNext] = useState(true)
  const updateNavigation = useCallback(() => {
    const container = screenshotsRef.current
    if (!container) return
    const maxScroll = container.scrollWidth - container.clientWidth
    setCanScrollPrevious(container.scrollLeft > 2)
    setCanScrollNext(container.scrollLeft < maxScroll - 2)
  }, [])

  useEffect(() => {
    updateNavigation()
    window.addEventListener('resize', updateNavigation)
    return () => window.removeEventListener('resize', updateNavigation)
  }, [updateNavigation])

  const scrollScreenshots = (direction: -1 | 1) => {
    const container = screenshotsRef.current
    if (container) container.scrollBy({ left: direction * container.clientWidth * .65, behavior: 'smooth' })
  }

  return (
    <main className="install-guide">
      <Link to="/install" className="install-guide__back">← All devices</Link>
      <header style={{ marginBottom: '1.4rem' }}>
        <div style={{ color: 'var(--accent)', fontWeight: 900, letterSpacing: '.12em', fontSize: '.75rem' }}>HYPERION MARITIME · iOS / APPLE</div>
        <h1 style={{ margin: '.4rem 0', fontSize: 'clamp(1.6rem, 4vw, 2.2rem)' }}>Add Hyperion to your iPhone or iPad</h1>
        <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, maxWidth: '90%', marginBottom: 0 }}>On iPhone and iPad, Safari does not allow a website to trigger the Home Screen installation sheet automatically. Follow these six steps once to add Hyperion like an app.</p>
      </header>
      <InstallDeviceLinks active="ios" />
      <section aria-label="Installation steps with screenshots" style={{ marginBottom: '2rem' }}>
        <div className="install-guide__carousel">
          <div ref={screenshotsRef} tabIndex={0} aria-label="Scrollable installation screenshots" onScroll={updateNavigation} style={{ display: 'flex', gap: '1rem', overflowX: 'auto', padding: '0 0 .8rem', scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' }}>
            {steps.map((step, index) => (
              <article key={step.image} className="install-guide__ios-step" style={{ minWidth: 0, scrollSnapAlign: 'start', border: '1px solid var(--border)', borderRadius: 14, background: 'var(--bg-card)', overflow: 'hidden' }}>
                <div style={{ padding: '.85rem .9rem', minHeight: 58, display: 'flex', alignItems: 'center', fontWeight: 850, lineHeight: 1.35, borderBottom: '1px solid var(--border)' }}>
                  <span style={{ display: 'inline-grid', placeItems: 'center', width: 30, height: 30, flex: '0 0 30px', marginRight: '.55rem', borderRadius: 999, background: 'var(--accent)', color: 'white', fontSize: '.85rem' }}>{index + 1}</span>
                  {step.title.replace(/^Step \d+ · /, '')}
                </div>
                <div style={{ padding: '.65rem', background: 'var(--bg-elevated)' }}>
                  <img src={step.image} alt={step.alt} loading="lazy" style={{ display: 'block', width: '100%', height: 430, objectFit: 'contain', objectPosition: 'top center', borderRadius: 8, background: '#fff' }} />
                </div>
                <p style={{ margin: 0, padding: '.8rem .9rem 1rem', color: 'var(--text-muted)', fontSize: '.88rem', lineHeight: 1.5 }}>{step.text}</p>
              </article>
            ))}
          </div>
          <div className="install-guide__carousel-buttons">
            {canScrollPrevious && <button type="button" aria-label="Previous installation screenshot" onClick={() => scrollScreenshots(-1)}>←</button>}
            {canScrollNext && <button type="button" className="install-guide__carousel-next" aria-label="Next installation screenshot" onClick={() => scrollScreenshots(1)}>→</button>}
          </div>
        </div>
      </section>
      <section style={{ border: '1px solid var(--border)', borderRadius: 14, padding: 'clamp(1rem, 3vw, 1.5rem)', background: 'var(--bg-card)' }}>
        <h2 style={{ marginTop: 0, fontSize: '1.25rem' }}>Instructions</h2>
        <ol style={{ paddingLeft: '1.35rem', marginBottom: 0, lineHeight: 1.75 }}>
          <li><strong>Open Safari.</strong> Visit <a href="https://hyperionmaritime.org" style={{ color: 'var(--accent)' }}>hyperionmaritime.org</a> in Safari itself. If the link opened inside another app, use that app's Share menu to open it in Safari first.</li>
          <li><strong>Open the page menu.</strong> Tap the menu icon beside Safari's address bar.</li>
          <li><strong>Choose Share.</strong> In the browser menu, tap Share.</li>
          <li><strong>Find Add to Home Screen.</strong> If the action is hidden, tap View More or the down arrow, then scroll until Add to Home Screen appears.</li>
          <li><strong>Confirm the name.</strong> Keep the app name as Hyperion. If the Open as Web App switch appears, leave it on.</li>
          <li><strong>Tap Add and launch.</strong> Tap Add in the top corner, return to your Home Screen, and open the new Hyperion icon.</li>
        </ol>
      </section>
    </main>
  )
}
