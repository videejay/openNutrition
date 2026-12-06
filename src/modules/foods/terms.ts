// German food words -> the English words USDA and most Open Food Facts records use. The
// catalogue is largely English; with this a German search ("Haferflocken", "Hähnchenbrust",
// "Vollmilch") still finds "Oats", "Chicken breast", "Milk, whole". Keys are search keys
// (lowercase, accents removed: "käse" -> "kase"); "ae/oe/ue" spellings are looked up too.
const DE: Record<string, string[]> = {
  // grains, bread, pasta
  haferflocken: ['oats'], hafer: ['oats'], musli: ['muesli', 'granola'], granola: ['granola'], cornflakes: ['corn flakes'],
  brot: ['bread'], vollkornbrot: ['bread whole wheat'], toast: ['bread white', 'toast'], brotchen: ['roll'], semmel: ['roll'], weggli: ['roll'], gipfeli: ['croissant'], gipfel: ['croissant'],
  zopf: ['bread egg', 'challah'], knackebrot: ['crispbread'], reis: ['rice'], basmati: ['rice basmati'], vollkornreis: ['rice brown'], naturreis: ['rice brown'],
  nudeln: ['pasta', 'noodles'], teigwaren: ['pasta'], spaghetti: ['spaghetti'], mehl: ['flour'], vollkornmehl: ['flour whole wheat'], couscous: ['couscous'], quinoa: ['quinoa'],
  hirse: ['millet'], gerste: ['barley'], mais: ['corn'], polenta: ['cornmeal', 'polenta'], kartoffel: ['potato'], kartoffeln: ['potatoes'], susskartoffel: ['sweet potato'],
  pommes: ['french fries'], rosti: ['hash brown', 'potato'], gnocchi: ['gnocchi'], pizza: ['pizza'], lasagne: ['lasagna'], burger: ['hamburger', 'burger'],
  // meat, fish, eggs
  hahnchen: ['chicken'], hahnchenbrust: ['chicken breast'], huhn: ['chicken'], poulet: ['chicken'], pouletbrust: ['chicken breast'], truthahn: ['turkey'], pute: ['turkey'], putenbrust: ['turkey breast'],
  rind: ['beef'], rindfleisch: ['beef'], hackfleisch: ['beef ground', 'ground'], gehacktes: ['ground beef'], steak: ['steak'], schwein: ['pork'], schweinefleisch: ['pork'], speck: ['bacon'],
  schinken: ['ham'], salami: ['salami'], wurst: ['sausage'], bratwurst: ['bratwurst', 'sausage'], cervelat: ['sausage'], lamm: ['lamb'], kalb: ['veal'], kalbfleisch: ['veal'],
  fisch: ['fish'], lachs: ['salmon'], thunfisch: ['tuna'], forelle: ['trout'], kabeljau: ['cod'], dorsch: ['cod'], hering: ['herring'], sardinen: ['sardines'], garnelen: ['shrimp'], crevetten: ['shrimp'],
  ei: ['egg'], eier: ['egg'], eiweiss: ['egg white'], eigelb: ['egg yolk'], tofu: ['tofu'], tempeh: ['tempeh'],
  // dairy
  milch: ['milk'], vollmilch: ['milk whole'], magermilch: ['milk skim', 'milk nonfat'], joghurt: ['yogurt'], jogurt: ['yogurt'], griechischer: ['greek'], quark: ['quark', 'cottage cheese'],
  kase: ['cheese'], hartkase: ['cheese hard'], frischkase: ['cream cheese'], huttenkase: ['cottage cheese'], mozzarella: ['mozzarella'], parmesan: ['parmesan'], emmentaler: ['swiss cheese'], gruyere: ['gruyere'],
  butter: ['butter'], sahne: ['cream'], rahm: ['cream'], schlagrahm: ['cream whipping'], saurer: ['sour'], kefir: ['kefir'], molke: ['whey'], milchpulver: ['milk dry'],
  // vegetables
  gemuse: ['vegetables'], salat: ['lettuce', 'salad'], kopfsalat: ['lettuce'], tomate: ['tomato'], tomaten: ['tomatoes'], gurke: ['cucumber'], karotte: ['carrot'], karotten: ['carrots'], rubli: ['carrot'], mohre: ['carrot'],
  zwiebel: ['onion'], zwiebeln: ['onions'], knoblauch: ['garlic'], paprika: ['pepper sweet', 'peppers'], peperoni: ['pepper'], brokkoli: ['broccoli'], broccoli: ['broccoli'], blumenkohl: ['cauliflower'],
  spinat: ['spinach'], zucchini: ['zucchini'], aubergine: ['eggplant'], pilze: ['mushrooms'], champignons: ['mushrooms'], erbsen: ['peas'], bohnen: ['beans'], grune: ['green'], linsen: ['lentils'],
  kichererbsen: ['chickpeas'], kidneybohnen: ['kidney beans'], kohl: ['cabbage'], rotkohl: ['cabbage red'], rosenkohl: ['brussels sprouts'], lauch: ['leeks'], sellerie: ['celery'], kurbis: ['pumpkin', 'squash'],
  rande: ['beets'], randen: ['beets'], rote: ['red'], avocado: ['avocado'], oliven: ['olives'], spargel: ['asparagus'], fenchel: ['fennel'], radieschen: ['radishes'], ruebli: ['carrot'], mais_: ['corn'],
  // fruit
  obst: ['fruit'], frucht: ['fruit'], apfel: ['apple'], apfel_: ['apples'], banane: ['banana'], bananen: ['bananas'], birne: ['pear'], orange: ['orange'], mandarine: ['tangerine', 'mandarin'],
  zitrone: ['lemon'], limette: ['lime'], erdbeeren: ['strawberries'], erdbeere: ['strawberries'], himbeeren: ['raspberries'], heidelbeeren: ['blueberries'], blaubeeren: ['blueberries'], brombeeren: ['blackberries'],
  kirschen: ['cherries'], trauben: ['grapes'], weintrauben: ['grapes'], pfirsich: ['peach'], aprikose: ['apricot'], aprikosen: ['apricots'], pflaume: ['plum'], zwetschge: ['plum'], ananas: ['pineapple'],
  mango: ['mango'], kiwi: ['kiwifruit', 'kiwi'], melone: ['melon'], wassermelone: ['watermelon'], datteln: ['dates'], feigen: ['figs'], rosinen: ['raisins'], granatapfel: ['pomegranate'],
  // nuts, seeds, oils
  nusse: ['nuts'], mandeln: ['almonds'], baumnusse: ['walnuts'], walnusse: ['walnuts'], haselnusse: ['hazelnuts'], cashew: ['cashew'], erdnusse: ['peanuts'], erdnussbutter: ['peanut butter'],
  pistazien: ['pistachio'], sonnenblumenkerne: ['sunflower seeds'], kurbiskerne: ['pumpkin seeds'], leinsamen: ['flaxseed'], chiasamen: ['chia seeds'], sesam: ['sesame'],
  ol: ['oil'], olivenol: ['oil olive'], rapsol: ['oil canola', 'oil rapeseed'], kokosol: ['oil coconut'], margarine: ['margarine'], mayonnaise: ['mayonnaise'],
  // sweets, spreads, drinks
  zucker: ['sugar'], honig: ['honey'], konfiture: ['jam'], marmelade: ['jam', 'marmalade'], schokolade: ['chocolate'], kakao: ['cocoa'], nutella: ['hazelnut spread'], glace: ['ice cream'], eis: ['ice cream'],
  kuchen: ['cake'], keks: ['cookie'], kekse: ['cookies'], guetzli: ['cookies'], chips: ['potato chips'], popcorn: ['popcorn'], gummibarchen: ['gummy'],
  wasser: ['water'], kaffee: ['coffee'], tee: ['tea'], saft: ['juice'], orangensaft: ['orange juice'], apfelsaft: ['apple juice'], bier: ['beer'], wein: ['wine'], rotwein: ['wine red'], weisswein: ['wine white'],
  limonade: ['soft drink', 'lemonade'], cola: ['cola'], sojamilch: ['soymilk'], hafermilch: ['oat milk', 'oat beverage'], mandelmilch: ['almond milk', 'almond beverage'],
  // preparation words
  gekocht: ['cooked', 'boiled'], roh: ['raw'], gebraten: ['fried', 'roasted'], gegrillt: ['grilled'], gebacken: ['baked'], gedampft: ['steamed'], frisch: ['fresh', 'raw'], getrocknet: ['dried'],
  vollkorn: ['whole wheat', 'whole grain'], mager: ['lean', 'low fat'], fettarm: ['low fat', 'reduced fat'], light: ['light', 'reduced'], ungesusst: ['unsweetened'], gesalzen: ['salted'], gerostet: ['roasted'],
}

// French, Italian, Spanish and Portuguese food words -> English, for the same reason. Keys are
// search keys too (accents removed: "pâtes" -> "pates", "maçã" -> "maca").
const ROMANCE: Record<string, string[]> = {
  // French
  poulet_: ['chicken'], blanc: ['white', 'breast'], dinde: ['turkey'], boeuf: ['beef'], porc: ['pork'], jambon: ['ham'], lard: ['bacon'], saucisse: ['sausage'], agneau: ['lamb'], veau: ['veal'],
  poisson: ['fish'], saumon: ['salmon'], thon: ['tuna'], truite: ['trout'], cabillaud: ['cod'], crevettes: ['shrimp'], oeuf: ['egg'], oeufs: ['egg'],
  lait: ['milk'], yaourt: ['yogurt'], fromage: ['cheese'], beurre: ['butter'], creme: ['cream'], fromage_blanc: ['quark', 'cottage cheese'],
  pain: ['bread'], riz: ['rice'], pates: ['pasta'], flocons: ['flakes', 'oats'], avoine: ['oats'], pomme: ['apple'], pommes: ['apples'], pomme_de_terre: ['potato'], patate: ['potato'],
  legumes: ['vegetables'], salade: ['lettuce', 'salad'], tomate: ['tomato'], concombre: ['cucumber'], carotte: ['carrot'], oignon: ['onion'], ail: ['garlic'], poivron: ['pepper sweet'], brocoli: ['broccoli'],
  epinards: ['spinach'], champignons: ['mushrooms'], petits_pois: ['peas'], haricots: ['beans'], lentilles: ['lentils'], pois_chiches: ['chickpeas'], chou: ['cabbage'], courgette: ['zucchini'],
  fruits: ['fruit'], banane: ['banana'], poire: ['pear'], citron: ['lemon'], fraises: ['strawberries'], framboises: ['raspberries'], myrtilles: ['blueberries'], cerises: ['cherries'], raisin: ['grapes'],
  peche: ['peach'], abricot: ['apricot'], prune: ['plum'], noix: ['walnuts', 'nuts'], amandes: ['almonds'], noisettes: ['hazelnuts'], cacahuetes: ['peanuts'], beurre_de_cacahuete: ['peanut butter'],
  huile: ['oil'], olive: ['olive'], sucre: ['sugar'], miel: ['honey'], confiture: ['jam'], chocolat: ['chocolate'], gateau: ['cake'], biscuits: ['cookies'],
  eau: ['water'], cafe: ['coffee'], the: ['tea'], jus: ['juice'], biere: ['beer'], vin: ['wine'], cuit: ['cooked'], cru: ['raw'], grille: ['grilled'], complet: ['whole wheat', 'whole grain'],
  // Italian
  pollo: ['chicken'], petto: ['breast'], tacchino: ['turkey'], manzo: ['beef'], maiale: ['pork'], prosciutto: ['ham'], salsiccia: ['sausage'], agnello: ['lamb'], vitello: ['veal'],
  pesce: ['fish'], salmone: ['salmon'], tonno: ['tuna'], trota: ['trout'], merluzzo: ['cod'], gamberi: ['shrimp'], uovo: ['egg'], uova: ['egg'],
  latte: ['milk'], yogurt: ['yogurt'], formaggio: ['cheese'], burro: ['butter'], panna: ['cream'], ricotta: ['ricotta'],
  pane: ['bread'], riso: ['rice'], pasta: ['pasta'], fiocchi: ['flakes', 'oats'], avena: ['oats'], mela: ['apple'], mele: ['apples'], patata: ['potato'], patate_: ['potatoes'],
  verdure: ['vegetables'], insalata: ['lettuce', 'salad'], pomodoro: ['tomato'], pomodori: ['tomatoes'], cetriolo: ['cucumber'], carota: ['carrot'], carote: ['carrots'], cipolla: ['onion'], aglio: ['garlic'],
  peperone: ['pepper sweet'], spinaci: ['spinach'], funghi: ['mushrooms'], piselli: ['peas'], fagioli: ['beans'], lenticchie: ['lentils'], ceci: ['chickpeas'], cavolo: ['cabbage'], zucchine: ['zucchini'],
  frutta: ['fruit'], pera: ['pear'], arancia: ['orange'], limone: ['lemon'], fragole: ['strawberries'], lamponi: ['raspberries'], mirtilli: ['blueberries'], ciliegie: ['cherries'], uva: ['grapes'],
  pesca: ['peach'], albicocca: ['apricot'], noci: ['walnuts', 'nuts'], mandorle: ['almonds'], nocciole: ['hazelnuts'], arachidi: ['peanuts'], olio: ['oil'], zucchero: ['sugar'], miele: ['honey'],
  marmellata: ['jam'], cioccolato: ['chocolate'], torta: ['cake'], biscotti: ['cookies'], acqua: ['water'], caffe: ['coffee'], te: ['tea'], succo: ['juice'], birra: ['beer'], vino: ['wine'],
  cotto: ['cooked'], crudo: ['raw'], integrale: ['whole wheat', 'whole grain'],
  // Spanish
  pechuga: ['breast', 'chicken breast'], pavo: ['turkey'], ternera: ['beef', 'veal'], carne: ['meat', 'beef'], cerdo: ['pork'], jamon: ['ham'], salchicha: ['sausage'], cordero: ['lamb'],
  pescado: ['fish'], salmon: ['salmon'], atun: ['tuna'], bacalao: ['cod'], gambas: ['shrimp'], huevo: ['egg'], huevos: ['egg'],
  leche: ['milk'], queso: ['cheese'], mantequilla: ['butter'], nata: ['cream'], pan: ['bread'], arroz: ['rice'], copos: ['flakes', 'oats'], manzana: ['apple'], patatas: ['potatoes'],
  verduras: ['vegetables'], lechuga: ['lettuce'], pepino: ['cucumber'], zanahoria: ['carrot'], cebolla: ['onion'], ajo: ['garlic'], pimiento: ['pepper sweet'], espinacas: ['spinach'], setas: ['mushrooms'],
  guisantes: ['peas'], judias: ['beans'], alubias: ['beans'], garbanzos: ['chickpeas'], lentejas: ['lentils'], calabacin: ['zucchini'], platano: ['banana'], pera_: ['pear'], naranja: ['orange'], limon: ['lemon'],
  fresas: ['strawberries'], frambuesas: ['raspberries'], arandanos: ['blueberries'], cerezas: ['cherries'], melocoton: ['peach'], nueces: ['walnuts', 'nuts'], almendras: ['almonds'], cacahuetes_: ['peanuts'],
  aceite: ['oil'], azucar: ['sugar'], mermelada: ['jam'], chocolate: ['chocolate'], galletas: ['cookies'], agua: ['water'], zumo: ['juice'], jugo: ['juice'], cerveza: ['beer'],
  cocido: ['cooked', 'boiled'], crudo_: ['raw'], integral: ['whole wheat', 'whole grain'],
  // Portuguese
  frango: ['chicken'], peito: ['breast'], peru: ['turkey'], vaca: ['beef'], porco: ['pork'], fiambre: ['ham'], presunto: ['ham'], linguica: ['sausage'], borrego: ['lamb'],
  peixe: ['fish'], salmao: ['salmon'], atum: ['tuna'], bacalhau: ['cod'], camarao: ['shrimp'], ovo: ['egg'], ovos: ['egg'],
  leite: ['milk'], iogurte: ['yogurt'], queijo: ['cheese'], manteiga: ['butter'], natas: ['cream'], pao: ['bread'], massa: ['pasta'], flocos: ['flakes', 'oats'], aveia: ['oats'], maca: ['apple'],
  batata: ['potato'], batatas: ['potatoes'], legumes_: ['vegetables'], alface: ['lettuce'], tomate_: ['tomato'], cenoura: ['carrot'], cebola: ['onion'], alho: ['garlic'], espinafres: ['spinach'],
  cogumelos: ['mushrooms'], ervilhas: ['peas'], feijao: ['beans'], grao: ['chickpeas'], lentilhas: ['lentils'], couve: ['cabbage'], banana: ['banana'], laranja: ['orange'], morangos: ['strawberries'],
  framboesas: ['raspberries'], mirtilos: ['blueberries'], cerejas: ['cherries'], uvas: ['grapes'], pessego: ['peach'], amendoas: ['almonds'], amendoins: ['peanuts'], azeite: ['oil olive'], oleo: ['oil'],
  acucar: ['sugar'], mel: ['honey'], compota: ['jam'], bolo: ['cake'], bolachas: ['cookies'], agua_: ['water'], cha: ['tea'], sumo: ['juice'], cozido: ['cooked', 'boiled'], cru_: ['raw'], grelhado: ['grilled'],
}
// Vietnamese food words -> English. Search keys drop the tone marks and fold đ to d, so many syllables collide
// ("ca" is cá fish and cà eggplant, "bo" is bò beef and bơ butter/avocado, "dua" is dứa, dừa and dưa);
// only syllables that stay unambiguous without their marks are listed. Used for Vietnamese searches only,
// so an English "bun" or a German "mit" is never read as Vietnamese. One deliberate collision: tone-less "sua"
// means milk (sữa), not jellyfish (sứa); a food diary asks for milk far more often.
const VI: Record<string, string[]> = {
  ga: ['chicken'], uc: ['breast'], dui: ['thigh', 'leg'], vit: ['duck'], heo: ['pork'], thit: ['meat'], tom: ['shrimp'], cua: ['crab'], muc: ['squid'], oc: ['snail'], trung: ['egg'],
  sua: ['milk'], gao: ['rice'], com: ['rice cooked'], bun: ['rice noodles'], mien: ['noodles cellophane'], rau: ['vegetables'], hanh: ['onion'], toi: ['garlic'],
  gung: ['ginger'], nam: ['mushrooms'], mit: ['jackfruit'], chuoi: ['banana'], tao: ['apple'], cam: ['orange'], xoai: ['mango'], oi: ['guava'], nho: ['grapes'], chanh: ['lemon', 'lime'],
  nhan: ['longans'], vai: ['litchis'], muoi: ['salt'], duong: ['sugar'], bia: ['beer'], tra: ['tea'], phe: ['coffee'], kem: ['ice cream'],
}

// keys with a trailing _ repeat a word already listed for another language; the plain key is the one people type
for (const [k, v] of Object.entries(ROMANCE)) {
  const key = k.replace(/_$/, '').replace(/_/g, ' ')
  DE[key] = [...new Set([...(DE[key] ?? []), ...v])]
}

const ALIAS: Record<string, string> = { mais_: 'mais', apfel_: 'apfel' }
for (const [k, v] of Object.entries(ALIAS)) {
  DE[v] = [...new Set([...(DE[v] ?? []), ...DE[k]])]
  delete DE[k]
}

/** "kaese" -> "kase", "muesli" -> "musli": how people type umlauts without the keys. */
const plain = (w: string) => w.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')

// "thịt gà" is chicken, not "meat" and chicken: English records say "Chicken, breast", without the word meat
const VI_MEATS = new Set(['ga', 'heo', 'vit'])
/** Vietnamese search words, with "thịt" (meat) dropped before a meat it names. "thịt" alone stays a search. */
export function vietnameseTokens(tokens: string[]): string[] {
  return tokens.filter((t, i) => !(t === 'thit' && VI_MEATS.has(tokens[i + 1] ?? '')))
}

/** The English alternatives for one search word, or none. `locale` 'vi' adds the Vietnamese words. */
export function englishFor(token: string, locale?: string): string[] {
  if (locale === 'vi' && VI[token]) return VI[token]
  return DE[token] ?? DE[plain(token)] ?? []
}
