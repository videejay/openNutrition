'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import Icon from './Icon'
import { useApp } from './AppProvider'
import { AddSheet } from './AddSheet'
import { tabOf } from '@/lib/client/pageStack'

export function TabBar() {
  const { t } = useApp()
  const path = usePathname()
  const [adding, setAdding] = useState(false)
  // a screen without a tab of its own lights the one it is opened from (Settings under Today)
  const cur = tabOf(path)
  const tab = (href: string, icon: string, label: string, tour: string) => (
    // Tabs are peers, not levels: switching replaces the entry (as in openGym), so Back never walks
    // through every tab visited. The tab you are on takes you to the top of its page instead.
    <Link
      href={href}
      replace
      data-tour={tour}
      className={cur === href ? 'on' : ''}
      aria-current={path === href ? 'page' : undefined}
      onClick={(e) => {
        if (path !== href || window.location.search) return
        e.preventDefault()
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      }}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </Link>
  )
  return (
    <>
      <nav id="tabbar" aria-label="Main">
        {tab('/', 'house', t('tab.today'), 'tab-today')}
        {tab('/supplements', 'pill', t('tab.supplements'), 'tab-supps')}
        <button type="button" className="tab-add" data-tour="tab-add" onClick={() => setAdding(true)} aria-haspopup="dialog">
          <span className="add-dot">
            <Icon name="plus" />
          </span>
          <span>{t('tab.add')}</span>
        </button>
        {/* Stats sits where openGym has it, right of the centre button */}
        {tab('/stats', 'chart', t('tab.insights'), 'tab-stats')}
        {tab('/foods', 'utensils', t('tab.foods'), 'tab-foods')}
      </nav>
      <AddSheet open={adding} onClose={() => setAdding(false)} />
    </>
  )
}
