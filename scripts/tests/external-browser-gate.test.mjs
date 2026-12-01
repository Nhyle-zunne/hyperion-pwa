import assert from 'node:assert/strict'
import test from 'node:test'
import { detectInAppBrowser, externalBrowserDestination, chromeHandoff } from '../../src/lib/externalBrowser.ts'

const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const iphoneSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1'
const iphoneWebView = iphoneSafari.replace('Version/18.3 ', '').replace(' Safari/604.1', '')
const ipadDesktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15'

test('detects mobile Facebook, Messenger, Instagram and Android WebViews', () => {
  assert.deepEqual(detectInAppBrowser(iphoneSafari + ' [FBAN/FBIOS;FBAV/491.0;]', 1, false), { platform: 'ios', app: 'Facebook' })
  assert.deepEqual(detectInAppBrowser(androidChrome + ' [FB_IAB/MESSENGER;FBAV/491.0;]', 1, false), { platform: 'android', app: 'Messenger' })
  assert.deepEqual(detectInAppBrowser(ipadDesktop + ' Instagram 401.0', 5, false), { platform: 'ios', app: 'Instagram' })
  assert.deepEqual(detectInAppBrowser(androidChrome.replace('Pixel 7)', 'Pixel 7; wv)'), 1, false), { platform: 'android' })
  assert.deepEqual(detectInAppBrowser(iphoneWebView, 1, false), { platform: 'ios' })
  assert.deepEqual(detectInAppBrowser(iphoneSafari + ' musical_ly_24.1 BytedanceWebview', 1, false), { platform: 'ios', app: 'TikTok' })
})

test('leaves ordinary browsers, desktop and installed PWAs accessible', () => {
  for (const ua of [androidChrome, iphoneSafari, iphoneSafari.replace('Version/18.3', 'CriOS/131.0'), iphoneWebView + ' FxiOS/130.0', ipadDesktop]) {
    assert.equal(detectInAppBrowser(ua, 5, false), null)
  }
  assert.equal(detectInAppBrowser(ipadDesktop + ' Instagram 1', 0, false), null)
  assert.equal(detectInAppBrowser(iphoneWebView, 1, true), null)
  assert.equal(detectInAppBrowser(iphoneSafari + ' [FBAN/FBIOS;FBAV/491.0;]', 1, true), null)
})

test('handoff retains account routes, tabs and fragments and restarts browser-bound OAuth', () => {
  const destination = externalBrowserDestination(new URL('https://hyperionmaritime.org/accounts?tab=payments#prices'))
  assert.equal(destination.href, 'https://hyperionmaritime.org/accounts?tab=payments#prices')
  assert.equal(chromeHandoff(destination, 'ios'), 'googlechromes://hyperionmaritime.org/accounts?tab=payments#prices')
  assert.equal(chromeHandoff(destination, 'android'),
    'intent://hyperionmaritime.org/accounts?tab=payments#prices#Intent;scheme=https;package=com.android.chrome;end')
  assert.equal(externalBrowserDestination(new URL('https://hyperionmaritime.org/auth/callback?code=fixture#access_token=fixture')).href,
    'https://hyperionmaritime.org/account')
  for (const suffix of ['/?code=fixture', '/#access_token=fixture&refresh_token=fixture', '/account?token_hash=fixture']) {
    assert.equal(externalBrowserDestination(new URL('https://hyperionmaritime.org' + suffix)).href, 'https://hyperionmaritime.org/account')
  }
})
