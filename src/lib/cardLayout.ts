// A screen whose cards can be ordered and switched off (Today, Stats): stored per account as
// { order, hidden }; nothing stored means the default order. Nothing here trusts the stored value:
// ids this version does not know are ignored, and a card added in a later version turns up at its
// default place for people who saved an order before it.

export interface LayoutConf {
  order: string[]
  hidden: string[]
}

export function makeLayout<C extends string, X extends string = never>(cards: readonly C[], always: readonly C[] = [], extras: readonly X[] = []) {
  const isCard = (id: unknown): id is C => typeof id === 'string' && (cards as readonly string[]).includes(id)
  const isHideable = (id: unknown): id is C | X => typeof id === 'string' && ((extras as readonly string[]).includes(id) || (isCard(id) && !always.includes(id)))

  /**
   * The cards in the person's order. Unknown ids and repeats are dropped; a card missing from the
   * saved order goes right after the card that precedes it by default (or first, if none of those is there).
   */
  function order(conf?: Partial<LayoutConf> | null): C[] {
    const out: C[] = []
    for (const id of Array.isArray(conf?.order) ? conf.order : []) if (isCard(id) && !out.includes(id)) out.push(id)
    cards.forEach((id, i) => {
      if (out.includes(id)) return
      let at = 0
      for (let j = i - 1; j >= 0; j--) {
        const k = out.indexOf(cards[j])
        if (k >= 0) {
          at = k + 1
          break
        }
      }
      out.splice(at, 0, id)
    })
    return out
  }

  /** What is switched off: known ids only, and never one of the always-on cards. */
  function hidden(conf?: Partial<LayoutConf> | null): Set<C | X> {
    const out = new Set<C | X>()
    for (const id of Array.isArray(conf?.hidden) ? conf.hidden : []) if (isHideable(id)) out.add(id)
    return out
  }

  /** The cards the screen draws, in order. */
  function visible(conf?: Partial<LayoutConf> | null): C[] {
    const h = hidden(conf)
    return order(conf).filter((id) => !h.has(id))
  }

  /**
   * `list` with `id` moved one place up (-1) or down (1) among the cards in `among` (the ones the list
   * shows: a card that is not on offer right now is stepped over). Unchanged at either end.
   */
  function move(list: C[], id: C, dir: -1 | 1, among: readonly C[] = list): C[] {
    const listed = list.filter((x) => among.includes(x))
    const other = listed[listed.indexOf(id) + dir]
    const i = list.indexOf(id)
    if (i < 0 || !listed.includes(id) || other === undefined) return list
    const j = list.indexOf(other)
    const out = [...list]
    ;[out[i], out[j]] = [out[j], out[i]]
    return out
  }

  /** A stored value made safe for saving: the resolved order and the known hidden ids. */
  const clean = (conf?: Partial<LayoutConf> | null): LayoutConf => ({ order: order(conf), hidden: [...hidden(conf)] })

  /** Whether a setting is the default (then Reset has nothing to do). */
  const isDefault = (conf?: Partial<LayoutConf> | null) => hidden(conf).size === 0 && order(conf).every((id, i) => id === cards[i])

  return { order, hidden, visible, move, clean, isDefault }
}
