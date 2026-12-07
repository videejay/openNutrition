// ISO 3166-1 country code -> the tag Open Food Facts files products under, taken from their country taxonomy
// (https://static.openfoodfacts.org/data/taxonomies/countries.json). A list rather than a slug of the English name:
// the two differ for about thirty countries. Names for the screen come from Intl, in the person's language.
export const OFF_COUNTRY_TAGS = {
  AD: 'andorra', AE: 'united-arab-emirates', AF: 'afghanistan', AG: 'antigua-and-barbuda', AI: 'anguilla',
  AL: 'albania', AM: 'armenia', AO: 'angola', AQ: 'antarctic', AR: 'argentina',
  AS: 'american-samoa', AT: 'austria', AU: 'australia', AW: 'aruba', AX: 'aland-islands',
  AZ: 'azerbaijan', BA: 'bosnia-and-herzegovina', BB: 'barbados', BD: 'bangladesh', BE: 'belgium',
  BF: 'burkina-faso', BG: 'bulgaria', BH: 'bahrain', BI: 'burundi', BJ: 'benin',
  BL: 'saint-barthelemy', BM: 'bermuda', BN: 'brunei', BO: 'bolivia', BQ: 'caribbean-netherlands',
  BR: 'brazil', BS: 'the-bahamas', BT: 'bhutan', BV: 'bouvet-island', BW: 'botswana',
  BY: 'belarus', BZ: 'belize', CA: 'canada', CC: 'cocos-keeling-islands', CD: 'democratic-republic-of-the-congo',
  CF: 'central-african-republic', CG: 'republic-of-the-congo', CH: 'switzerland', CI: 'cote-d-ivoire', CK: 'cook-islands',
  CL: 'chile', CM: 'cameroon', CN: 'china', CO: 'colombia', CR: 'costa-rica',
  CU: 'cuba', CV: 'cape-verde', CW: 'curacao', CX: 'christmas-island', CY: 'cyprus',
  CZ: 'czech-republic', DE: 'germany', DJ: 'djibouti', DK: 'denmark', DM: 'dominica',
  DO: 'dominican-republic', DZ: 'algeria', EC: 'ecuador', EE: 'estonia', EG: 'egypt',
  EH: 'western-sahara', ER: 'eritrea', ES: 'spain', ET: 'ethiopia', FI: 'finland',
  FJ: 'fiji', FK: 'falkland-islands', FM: 'federated-states-of-micronesia', FO: 'faroe-islands', FR: 'france',
  GA: 'gabon', GB: 'united-kingdom', GD: 'grenada', GE: 'georgia', GF: 'french-guiana',
  GG: 'guernsey', GH: 'ghana', GI: 'gibraltar', GL: 'greenland', GM: 'gambia',
  GN: 'guinea', GP: 'guadeloupe', GQ: 'equatorial-guinea', GR: 'greece', GS: 'south-georgia-and-the-south-sandwich-islands',
  GT: 'guatemala', GU: 'guam', GW: 'guinea-bissau', GY: 'guyana', HK: 'hong-kong',
  HM: 'heard-island-and-mcdonald-islands', HN: 'honduras', HR: 'croatia', HT: 'haiti', HU: 'hungary',
  ID: 'indonesia', IE: 'ireland', IL: 'israel', IM: 'isle-of-man', IN: 'india',
  IO: 'british-indian-ocean-territory', IQ: 'iraq', IR: 'iran', IS: 'iceland', IT: 'italy',
  JE: 'jersey', JM: 'jamaica', JO: 'jordan', JP: 'japan', KE: 'kenya',
  KG: 'kyrgyzstan', KH: 'cambodia', KI: 'kiribati', KM: 'comoros', KN: 'saint-kitts-and-nevis',
  KP: 'north-korea', KR: 'south-korea', KW: 'kuwait', KY: 'cayman-islands', KZ: 'kazakhstan',
  LA: 'laos', LB: 'lebanon', LC: 'saint-lucia', LI: 'liechtenstein', LK: 'sri-lanka',
  LR: 'liberia', LS: 'lesotho', LT: 'lithuania', LU: 'luxembourg', LV: 'latvia',
  LY: 'libya', MA: 'morocco', MC: 'monaco', MD: 'moldova', ME: 'montenegro',
  MF: 'saint-martin', MG: 'madagascar', MH: 'marshall-islands', MK: 'north-macedonia', ML: 'mali',
  MM: 'myanmar', MN: 'mongolia', MO: 'macau', MP: 'northern-mariana-islands', MQ: 'martinique',
  MR: 'mauritania', MS: 'montserrat', MT: 'malta', MU: 'mauritius', MV: 'maldives',
  MW: 'malawi', MX: 'mexico', MY: 'malaysia', MZ: 'mozambique', NA: 'namibia',
  NC: 'new-caledonia', NE: 'niger', NF: 'norfolk-island', NG: 'nigeria', NI: 'nicaragua',
  NL: 'netherlands', NO: 'norway', NP: 'nepal', NR: 'nauru', NU: 'niue',
  NZ: 'new-zealand', OM: 'oman', PA: 'panama', PE: 'peru', PF: 'french-polynesia',
  PG: 'papua-new-guinea', PH: 'philippines', PK: 'pakistan', PL: 'poland', PM: 'saint-pierre-and-miquelon',
  PN: 'pitcairn', PR: 'puerto-rico', PS: 'state-of-palestine', PT: 'portugal', PW: 'palau',
  PY: 'paraguay', QA: 'qatar', RE: 'reunion', RO: 'romania', RS: 'serbia',
  RU: 'russia', RW: 'rwanda', SA: 'saudi-arabia', SB: 'solomon-islands', SC: 'seychelles',
  SD: 'sudan', SE: 'sweden', SG: 'singapore', SH: 'saint-helena', SI: 'slovenia',
  SJ: 'svalbard-and-jan-mayen', SK: 'slovakia', SL: 'sierra-leone', SM: 'san-marino', SN: 'senegal',
  SO: 'somalia', SR: 'suriname', SS: 'south-sudan', ST: 'sao-tome-and-principe', SV: 'el-salvador',
  SX: 'sint-maarten', SY: 'syria', SZ: 'swaziland', TC: 'turks-and-caicos-islands', TD: 'chad',
  TF: 'french-southern-and-antarctic-lands', TG: 'togo', TH: 'thailand', TJ: 'tajikistan', TK: 'tokelau',
  TL: 'timor-leste', TM: 'turkmenistan', TN: 'tunisia', TO: 'tonga', TR: 'turkey',
  TT: 'trinidad-and-tobago', TV: 'tuvalu', TW: 'taiwan', TZ: 'tanzania', UA: 'ukraine',
  UG: 'uganda', UM: 'united-states-minor-outlying-islands', US: 'united-states', UY: 'uruguay', UZ: 'uzbekistan',
  VA: 'vatican-city', VC: 'saint-vincent-and-the-grenadines', VE: 'venezuela', VG: 'british-virgin-islands', VI: 'virgin-islands-of-the-united-states',
  VN: 'vietnam', VU: 'vanuatu', WF: 'wallis-and-futuna', WS: 'samoa', XK: 'kosovo',
  YE: 'yemen', YT: 'mayotte', ZA: 'south-africa', ZM: 'zambia', ZW: 'zimbabwe',
} as const

export type OffCountry = keyof typeof OFF_COUNTRY_TAGS
export const OFF_COUNTRIES = Object.keys(OFF_COUNTRY_TAGS) as [OffCountry, ...OffCountry[]]

export const offCountryTag = (code: string | null | undefined): string | null => (code && code in OFF_COUNTRY_TAGS ? OFF_COUNTRY_TAGS[code as OffCountry] : null)

/** The country's name in a language ("Italia"); the code when the runtime does not know it. */
export const countryName = (code: string, locale: string): string => new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code
