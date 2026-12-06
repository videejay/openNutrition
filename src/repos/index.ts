// Repositories: every query of the app, by area. Services call these and never Drizzle directly.
// A repository gets the handle, the dialect and the tables from the Store; it writes each query
// once, and asks the dialect for whatever PostgreSQL and MariaDB spell differently.
import type { Db } from '@/db'
import type { Dialect } from '@/db/dialect/types'
import type { Tables, Store } from '@/db/store'
import { accountRepo } from './account'
import { aiRepo } from './ai'
import { analyticsRepo } from './analytics'
import { appConfigRepo } from './app-config'
import { checkinRepo } from './checkin'
import { diaryRepo } from './diary'
import { foodsRepo } from './foods'
import { idempotencyRepo } from './idempotency'
import { importsRepo } from './imports'
import { insulinRepo } from './insulin'
import { integrationRepo } from './integration'
import { passkeysRepo } from './passkeys'
import { pushRepo } from './push'
import { recipesRepo } from './recipes'
import { servingsRepo } from './servings'
import { sessionsRepo } from './sessions'
import { supplementsRepo } from './supplements'

export interface RepoCtx {
  db: Db
  dialect: Dialect
  t: Tables
  tx: Store['tx']
}

const factories = {
  account: accountRepo,
  ai: aiRepo,
  analytics: analyticsRepo,
  appConfig: appConfigRepo,
  checkin: checkinRepo,
  diary: diaryRepo,
  foods: foodsRepo,
  idempotency: idempotencyRepo,
  imports: importsRepo,
  insulin: insulinRepo,
  integration: integrationRepo,
  passkeys: passkeysRepo,
  push: pushRepo,
  recipes: recipesRepo,
  servings: servingsRepo,
  sessions: sessionsRepo,
  supplements: supplementsRepo,
}

export type Repos = { [K in keyof typeof factories]: ReturnType<(typeof factories)[K]> }

/** Each repository is made the first time it is used. */
export function makeRepos(ctx: RepoCtx): Repos {
  const out = {} as Repos
  for (const [name, make] of Object.entries(factories) as [keyof Repos, (c: RepoCtx) => unknown][]) {
    Object.defineProperty(out, name, {
      enumerable: true,
      configurable: true,
      get: () => {
        const r = make(ctx)
        Object.defineProperty(out, name, { value: r, enumerable: true })
        return r
      },
    })
  }
  return out
}
