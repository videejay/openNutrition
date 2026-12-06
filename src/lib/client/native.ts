// The iPhone app (mobile/): openNutrition's own pages, loaded from this server inside the app's web
// view, reach the native side through the bridge Capacitor puts into every page (window.Capacitor).
// No Capacitor package is bundled here; the server's pages stay the same for every browser, and
// everything below does nothing outside the app.
//
// nativePromise answers plain data. Never resolve a promise with a plugin object itself: Capacitor's
// plugin proxies answer every property, `then` included, so such a promise would never settle (the
// trap openGym fell into, its issue #42).
import { useSyncExternalStore } from 'react'

type Bridge = {
  isNativePlatform?: () => boolean
  getPlatform?: () => string
  nativePromise?: (plugin: string, method: string, options?: object) => Promise<unknown>
  PluginHeaders?: { name: string; methods?: { name: string }[] }[]
}

const bridge = (): Bridge | undefined => (typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: Bridge }).Capacitor)

/** The user agent the app adds (capacitor.config.json appendUserAgent), readable before the bridge is. */
export const APP_USER_AGENT = 'openNutritionApp/'

/** Inside the openNutrition iPhone app (not Safari, not the home-screen web app). */
export function isNativeApp(): boolean {
  if (typeof navigator !== 'undefined' && navigator.userAgent.includes(APP_USER_AGENT)) return true
  return !!bridge()?.isNativePlatform?.()
}

/** Whether the app this page runs in has that plugin (an older build may not). */
export function hasPlugin(name: string): boolean {
  return !!bridge()?.PluginHeaders?.some((h) => h.name === name)
}

/** Whether the app's plugin has this method: a newer page in an older build asks before it calls. */
export function hasNativeMethod(plugin: string, method: string): boolean {
  return !!bridge()?.PluginHeaders?.some((h) => h.name === plugin && !!h.methods?.some((m) => m.name === method))
}

const noSubscribe = () => () => {}

/** hasPlugin for rendering: false on the server and in the first client render, so hydration matches. */
export function useHasPlugin(name: string): boolean {
  return useSyncExternalStore(noSubscribe, () => hasPlugin(name), () => false)
}

export async function callNative<T = unknown>(plugin: string, method: string, options: object = {}): Promise<T> {
  const b = bridge()
  if (!b?.nativePromise || !hasPlugin(plugin)) throw new Error(`${plugin} is not available here`)
  return (await b.nativePromise(plugin, method, options)) as T
}

/**
 * The app's own first screen (the server picker), to change servers: capacitor://localhost/index.html?change=1.
 * The file by name, because while the phone runs on its own `/` is the on-phone app's start page, and
 * the iPhone app's router never sees the query.
 */
export async function openServerPicker(): Promise<void> {
  const r = await callNative<{ shell?: string }>('OnServer', 'get')
  window.location.href = (r.shell ?? 'capacitor://localhost').replace(/\/$/, '') + '/index.html?change=1'
}

/** The server this app is connected to and the app's version, for Settings. */
export async function appInfo(): Promise<{ url: string | null; version: string; build: string } | null> {
  if (!hasPlugin('OnServer')) return null
  const r = await callNative<{ url?: string; version?: string; build?: string }>('OnServer', 'get')
  return { url: r.url ?? null, version: r.version ?? '', build: r.build ?? '' }
}
