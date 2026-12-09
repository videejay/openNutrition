import type { LicenseInfo } from './types'

export const LICENSES = {
  off: {
    id: 'ODbL-1.0',
    name: 'Open Database License 1.0',
    url: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: 'Open Food Facts contributors, openfoodfacts.org',
    redistributable: true,
    imageLicense: 'CC-BY-SA-3.0',
  },
  usda: {
    id: 'CC0-1.0',
    name: 'Public domain (CC0 1.0)',
    url: 'https://fdc.nal.usda.gov/',
    attribution: 'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central.',
    redistributable: true,
  },
  swiss: {
    id: 'FSVO-attribution',
    name: 'Swiss Food Composition Database terms (free use with source acknowledgement)',
    url: 'https://naehrwertdaten.ch/en/',
    attribution: 'Swiss Food Composition Database, Federal Food Safety and Veterinary Office (FSVO), naehrwertdaten.ch',
    redistributable: true,
  },
  tfda: {
    id: 'OGDL-Taiwan-1.0',
    name: 'Open Government Data License, version 1.0 (Taiwan)',
    url: 'https://data.gov.tw/license',
    // the licence's fixed release statement; tfdaAttribution() puts agency, year and dataset version before it
    attribution:
      '此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。政府資料開放授權條款：https://data.gov.tw/license',
    redistributable: true,
  },
  dsld: {
    id: 'US-PD',
    name: 'U.S. Government work (public domain)',
    url: 'https://dsld.od.nih.gov/',
    attribution: 'NIH Office of Dietary Supplements, Dietary Supplement Label Database (DSLD)',
    redistributable: true,
  },
  user: {
    id: 'user-contributed',
    name: 'Contributed by a user of this server',
    url: '',
    attribution: 'Contributed on this openNutrition server',
    redistributable: true,
  },
} satisfies Record<string, LicenseInfo>
