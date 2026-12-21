// Every language at once, for server code that translates (push texts, the web manifest, AI
// prompts) and for tests. Client code must not import this: it would put all of them back into
// the app bundle (see index.ts).
import de from './de'
import fr from './fr'
import it from './it'
import es from './es'
import pt from './pt'
import vi from './vi'
import zh from './zh'
import zhHant from './zh-Hant'
import { registerLocale } from './index'

registerLocale('de', de)
registerLocale('fr', fr)
registerLocale('it', it)
registerLocale('es', es)
registerLocale('pt', pt)
registerLocale('vi', vi)
registerLocale('zh-Hans', zh)
registerLocale('zh-Hant', zhHant)

export { translator } from './index'
