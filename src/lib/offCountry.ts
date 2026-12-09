// Open Food Facts files every product under the countries it is sold in (en:switzerland, ...).
// A preferred country lets a search ask for those products only (#59, idea by @Borgna02).
// The tag is the English country name as a slug; where Open Food Facts names a country
// differently from the Unicode name, the table says so.

const OFF_NAME: Record<string, string> = {
  US: 'united-states',
  GB: 'united-kingdom',
  CZ: 'czech-republic',
  TR: 'turkey',
  CI: 'cote-d-ivoire',
  HK: 'hong-kong',
  MO: 'macau',
  KR: 'south-korea',
  KP: 'north-korea',
  PS: 'state-of-palestine',
  CD: 'democratic-republic-of-the-congo',
  CG: 'republic-of-the-congo',
  VA: 'vatican-city',
  MM: 'myanmar',
  CV: 'cape-verde',
  SZ: 'eswatini',
  FM: 'micronesia',
  RE: 'reunion',
  BL: 'saint-barthelemy',
  MF: 'saint-martin',
  ST: 'sao-tome-and-principe',
  CW: 'curacao',
  AX: 'aland-islands',
}

/** EU, UN, EZ and the like are not countries; neither are the private-use and "unknown region" codes */
const NOT_COUNTRY = new Set(['EU', 'EZ', 'UN', 'QO', 'ZZ', 'XA', 'XB', 'XK', 'AQ', 'UM'])

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Every country with a name, as ISO 3166 alpha-2 codes. */
export function countryCodes(): string[] {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
  const out: string[] = []
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b)
      if (!NOT_COUNTRY.has(code) && names.of(code)) out.push(code)
    }
  return out
}

/** Open Food Facts' tag for a country code ("CH" → "en:switzerland"), or null for a code that is no country. */
export function offCountryTag(code: string): string | null {
  if (!/^[A-Z]{2}$/.test(code) || NOT_COUNTRY.has(code)) return null
  if (OFF_NAME[code]) return `en:${OFF_NAME[code]}`
  const name = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }).of(code)
  return name ? `en:${slug(name.replace(/ SAR China$/, '').replace(/ \(.*\)$/, '').replace(/^St\. /, 'Saint '))}` : null
}
