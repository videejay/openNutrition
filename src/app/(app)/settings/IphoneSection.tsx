'use client'
// Settings → iPhone app: only inside the openNutrition iPhone app (mobile/). Which server this phone
// talks to and the way to another one, and Apple Health (write only, a switch on this phone).
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useApp } from '@/components/AppProvider'
import Icon from '@/components/Icon'
import { Row, Section, Switch, toast } from '@/components/ui'
import { appInfo, openServerPicker, useHasPlugin } from '@/lib/client/native'
import { checkUpdate, type UpdateState } from '@/lib/client/appUpdate'
import { SettingsLink } from './sections'
import { IS_LOCAL } from '@/lib/client/local'
import { appleHealthEnabled, disableAppleHealth, enableAppleHealth, isHealthConnect } from '@/lib/client/appleHealth'
import { disableHealthExtra, enableHealthExtra, healthCapabilities, healthExtraOn, healthExtrasAvailable, syncHealthExtras, type HealthCapabilities, type HealthExtra } from '@/lib/client/healthSync'

const noSubscribe = () => () => {}

export function IphoneSection() {
  const { t, user } = useApp()
  const inApp = useHasPlugin('OnServer')
  const health = useHasPlugin('OnHealth')
  const updates = useHasPlugin('OnUpdate')
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [info, setInfo] = useState<{ url: string | null; version: string; build: string } | null>(null)
  const savedOn = useSyncExternalStore(noSubscribe, appleHealthEnabled, () => false)
  const [healthOn, setHealthOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (inApp) appInfo().then(setInfo, () => {})
  }, [inApp])
  useEffect(() => {
    if (updates) checkUpdate().then(setUpdate, () => {})
  }, [updates])
  const [caps, setCaps] = useState<HealthCapabilities | null>(null)
  const [extras, setExtras] = useState<Record<HealthExtra, boolean> | null>(null)
  useEffect(() => {
    if (health && healthExtrasAvailable()) healthCapabilities().then(setCaps, () => {})
  }, [health])
  if (!inApp) return null
  const on = healthOn ?? savedOn
  // Android's Health Connect or Apple Health: the same switch, its own words
  const hc = isHealthConnect()
  const hk = (k: 'health' | 'healthHint' | 'healthOn' | 'healthDenied' | 'healthUnavailable') => (hc ? (`iphone.hc.${k}` as const) : (`iphone.${k}` as const))

  const insulinLog = !!user.settings.insulin?.enabled
  const extraOn = (k: HealthExtra) => extras?.[k] ?? healthExtraOn(k)

  async function toggleExtra(k: HealthExtra, v: boolean) {
    if (!v) {
      disableHealthExtra(k)
      setExtras({ weight: extraOn('weight'), insulin: extraOn('insulin'), [k]: false })
      return
    }
    setBusy(true)
    try {
      const ok = await enableHealthExtra(k)
      setExtras({ weight: extraOn('weight'), insulin: extraOn('insulin'), [k]: ok })
      if (ok) void syncHealthExtras({ insulinLog, force: true })
      else toast(t(hk('healthDenied')), true)
    } catch {
      toast(t(hk('healthUnavailable')), true)
    } finally {
      setBusy(false)
    }
  }

  async function toggleHealth(v: boolean) {
    if (!v) {
      disableAppleHealth()
      setHealthOn(false)
      return
    }
    setBusy(true)
    try {
      const r = await enableAppleHealth()
      if (r === 'on') {
        setHealthOn(true)
        toast(t(hk('healthOn')))
      } else if (r === 'install') toast(t('iphone.hc.install'))
      else toast(t(r === 'denied' ? hk('healthDenied') : hk('healthUnavailable')), true)
    } catch {
      toast(t(hk('healthUnavailable')), true)
    } finally {
      setBusy(false)
    }
  }

  const host = IS_LOCAL ? t('local.thisPhone') : info?.url ? info.url.replace(/^https?:\/\//, '') : '…'
  return (
    <Section title={t(updates ? 'update.appSection' : 'iphone.section')} footer={health ? t(hk('healthHint')) : undefined}>
      <Row icon="globe" tint="var(--blue)" title={t('iphone.server')} value={host} subtitle={info?.version ? t('iphone.version', { v: `${info.version} (${info.build})` }) : undefined} />
      <Row icon="phone" tint="var(--grey)" title={t(IS_LOCAL ? 'local.useServer' : 'iphone.changeServer')} chevron onClick={() => void openServerPicker()} />
      {updates && <SettingsLink id="updates" value={update?.available && update.latest ? <span className="text-acc-ink">{t('update.availableShort', { v: update.latest.version })}</span> : undefined} />}
      {health && (
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--pink, #ff375f)' } as React.CSSProperties}><Icon name="heart" /></span>
          <span className="lrow-m"><span className="lrow-t">{t(hk('health'))}</span></span>
          <Switch checked={on} onChange={(v) => void toggleHealth(v)} label={t(hk('health'))} disabled={busy} />
        </div>
      )}
      {/* weigh-ins in, and the insulin log both ways (healthSync.ts): only with an app that knows how */}
      {health && on && caps?.weight && (
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--teal, #30b0c7)' } as React.CSSProperties}><Icon name="scale" /></span>
          <span className="lrow-m">
            <span className="lrow-t">{t('health.weight')}</span>
            <span className="lrow-s">{t(hc ? 'health.hc.weightHint' : 'health.weightHint')}</span>
          </span>
          <Switch checked={extraOn('weight')} onChange={(v) => void toggleExtra('weight', v)} label={t('health.weight')} disabled={busy} />
        </div>
      )}
      {health && on && insulinLog && (caps?.insulinWrite || caps?.glucoseWrite) && (
        <div className="lrow">
          <span className="lrow-i" style={{ '--tint': 'var(--red)' } as React.CSSProperties}><Icon name="syringe" /></span>
          <span className="lrow-m">
            <span className="lrow-t">{t(caps.insulinWrite ? 'health.insulin' : 'health.hc.glucose')}</span>
            <span className="lrow-s">{t(caps.insulinWrite ? 'health.insulinHint' : 'health.hc.glucoseHint')}</span>
          </span>
          <Switch checked={extraOn('insulin')} onChange={(v) => void toggleExtra('insulin', v)} label={t(caps.insulinWrite ? 'health.insulin' : 'health.hc.glucose')} disabled={busy} />
        </div>
      )}
    </Section>
  )
}
