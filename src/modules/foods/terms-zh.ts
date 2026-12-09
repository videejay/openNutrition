// Traditional Chinese food words, as people in Taiwan type them -> the English words USDA and most Open
// Food Facts records use, so "雞胸肉", "燕麥" or "希臘優格" finds "Chicken breast", "Oats" and "Yogurt,
// Greek". terms.ts merges these into its Chinese list, where a word both scripts write the same way keeps
// the Simplified entry; the lookup (chineseFor) is the same for both.
export const ZH_HANT: Record<string, string[]> = {
  // grains, bread, noodles
  燕麥: ['oats'], 燕麥片: ['oats'], 麥片: ['oats', 'cereal'], 穀片: ['cereal'], 玉米片: ['corn flakes'], 格蘭諾拉: ['granola'],
  米: ['rice'], 白米: ['rice white'], 白飯: ['rice white cooked'], 飯: ['rice cooked'], 糙米: ['rice brown'], 糙米飯: ['rice brown cooked'], 五穀米: ['rice', 'grain'],
  糯米: ['rice glutinous'], 稀飯: ['rice porridge', 'congee'], 粥: ['congee', 'porridge'], 麵包: ['bread'], 吐司: ['bread white', 'toast'], 全麥吐司: ['bread whole wheat'],
  全麥: ['whole wheat'], 貝果: ['bagel'], 可頌: ['croissant'], 饅頭: ['bun steamed'], 包子: ['bun steamed'], 麵: ['noodles'], 麵條: ['noodles'], 義大利麵: ['pasta', 'spaghetti'],
  烏龍麵: ['udon'], 冬粉: ['noodles cellophane'], 米粉: ['rice noodles'], 河粉: ['rice noodles'], 麵粉: ['flour'], 地瓜: ['sweet potato'], 番薯: ['sweet potato'],
  馬鈴薯: ['potato'], 洋芋: ['potato'], 薯條: ['french fries'], 玉米: ['corn'], 藜麥: ['quinoa'], 芋頭: ['taro'], 山藥: ['yam'], 南瓜: ['pumpkin', 'squash'],
  // meat, fish, eggs, soy
  雞: ['chicken'], 雞肉: ['chicken'], 雞胸: ['chicken breast'], 雞胸肉: ['chicken breast'], 雞腿: ['chicken thigh', 'chicken leg'], 雞腿肉: ['chicken thigh'], 雞翅: ['chicken wing'],
  牛: ['beef'], 牛肉: ['beef'], 牛排: ['beef steak', 'steak'], 牛絞肉: ['beef ground'], 豬: ['pork'], 豬肉: ['pork'], 豬里肌: ['pork loin'], 里肌: ['loin'], 培根: ['bacon'],
  火腿: ['ham'], 香腸: ['sausage'], 絞肉: ['ground'], 羊肉: ['lamb'], 鴨肉: ['duck'], 火雞: ['turkey'], 魚: ['fish'], 鮭魚: ['salmon'], 鮪魚: ['tuna'], 鯖魚: ['mackerel'],
  鱈魚: ['cod'], 吳郭魚: ['tilapia'], 虱目魚: ['milkfish'], 蝦: ['shrimp'], 蝦仁: ['shrimp'], 花枝: ['squid'], 魷魚: ['squid'], 蛤蜊: ['clams'], 牡蠣: ['oysters'], 蚵仔: ['oysters'],
  蛋: ['egg'], 雞蛋: ['egg'], 蛋白: ['egg white'], 蛋黃: ['egg yolk'], 水煮蛋: ['egg hard boiled'], 茶葉蛋: ['egg'], 豆腐: ['tofu'], 豆干: ['tofu'], 豆漿: ['soymilk'], 天貝: ['tempeh'], 毛豆: ['edamame'],
  // dairy
  牛奶: ['milk'], 鮮奶: ['milk'], 鮮乳: ['milk'], 全脂: ['whole'], 低脂: ['low fat'], 脫脂: ['nonfat', 'skim'], 優格: ['yogurt'], 優酪乳: ['yogurt drink', 'kefir'],
  希臘: ['greek'], 起司: ['cheese'], 乳酪: ['cheese'], 起士: ['cheese'], 奶油: ['butter'], 鮮奶油: ['cream'], 乳清: ['whey'], 奶粉: ['milk dry'], 茅屋起司: ['cottage cheese'],
  // vegetables
  蔬菜: ['vegetables'], 青菜: ['vegetables'], 生菜: ['lettuce'], 沙拉: ['salad'], 番茄: ['tomato'], 小番茄: ['tomatoes cherry'], 小黃瓜: ['cucumber'], 黃瓜: ['cucumber'],
  紅蘿蔔: ['carrot'], 胡蘿蔔: ['carrot'], 白蘿蔔: ['radish daikon'], 洋蔥: ['onion'], 蔥: ['onions spring'], 大蒜: ['garlic'], 蒜頭: ['garlic'], 薑: ['ginger'], 甜椒: ['pepper sweet'],
  青椒: ['pepper sweet green'], 辣椒: ['pepper hot chili'], 花椰菜: ['broccoli', 'cauliflower'], 青花菜: ['broccoli'], 綠花椰: ['broccoli'], 白花椰: ['cauliflower'], 菠菜: ['spinach'],
  高麗菜: ['cabbage'], 白菜: ['cabbage chinese'], 地瓜葉: ['sweet potato leaves'], 空心菜: ['water spinach'], 櫛瓜: ['zucchini'], 茄子: ['eggplant'], 菇: ['mushrooms'], 香菇: ['mushrooms shiitake'],
  金針菇: ['mushrooms enoki'], 杏鮑菇: ['mushrooms oyster'], 蘆筍: ['asparagus'], 秋葵: ['okra'], 豌豆: ['peas'], 四季豆: ['beans snap green'], 豆芽: ['bean sprouts'], 芹菜: ['celery'], 酪梨: ['avocado'],
  海帶: ['seaweed kelp'], 海苔: ['seaweed laver'], 紅豆: ['beans adzuki'], 綠豆: ['beans mung'], 黑豆: ['beans black'], 黃豆: ['soybeans'], 鷹嘴豆: ['chickpeas'], 扁豆: ['lentils'],
  // fruit
  水果: ['fruit'], 蘋果: ['apple'], 香蕉: ['banana'], 芭樂: ['guava'], 番石榴: ['guava'], 橘子: ['tangerine', 'mandarin'], 柳丁: ['orange'], 柳橙: ['orange'], 檸檬: ['lemon'],
  葡萄: ['grapes'], 草莓: ['strawberries'], 藍莓: ['blueberries'], 奇異果: ['kiwifruit'], 芒果: ['mango'], 鳳梨: ['pineapple'], 木瓜: ['papaya'], 西瓜: ['watermelon'], 哈密瓜: ['melon cantaloupe'],
  火龍果: ['dragon fruit', 'pitaya'], 荔枝: ['litchis'], 龍眼: ['longans'], 蓮霧: ['wax apple'], 釋迦: ['sugar apple'], 梨子: ['pear'], 水梨: ['pear asian'], 桃子: ['peach'], 櫻桃: ['cherries'],
  葡萄柚: ['grapefruit'], 椰子: ['coconut'], 葡萄乾: ['raisins'], 紅棗: ['jujube'], 棗子: ['jujube'],
  // nuts, seeds, oils
  堅果: ['nuts'], 杏仁: ['almonds'], 核桃: ['walnuts'], 腰果: ['cashew'], 花生: ['peanuts'], 花生醬: ['peanut butter'], 開心果: ['pistachio'], 夏威夷豆: ['macadamia'],
  芝麻: ['sesame'], 奇亞籽: ['chia seeds'], 亞麻籽: ['flaxseed'], 南瓜籽: ['pumpkin seeds'], 葵花籽: ['sunflower seeds'], 油: ['oil'], 橄欖油: ['oil olive'], 椰子油: ['oil coconut'], 美乃滋: ['mayonnaise'],
  // sweets, drinks, seasoning
  糖: ['sugar'], 蜂蜜: ['honey'], 果醬: ['jam'], 巧克力: ['chocolate'], 可可: ['cocoa'], 冰淇淋: ['ice cream'], 蛋糕: ['cake'], 餅乾: ['cookies'], 洋芋片: ['potato chips'], 爆米花: ['popcorn'],
  水: ['water'], 咖啡: ['coffee'], 茶: ['tea'], 綠茶: ['tea green'], 紅茶: ['tea black'], 果汁: ['juice'], 柳橙汁: ['orange juice'], 啤酒: ['beer'], 紅酒: ['wine red'], 白酒: ['wine white'],
  可樂: ['cola'], 汽水: ['soft drink'], 燕麥奶: ['oat milk', 'oat beverage'], 杏仁奶: ['almond milk', 'almond beverage'], 鹽: ['salt'], 醬油: ['soy sauce'], 番茄醬: ['catsup', 'ketchup'],
  // preparation words
  煮: ['cooked', 'boiled'], 水煮: ['boiled'], 生: ['raw'], 炒: ['stir fried', 'fried'], 炸: ['fried'], 烤: ['roasted', 'grilled'], 蒸: ['steamed'], 乾: ['dried'], 無糖: ['unsweetened'], 原味: ['plain'],
}
