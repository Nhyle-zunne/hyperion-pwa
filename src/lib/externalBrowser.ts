export type InAppBrowser = { platform: 'android' | 'ios'; app?: string }

const inAppBrowsers: [name: string, marker: RegExp][] = [
  ['Messenger', /FB_IAB\/MESSENGER|FBAN\/Messenger|MessengerForiOS/i],
  ['Instagram', /\bInstagram\b/i],
  ['Facebook', /FBAN\/|FBAV\/|FB_IAB\//i],
  ['TikTok', /TikTok|musical_ly|BytedanceWebview|Aweme/i],
  ['Threads', /\bThreads\//i],
  ['LINE', /\bLine\//i],
  ['WeChat', /MicroMessenger/i],
  ['Snapchat', /\bSnapchat\b/i],
  ['LinkedIn', /\bLinkedInApp\b/i],
  ['X', /Twitter(?:Android|iOS|\/)/i],
]

export function detectInAppBrowser(userAgent: string, touchPoints: number, installed: boolean): InAppBrowser | null {
  if (installed) return null
  const platform = /Android/i.test(userAgent) ? 'android'
    : /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1) ? 'ios'
    : null
  if (!platform) return null
  const app = inAppBrowsers.find(([, marker]) => marker.test(userAgent))?.[0]
  if (app) return { platform, app }
  if (platform === 'android' && /;\s*wv[;)\s]/i.test(userAgent)) return { platform }
  if (platform === 'ios' && /AppleWebKit\//i.test(userAgent) && /Mobile\/|Macintosh/i.test(userAgent)
      && !/(?:Safari|CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|Brave|Vivaldi|YaBrowser|AlohaBrowser|Focus|Ecosia)\//i.test(userAgent)) {
    return { platform }
  }
  return null
}

export function externalBrowserDestination(current: URL): URL {
  // OAuth callbacks belong to the browser that started sign-in, including older root redirects.
  const fragment = new URLSearchParams(current.hash.slice(1))
  const callback = /^\/auth\/callback\/?$/i.test(current.pathname)
    || (current.pathname === '/' && current.searchParams.has('code'))
    || ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'token_hash']
      .some(key => current.searchParams.has(key) || fragment.has(key))
  return callback ? new URL('/account', current.origin) : current
}

export function chromeHandoff(destination: URL, platform: InAppBrowser['platform']): string | null {
  if (destination.protocol !== 'https:' && destination.protocol !== 'http:') return null
  const address = destination.href.slice(destination.protocol.length)
  if (platform === 'ios') return (destination.protocol === 'https:' ? 'googlechromes:' : 'googlechrome:') + address
  return `intent:${address}#Intent;scheme=${destination.protocol.slice(0, -1)};package=com.android.chrome;end`
}
