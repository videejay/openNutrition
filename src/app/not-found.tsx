import Link from 'next/link'
import { headers } from 'next/headers'
import { translator } from '@/i18n/all'
import { pickLocale } from '@/i18n/locales'

// The 404 page, in the device's language and the app's look.
export default async function NotFound() {
  const t = translator(pickLocale((await headers()).get('accept-language')))
  return (
    <main className="app">
      <div className="empty" style={{ marginTop: '28vh' }}>
        <h1 className="block text-label font-semibold mb-1" style={{ fontSize: '1.375rem' }}>{t('notFound.title')}</h1>
        <div className="small">{t('notFound.text')}</div>
        <div style={{ marginTop: 16 }}>
          <Link href="/" className="btn primary sm">{t('notFound.cta')}</Link>
        </div>
      </div>
    </main>
  )
}
