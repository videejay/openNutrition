'use client'
// Insulin log (optional; Settings, Insulin, off by default): doses as the person gives them, a day's
// units added up, the history and its export. A record only: nothing here suggests or checks a dose.
import Link from 'next/link'
import { useRef, useState } from 'react'
import { useApp } from './AppProvider'
import Icon from './Icon'
import { SwipeRow } from './SwipeRow'
import { Empty, ErrorBox, NumberInput, Row, Section, Segmented, Sheet, Skeleton, Stepper, Switch, errorText, toast } from './ui'
import { usePatchMe } from '@/app/(app)/settings/usePatchMe'
import { api, invalidate, useApi } from '@/lib/client/api'
import { addDays, localISO } from '@/lib/client/format'
import { IS_LOCAL } from '@/lib/client/local'
import { saveFromApi } from '@/lib/client/saveFile'
import { INSULIN_KINDS, insulinDays, type InsulinDay, type InsulinDose, type InsulinKind } from '@/lib/insulin'
import type { MessageKey } from '@/i18n'
import { syncHealthExtras } from '@/lib/client/healthSync'

export const INSULIN_CSV = '/api/v1/me/export?format=csv&kind=insulin'
const KIND_TINT: Record<InsulinKind, string> = { bolus: 'var(--orange)', basal: 'var(--indigo)', mixed: 'var(--purple)', correction: 'var(--red)' }
const fmtUnits = (v: number) => String(Math.round(v * 100) / 100)
// a change goes on to Apple Health / Health Connect too, if that is switched on (healthSync.ts)
const refresh = () => {
  invalidate('/api/v1/insulin')
  void syncHealthExtras({ insulinLog: true, force: true })
}

/** On for this person (Settings, Insulin). */
export function useInsulinOn(): boolean {
  return !!useApp().user.settings.insulin?.enabled
}

function KindTotals({ day }: { day: InsulinDay }) {
  const { t } = useApp()
  return (
    <span className="small muted num">
      {INSULIN_KINDS.filter((k) => day.byKind[k]).map((k) => `${t(`insulin.kind.${k}` as MessageKey)} ${fmtUnits(day.byKind[k]!)}`).join(' · ')}
    </span>
  )
}

function DoseRow({ d, onOpen, onDelete }: { d: InsulinDose; onOpen: (d: InsulinDose) => void; onDelete: (d: InsulinDose) => void }) {
  const { t, fmt } = useApp()
  return (
    <SwipeRow onDelete={() => onDelete(d)} deleteLabel={t('common.delete')}>
      <button className="lrow tap" onClick={() => onOpen(d)}>
        <span className="lrow-i" style={{ '--tint': KIND_TINT[d.kind] } as React.CSSProperties}><Icon name="syringe" /></span>
        <span className="lrow-m">
          <span className="lrow-t">{t(`insulin.kind.${d.kind}` as MessageKey)}{d.insulin ? ` · ${d.insulin}` : ''}</span>
          <span className="lrow-s truncate">
            {fmt.time(d.takenAt)}
            {d.glucose !== null ? ` · ${fmtUnits(d.glucose)} mg/dL` : ''}
            {d.note ? ` · ${d.note}` : ''}
            {d.source === 'health' ? ` · ${t('insulin.fromHealth')}` : ''}
          </span>
        </span>
        <span className="lrow-v num">{t('insulin.units', { n: fmtUnits(d.units) })}</span>
      </button>
    </SwipeRow>
  )
}

function useDelete() {
  const { t } = useApp()
  return async (d: InsulinDose) => {
    try {
      await api(`/api/v1/insulin/${d.id}`, { method: 'DELETE' })
      refresh()
      toast(t('common.deleted'), false, {
        label: t('common.undo'),
        run: () =>
          void api('/api/v1/insulin', { body: { date: d.date, takenAt: d.takenAt, units: d.units, kind: d.kind, insulin: d.insulin, glucose: d.glucose, note: d.note } })
            .then(refresh)
            .catch((e) => toast(errorText(e, t), true)),
      })
    } catch (e) {
      // the dose may be gone even though the answer was lost: show what the server holds
      refresh()
      toast(errorText(e, t), true)
    }
  }
}

/**
 * One day of insulin: what was given, the units added up and a button to log a dose. On Today and
 * next to the supplements; renders nothing while the feature is off.
 */
export function InsulinDayCard({ date, heading = true }: { date: string; heading?: boolean }) {
  const { t } = useApp()
  const on = useInsulinOn()
  const r = useApi<{ items: InsulinDose[] }>(on ? `/api/v1/insulin?from=${date}&to=${date}` : null)
  const [sheet, setSheet] = useState<{ dose: InsulinDose | null } | null>(null)
  const remove = useDelete()
  if (!on) return null
  const day = r.data ? insulinDays(r.data.items)[0] : undefined
  return (
    <>
      <div className="sec-t">
        <span className="h-ic"><Icon name="syringe" />{heading ? t('insulin.today') : t('insulin.title')}</span>
        <Link href="/insulin" className="hit text-acc-ink">{t('insulin.history')}</Link>
      </div>
      {r.error && <ErrorBox error={r.error} onRetry={r.reload} t={t} />}
      <section className="sect-b mb-3">
        {!r.data && !r.error && <Skeleton h={56} />}
        {day && (
          <div className="lrow !min-h-0 !py-2">
            <span className="lrow-m"><KindTotals day={day} /></span>
            <span className="lrow-v num font-semibold">{t('insulin.total', { n: fmtUnits(day.total) })}</span>
          </div>
        )}
        {day?.doses.map((d) => <DoseRow key={d.id} d={d} onOpen={(x) => setSheet({ dose: x })} onDelete={remove} />)}
        <button className="lrow tap acc" onClick={() => setSheet({ dose: null })}>
          <span className="lrow-i"><Icon name="plus" /></span>
          <span className="lrow-t">{t('insulin.log')}</span>
        </button>
      </section>
      <DoseSheet open={!!sheet} dose={sheet?.dose ?? null} date={date} onClose={() => setSheet(null)} onDelete={remove} />
    </>
  )
}

/** "now" on today, noon on another day: a sensible time to start from */
function startTime(date: string) {
  if (date !== localISO()) return '12:00'
  const n = new Date()
  return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`
}
const clock = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * The moment of a dose, with this device's offset (so the server reads the wall clock). The diary
 * day can end after midnight (a day start of 04:00): then 01:30 is the next calendar date.
 */
export function takenAtOf(day: string, time: string, dayStartHour = 0) {
  const date = Number(time.slice(0, 2)) < dayStartHour ? addDays(day, 1) : day
  // wall clock and offset come from one normalized Date: a time that does not exist on that day
  // (the clock jumps forward) is moved to the time the phone really uses, with its own offset
  const at = new Date(`${date}T${time}:00`)
  const wall = `${localISO(at)}T${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}:00`
  const off = -at.getTimezoneOffset()
  const abs = Math.abs(off)
  return `${wall}${off < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
}
const GLUCOSE = { min: 10, max: 1000 }

export function DoseSheet({ open, dose, date, onClose, onDelete }: { open: boolean; dose: InsulinDose | null; date: string; onClose: () => void; onDelete?: (d: InsulinDose) => void }) {
  const { t } = useApp()
  return (
    <Sheet open={open} onClose={onClose} title={dose ? t('insulin.edit') : t('insulin.log')}>
      {open && <DoseForm key={dose?.id ?? 'new'} dose={dose} date={date} onClose={onClose} onDelete={onDelete} />}
    </Sheet>
  )
}

function DoseForm({ dose, date, onClose, onDelete }: { dose: InsulinDose | null; date: string; onClose: () => void; onDelete?: (d: InsulinDose) => void }) {
  const { t, user } = useApp()
  const conf = user.settings.insulin
  const [units, setUnits] = useState<number | null>(dose?.units ?? null)
  const [kind, setKind] = useState<InsulinKind>(dose?.kind ?? conf?.defaultKind ?? 'bolus')
  const [day, setDay] = useState(dose?.date ?? date)
  const [time, setTime] = useState(dose ? clock(dose.takenAt) : startTime(date))
  // the default product is for new doses: an existing one without a product stays without
  const [insulin, setInsulin] = useState(dose ? (dose.insulin ?? '') : (conf?.defaultInsulin ?? ''))
  const [glucose, setGlucose] = useState<number | null>(dose?.glucose ?? null)
  const [note, setNote] = useState(dose?.note ?? '')
  const [busy, setBusy] = useState(false)

  // what was typed is checked, never quietly raised to the minimum
  const glucoseBad = glucose !== null && (glucose < GLUCOSE.min || glucose > GLUCOSE.max)

  async function save() {
    if (!units || glucoseBad) return
    setBusy(true)
    // an edit that leaves day and time alone keeps the moment as it was (seconds, time zone)
    const moved = !dose || day !== dose.date || time !== clock(dose.takenAt)
    const when = moved ? { date: day, takenAt: takenAtOf(day, time, user.settings.dayStartHour) } : {}
    const body = { ...when, units, kind, insulin: insulin.trim() || null, glucose, note: note.trim() || null }
    try {
      if (dose) await api(`/api/v1/insulin/${dose.id}`, { method: 'PATCH', body })
      else await api('/api/v1/insulin', { body })
      refresh()
      toast(t('common.saved'))
      onClose()
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-3">
        <span className="text-[0.9375rem]">{t('insulin.unitsLabel')}</span>
        <div style={{ width: 170 }}><Stepper value={units} onChange={setUnits} step={0.5} min={0.5} max={300} unit={t('insulin.unitShort')} ariaLabel={t('insulin.unitsLabel')} /></div>
      </div>
      <div className="mb-3">
        <Segmented value={kind} onChange={setKind} label={t('insulin.kind')} options={INSULIN_KINDS.map((k) => ({ value: k, label: <span className="text-[0.75rem]">{t(`insulin.kind.${k}` as MessageKey)}</span> }))} />
      </div>
      <div className="grid grid-cols-2 gap-2 mb-3">
        <label className="block">
          <span className="lbl">{t('insulin.day')}</span>
          <input type="date" className="field on2" value={day} max={addDays(localISO(), 1)} onChange={(e) => e.target.value && setDay(e.target.value)} />
        </label>
        <label className="block">
          <span className="lbl">{t('insulin.time')}</span>
          <input type="time" className="field on2" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} />
        </label>
      </div>
      <label className="block mb-3">
        <span className="lbl">{t('insulin.product')}</span>
        <input className="field on2" value={insulin} maxLength={60} placeholder={t('insulin.productPlaceholder')} onChange={(e) => setInsulin(e.target.value)} />
      </label>
      <label className="block mb-3">
        <span className="lbl">{t('insulin.glucose')}</span>
        <NumberInput className="field on2" value={glucose} onChange={setGlucose} placeholder="mg/dL" ariaLabel={t('insulin.glucose')} />
        {glucoseBad && <span className="small text-danger block mt-1" role="alert">{t('insulin.glucoseRange', GLUCOSE)}</span>}
      </label>
      <label className="block mb-3">
        <span className="lbl">{t('insulin.note')}</span>
        <input className="field on2" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="btn primary" onClick={save} disabled={!units || glucoseBad || busy}><Icon name="check" /> {t('common.save')}</button>
      {dose && onDelete && (
        <button className="btn danger mt-2" onClick={() => { onClose(); void onDelete(dose) }} disabled={busy}><Icon name="trash" /> {t('common.delete')}</button>
      )}
      <p className="small muted mt-3">{t('insulin.care')}</p>
    </>
  )
}

/** The export as a file: a link on the web, handed over in the on-phone app. */
function ExportRow() {
  const { t } = useApp()
  return (
    <Row
      icon="download"
      tint="var(--green)"
      title={t('settings.exportCsvInsulin')}
      {...(IS_LOCAL ? { onClick: () => void saveFromApi(INSULIN_CSV, 'opennutrition-insulin').catch((e) => toast(errorText(e, t), true)) } : { href: INSULIN_CSV })}
    />
  )
}

const PAGE_DAYS = 90

/** One page of the history (at most PAGE_DAYS days, well inside the API's range limit), fetched on its own. */
function HistoryPage({ from, to, first, last, onOlder, onOpen, onDelete }: { from: string; to: string; first: boolean; last: boolean; onOlder: () => void; onOpen: (d: InsulinDose) => void; onDelete: (d: InsulinDose) => void }) {
  const { t, fmt } = useApp()
  const r = useApi<{ items: InsulinDose[] }>(`/api/v1/insulin?from=${from}&to=${to}`)
  const list = r.data ? insulinDays(r.data.items) : []
  return (
    <>
      {r.error && <ErrorBox error={r.error} onRetry={r.reload} t={t} stale={!!r.data} />}
      {!r.data && !r.error && <Skeleton h={120} />}
      {first && last && r.data && !list.length && <Empty icon="syringe" title={t('insulin.empty')}>{t('insulin.emptyHint')}</Empty>}
      {list.map((day) => (
        <section key={day.date} className="mb-3">
          <div className="sec-t">
            <span>{fmt.date(day.date)}</span>
            <span className="num">{t('insulin.total', { n: fmtUnits(day.total) })}</span>
          </div>
          <div className="sect-b">
            <div className="lrow !min-h-0 !py-2"><KindTotals day={day} /></div>
            {day.doses.map((d) => <DoseRow key={d.id} d={d} onOpen={onOpen} onDelete={onDelete} />)}
          </div>
        </section>
      ))}
      {/* a page that failed keeps its retry, and the way further back stays open */}
      {last && (r.data || r.error) && (
        <button className="btn plain sm mb-3" onClick={onOlder}>
          {t('insulin.older', { date: fmt.date(from, { day: 'numeric', month: 'short', year: 'numeric' }) })}
        </button>
      )}
    </>
  )
}

/** Every dose, a day at a time, newest first; older days load on request, a page at a time. */
export function InsulinHistory() {
  const { t } = useApp()
  const on = useInsulinOn()
  const today = localISO()
  const [pages, setPages] = useState(1)
  const [sheet, setSheet] = useState<{ dose: InsulinDose | null } | null>(null)
  const remove = useDelete()
  return (
    <>
      {!on && (
        <div className="banner info" role="note">
          <Icon name="info" />
          <span>{t('insulin.offHint')} <Link className="text-acc-ink" href="/settings/insulin">{t('insulin.title')}</Link></span>
        </div>
      )}
      {on && (
        <button className="btn tinted mb-3" onClick={() => setSheet({ dose: null })}><Icon name="plus" /> {t('insulin.log')}</button>
      )}
      {on && Array.from({ length: pages }, (_, i) => (
        <HistoryPage
          key={i}
          from={addDays(today, -((i + 1) * PAGE_DAYS - 1))}
          to={i === 0 ? addDays(today, 1) : addDays(today, -i * PAGE_DAYS)}
          first={i === 0}
          last={i === pages - 1}
          onOlder={() => setPages((n) => n + 1)}
          onOpen={(x) => setSheet({ dose: x })}
          onDelete={remove}
        />
      ))}
      <Section footer={t('insulin.exportHint')}>
        <ExportRow />
      </Section>
      <p className="small muted mb-6">{t('insulin.care')}</p>
      <DoseSheet open={!!sheet} dose={sheet?.dose ?? null} date={today} onClose={() => setSheet(null)} onDelete={remove} />
    </>
  )
}

/** Settings, Insulin: the switch (off by default), what a new dose starts with, history and export. */
export function InsulinSettingsPage() {
  const { t, user } = useApp()
  const patch = usePatchMe()
  const conf = user.settings.insulin
  const on = !!conf?.enabled
  const [name, setName] = useState(conf?.defaultInsulin ?? '')
  // the server replaces settings.insulin as a whole: saves go one after another, each carrying every
  // edit made here so far, so a product typed and a kind tapped right after cannot undo each other
  const edits = useRef<Partial<NonNullable<typeof conf>>>({})
  const queue = useRef<Promise<void>>(Promise.resolve())
  const save = (next: Partial<NonNullable<typeof conf>>) => {
    edits.current = { ...edits.current, ...next }
    queue.current = queue.current.then(() => patch({ settings: { insulin: { enabled: on, ...conf, ...edits.current } } }))
    return queue.current
  }
  return (
    <>
      <Section footer={t('insulin.settingHint')}>
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--red)' } as React.CSSProperties}><Icon name="syringe" /></span>
          <span className="lrow-m"><span className="lrow-t">{t('insulin.setting')}</span></span>
          <Switch checked={on} onChange={(v) => save({ enabled: v })} label={t('insulin.setting')} />
        </div>
      </Section>
      {on && (
        <Section title={t('insulin.defaults')}>
          <div className="lrow !block">
            <span className="lbl">{t('insulin.kind')}</span>
            <Segmented value={conf?.defaultKind ?? 'bolus'} onChange={(k) => save({ defaultKind: k })} options={INSULIN_KINDS.map((k) => ({ value: k, label: <span className="text-[0.75rem]">{t(`insulin.kind.${k}` as MessageKey)}</span> }))} />
          </div>
          <div className="lrow !block">
            <span className="lbl">{t('insulin.product')}</span>
            <input
              className="field on2"
              value={name}
              maxLength={60}
              placeholder={t('insulin.productPlaceholder')}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() !== (conf?.defaultInsulin ?? '') && void save({ defaultInsulin: name.trim() })}
            />
          </div>
        </Section>
      )}
      <Section footer={t('insulin.exportHint')}>
        <Row icon="history" tint="var(--blue)" title={t('insulin.history')} chevron href="/insulin" />
        <ExportRow />
      </Section>
      <p className="small muted px-1">{t('insulin.care')}</p>
    </>
  )
}
