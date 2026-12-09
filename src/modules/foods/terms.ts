import { ZH_HANT } from './terms-zh'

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

// Chinese food words -> English, for the same reason. Chinese has no spaces between words, so a search is one
// long run of Han characters ("鸡胸肉") that no single dictionary entry covers: chineseFor walks the run and
// longest-matches the words below. Everything matched in that run is an alternative for the SAME search word,
// never a new one: searchFoods ANDs words, so cutting "鸡胸肉" into "鸡胸" and "肉" would demand both.
const ZH: Record<string, string[]> = {
  // grains, noodles, bread
  米: ['rice'], 大米: ['rice'], 米饭: ['rice cooked'], 糙米: ['rice brown'], 糯米: ['rice glutinous'], 粥: ['rice porridge'], 白粥: ['rice porridge'],
  面条: ['noodles'], 面: ['noodles', 'flour'], 挂面: ['noodles'], 拉面: ['noodles'], 米粉: ['rice noodles'], 米线: ['rice noodles'], 河粉: ['rice noodles'], 粉丝: ['vermicelli'],
  意面: ['pasta'], 意大利面: ['pasta'], 通心粉: ['pasta'], 面包: ['bread'], 吐司: ['bread white', 'toast'], 全麦面包: ['bread whole wheat'],
  馒头: ['steamed bun'], 包子: ['steamed bun'], 小笼包: ['steamed bun'], 饺子: ['dumplings'], 馄饨: ['wonton'], 烧麦: ['dumplings'], 春卷: ['spring roll'], 油条: ['fried dough'], 年糕: ['rice cake'], 汤圆: ['rice balls'],
  燕麦: ['oats'], 麦片: ['cereal flakes', 'oats'], 玉米: ['corn'], 小米: ['millet'], 大麦: ['barley'], 荞麦: ['buckwheat'], 面粉: ['flour'], 全麦面粉: ['flour whole wheat'],
  土豆: ['potato'], 马铃薯: ['potato'], 红薯: ['sweet potato'], 山药: ['yam'], 芋头: ['taro'],
  // meat, fish, eggs, tofu
  鸡: ['chicken'], 鸡肉: ['chicken'], 鸡胸: ['chicken breast'], 鸡胸肉: ['chicken breast'], 鸡腿: ['chicken leg', 'chicken thigh'], 鸡翅: ['chicken wing'],
  牛: ['beef'], 牛肉: ['beef'], 牛腩: ['beef brisket'], 牛排: ['steak'], 猪: ['pork'], 猪肉: ['pork'], 五花肉: ['pork belly'], 排骨: ['pork ribs', 'ribs'],
  培根: ['bacon'], 火腿: ['ham'], 香肠: ['sausage'], 羊肉: ['lamb'], 羊: ['lamb'], 鸭: ['duck'], 鸭肉: ['duck'], 鹅: ['goose'], 兔肉: ['rabbit'],
  肉馅: ['ground meat'], 肉末: ['ground meat'], 肉: ['meat'],
  鱼: ['fish'], 三文鱼: ['salmon'], 金枪鱼: ['tuna'], 鳕鱼: ['cod'], 虾: ['shrimp'], 明虾: ['shrimp'], 蟹: ['crab'], 螃蟹: ['crab'], 鱿鱼: ['squid'], 蛤蜊: ['clam'], 牡蛎: ['oyster'],
  鸡蛋: ['egg'], 蛋: ['egg'], 蛋白: ['egg white'], 蛋黄: ['egg yolk'],
  豆腐: ['tofu'], 豆干: ['tofu firm'], 豆皮: ['tofu skin'], 豆浆: ['soymilk'], 毛豆: ['soybeans'], 豆: ['beans'],
  // dairy
  牛奶: ['milk'], 全脂牛奶: ['milk whole'], 脱脂牛奶: ['milk skim'], 酸奶: ['yogurt'], 奶酪: ['cheese'], 芝士: ['cheese'], 黄油: ['butter'], 奶油: ['cream'], 炼乳: ['condensed milk'], 奶粉: ['milk dry'],
  // vegetables
  蔬菜: ['vegetables'], 生菜: ['lettuce'], 白菜: ['cabbage chinese'], 卷心菜: ['cabbage'], 西兰花: ['broccoli'], 菜花: ['cauliflower'],
  番茄: ['tomato'], 西红柿: ['tomato'], 黄瓜: ['cucumber'], 胡萝卜: ['carrot'], 洋葱: ['onion'], 大蒜: ['garlic'], 蒜: ['garlic'], 姜: ['ginger'], 生姜: ['ginger'],
  辣椒: ['chili pepper'], 青椒: ['pepper sweet'], 甜椒: ['pepper sweet'], 茄子: ['eggplant'], 菠菜: ['spinach'], 芹菜: ['celery'], 韭菜: ['chinese chives'],
  蘑菇: ['mushrooms'], 香菇: ['mushroom shiitake'], 木耳: ['mushroom wood ear'], 豌豆: ['peas'], 豆角: ['green beans'], 四季豆: ['green beans'],
  南瓜: ['pumpkin'], 冬瓜: ['winter melon'], 西葫芦: ['zucchini'], 萝卜: ['radish'], 白萝卜: ['radish white'], 莲藕: ['lotus root'], 竹笋: ['bamboo shoots'],
  海带: ['kelp'], 紫菜: ['seaweed'], 牛油果: ['avocado'], 鳄梨: ['avocado'], 芦笋: ['asparagus'], 甜菜: ['beets'],
  // fruit
  水果: ['fruit'], 苹果: ['apple'], 香蕉: ['banana'], 橙子: ['orange'], 橘子: ['tangerine', 'mandarin'], 柠檬: ['lemon'], 青柠: ['lime'], 葡萄: ['grapes'],
  草莓: ['strawberries'], 蓝莓: ['blueberries'], 树莓: ['raspberries'], 樱桃: ['cherries'], 桃子: ['peach'], 梨: ['pear'], 西瓜: ['watermelon'], 哈密瓜: ['melon'],
  菠萝: ['pineapple'], 芒果: ['mango'], 猕猴桃: ['kiwifruit'], 奇异果: ['kiwifruit'], 枣: ['dates'], 红枣: ['dates'], 无花果: ['figs'], 石榴: ['pomegranate'],
  荔枝: ['litchis'], 龙眼: ['longans'], 柚子: ['grapefruit'], 李子: ['plum'], 杏: ['apricot'],
  // nuts, seeds, oils
  坚果: ['nuts'], 花生: ['peanuts'], 花生酱: ['peanut butter'], 杏仁: ['almonds'], 核桃: ['walnuts'], 腰果: ['cashew'], 榛子: ['hazelnuts'], 开心果: ['pistachio'],
  瓜子: ['sunflower seeds'], 芝麻: ['sesame'], 奇亚籽: ['chia seeds'], 亚麻籽: ['flaxseed'],
  油: ['oil'], 橄榄油: ['oil olive'], 花生油: ['oil peanut'], 菜籽油: ['oil canola'], 椰子油: ['oil coconut'], 芝麻油: ['oil sesame'], 猪油: ['lard'],
  // sweets, drinks
  糖: ['sugar'], 白糖: ['sugar'], 红糖: ['sugar brown'], 蜂蜜: ['honey'], 果酱: ['jam'], 巧克力: ['chocolate'], 可可: ['cocoa'], 蛋糕: ['cake'], 饼干: ['cookies'],
  冰淇淋: ['ice cream'], 薯片: ['potato chips'], 爆米花: ['popcorn'], 糖果: ['candy'],
  水: ['water'], 咖啡: ['coffee'], 茶: ['tea'], 绿茶: ['tea green'], 红茶: ['tea black'], 果汁: ['juice'], 橙汁: ['orange juice'], 苹果汁: ['apple juice'],
  啤酒: ['beer'], 葡萄酒: ['wine'], 红酒: ['wine red'], 可乐: ['cola'], 汽水: ['soft drink'], 苏打水: ['water sparkling'], 运动饮料: ['sports drink'],
  // everyday dishes
  炒饭: ['rice fried'], 蛋炒饭: ['rice fried'], 炸鸡: ['chicken fried'], 汉堡: ['hamburger'], 披萨: ['pizza'], 薯条: ['french fries'], 沙拉: ['salad'],
  汤: ['soup'], 鸡汤: ['soup chicken'], 火锅: ['hotpot'], 麻辣烫: ['hotpot'], 煎饼: ['pancake'], 卤肉饭: ['rice pork'], 盖浇饭: ['rice'],
  寿司: ['sushi'], 三明治: ['sandwich'], 煎蛋: ['egg fried'], 荷包蛋: ['egg fried'], 水煮蛋: ['egg boiled'], 蒸蛋: ['egg steamed'],
  // preparation and diet words
  生: ['raw'], 熟: ['cooked'], 煮: ['boiled'], 炒: ['fried'], 烤: ['roasted', 'grilled'], 蒸: ['steamed'], 炸: ['fried'],
  新鲜: ['fresh'], 冷冻: ['frozen'], 干: ['dried'], 脱脂: ['skim', 'nonfat'], 全脂: ['whole'], 低脂: ['low fat'], 无糖: ['unsweetened'], 加糖: ['sweetened'], 盐: ['salt'],
}

// Traditional (Taiwan) words; a word written the same in both scripts keeps the entry above
for (const [k, v] of Object.entries(ZH_HANT)) if (!ZH[k]) ZH[k] = v

/** Longest Chinese word in ZH, in characters: the most a run is worth looking at in one step. */
const ZH_MAX = Object.keys(ZH).reduce((n, k) => Math.max(n, k.length), 2)
const HAN = /[々㐀-䶿一-鿿豈-﫿]/

/**
 * English alternatives for one run of Han characters, longest word first: "鸡胸肉丝" matches 鸡胸肉, then 丝
 * contributes nothing. No match at all returns nothing, and the search falls back to the run itself.
 */
export function chineseFor(run: string): string[] {
  const out = new Set<string>()
  for (let i = 0; i < run.length; ) {
    let word = ''
    for (let n = Math.min(ZH_MAX, run.length - i); n >= 2; n--) {
      const candidate = run.slice(i, i + n)
      if (ZH[candidate]) {
        word = candidate
        break
      }
    }
    if (!word) {
      // a single character is a word too ("鱼", "蛋", "米"), but only when nothing longer fits
      if (ZH[run[i]]) word = run[i] as string
      else {
        i += 1
        continue
      }
    }
    for (const en of ZH[word]) out.add(en)
    i += word.length
  }
  return [...out]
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

/** The English alternatives for one search word, or none. `locale` 'vi' adds the Vietnamese words, a Chinese locale the Chinese ones. */
export function englishFor(token: string, locale?: string): string[] {
  if (locale === 'vi' && VI[token]) return VI[token]
  // a Chinese run is looked up whole: "鸡胸肉" finds 鸡胸肉, then 鸡胸
  if (locale && /^zh(-|$)/i.test(locale) && HAN.test(token)) return chineseFor(token)
  return DE[token] ?? DE[plain(token)] ?? []
}
