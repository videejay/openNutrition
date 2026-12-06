'use client'
// Switching from another app: choose its CSV export, see what would come over, import, and undo the
// whole thing with one tap if it was not what you wanted.
import { useRef, useState } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Section, toast, errorText } from '@/components/ui'
import { api, invalidate, useApi } from '@/lib/client/api'

interface Preview {
  appName: string
  files: { name: string; kind: 'food' | 'weight' | 'foods'; rows: number; skipped: number }[]
  unreadable: string[]
  entries: number
  weights: number
  /** own foods and recipes */
  foods: number
  /** goal weight that comes along (only when none is set) */
  goalKg: number | null
  duplicates: number
  days: number
  from: string | null
  to: string | null
  sample: { date: string; meal: string; name: string; energy?: number }[]
}
interface Run {
  id: string
  app: string
  fileNames: string[]
  stats: { entries: number; weights: number; foods?: number; days: number; from: string | null; to: string | null }
  createdAt: string
  undoneAt: string | null
}

const APP_NAMES: Record<string, string> = { myfitnesspal: 'MyFitnessPal', cronometer: 'Cronometer', loseit: 'Lose It!', lifesum: 'Lifesum', generic: 'CSV' }

export function ImportPage() {
  const { t, fmt } = useApp()
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const runs = useApi<{ items: Run[] }>('/api/v1/imports')

  const form = (list: File[], previewOnly: boolean) => {
    const f = new FormData()
    for (const x of list) f.append('files', x)
    if (previewOnly) f.append('preview', '1')
    return f
  }
  async function choose(list: File[]) {
    setFiles(list)
    setPreview(null)
    if (!list.length) return
    setBusy(true)
    try {
      setPreview(await api<Preview>('/api/v1/imports', { form: form(list, true) }))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  async function run() {
    setBusy(true)
    try {
      const r = await api<{ import: Run }>('/api/v1/imports', { form: form(files, false) })
      invalidate('/api/v1/imports', '/api/v1/diary/', '/api/v1/analytics/', '/api/v1/body-weights', '/api/v1/checkin', '/api/v1/foods', '/api/v1/me')
      toast(t('import.done', { n: r.import.stats.entries, w: r.import.stats.weights }))
      setFiles([])
      setPreview(null)
      if (input.current) input.current.value = ''
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }
  async function undo(id: string) {
    try {
      const r = await api<{ entries: number; weights: number; foods?: number }>(`/api/v1/imports/${id}`, { method: 'DELETE' })
      invalidate('/api/v1/imports', '/api/v1/diary/', '/api/v1/analytics/', '/api/v1/body-weights', '/api/v1/checkin', '/api/v1/foods')
      toast(r.foods ? t('import.undoneFoods', { n: r.entries, w: r.weights, f: r.foods }) : t('import.undone', { n: r.entries, w: r.weights }))
    } catch (e) {
      toast(errorText(e, t), true)
    }
  }

  return (
    <>
      <Section footer={t('import.how')}>
        <label className="lrow tap">
          <span className="lrow-i" style={{ '--tint': 'var(--blue)' } as React.CSSProperties}><Icon name="download" /></span>
          <span className="lrow-m">
            <span className="lrow-t text-acc-ink">{files.length ? t('import.chosen', { n: files.length }) : t('import.choose')}</span>
            <span className="lrow-s">{t('import.apps')}</span>
          </span>
          <input ref={input} type="file" accept=".csv,text/csv,text/plain" multiple className="sr-only" aria-label={t('import.choose')} onChange={(e) => void choose([...(e.target.files ?? [])])} />
        </label>
      </Section>

      {busy && !preview && <p className="small muted px-1 mb-3">{t('common.loading')}</p>}

      {preview && (
        <section className="card" aria-labelledby="imp-h">
          <h2 id="imp-h" className="h-ic"><Icon name="checkCircle" />{t('import.found', { app: preview.appName })}</h2>
          {(preview.entries > 0 || preview.weights > 0 || !preview.foods) && (
            <p className="mt-1">
              {preview.entries || preview.weights
                ? t('import.summary', { n: preview.entries, days: preview.days, w: preview.weights, from: preview.from ? fmt.date(preview.from) : '–', to: preview.to ? fmt.date(preview.to) : '–' })
                : t('import.nothingNew')}
            </p>
          )}
          {preview.foods > 0 && <p className="small mt-1">{t('import.own', { n: preview.foods })}</p>}
          {preview.goalKg !== null && <p className="small mt-1">{t('import.goal', { kg: fmt.num(preview.goalKg, 1) })}</p>}
          {preview.duplicates > 0 && <p className="small muted mt-1">{t('import.duplicates', { n: preview.duplicates })}</p>}
          {preview.unreadable.length > 0 && <p className="small miss mt-1">{t('import.unreadable', { files: preview.unreadable.join(', ') })}</p>}
          {preview.sample.length > 0 && (
            <div className="sect-b !bg-surface-2 mt-3">
              {preview.sample.map((s, i) => (
                <div key={i} className="lrow">
                  <span className="lrow-m"><span className="lrow-t clamp2">{s.name}</span><span className="lrow-s">{fmt.date(s.date)} · {s.meal}</span></span>
                  <span className="lrow-v num">{s.energy !== undefined ? fmt.energyNum(s.energy) : '?'}</span>
                </div>
              ))}
            </div>
          )}
          <button className="btn primary mt-4" disabled={busy || (!preview.entries && !preview.weights && !preview.foods)} onClick={() => void run()}>
            {busy ? t('common.loading') : t('import.go', { n: preview.entries + preview.weights + preview.foods })}
          </button>
        </section>
      )}

      {!!runs.data?.items.length && (
        <Section title={t('import.past')} footer={t('import.undoHint')}>
          {runs.data.items.map((r) => (
            <div key={r.id} className="lrow">
              <span className="lrow-m">
                <span className="lrow-t">{APP_NAMES[r.app] ?? r.app} · {fmt.date(r.createdAt.slice(0, 10))}</span>
                <span className="lrow-s">{r.undoneAt ? t('import.wasUndone') : [t('import.runStats', { n: r.stats.entries, w: r.stats.weights }), r.stats.foods ? t('import.runFoods', { n: r.stats.foods }) : ''].filter(Boolean).join(', ')}</span>
              </span>
              {!r.undoneAt && (r.stats.entries > 0 || r.stats.weights > 0 || !!r.stats.foods) && <button className="btn danger xs" onClick={() => void undo(r.id)}>{t('common.undo')}</button>}
            </div>
          ))}
        </Section>
      )}
    </>
  )
}
