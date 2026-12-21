import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { translator } from '@/i18n/all'
import { pickLocale } from '@/i18n/locales'

// Long-press shortcuts on the home-screen icon, in the device's language.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const t = translator(pickLocale((await headers()).get('accept-language')))
  const icon = [{ src: '/icons/icon-192.png', sizes: '192x192' }]
  return {
    name: 'openNutrition',
    short_name: 'openNutrition',
    description: t('manifest.description'),
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: t('manifest.addFood'), url: '/add', icons: icon },
      { name: t('manifest.scan'), url: '/scan', icons: icon },
      { name: t('manifest.photo'), url: '/photo', icons: icon },
      { name: t('manifest.water'), url: '/?water=250', icons: icon },
    ],
  }
}
