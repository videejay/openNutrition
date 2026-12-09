// README hero (assets/readme/hero-{dark,light}.png, 2024 x 880): the app on three phones next to the
// name, like openGym's. Uses the website screenshots (website/img/*-{dark,light}.webp) and Inter.
// Also the GitHub social preview (assets/readme/social-preview.png, 1280 x 640, dark, square
// corners): upload it by hand in the repository's Settings → General → Social preview.
//   PW_CHROMIUM_PATH=… node scripts/readme/hero.mjs
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const root = new URL('../../', import.meta.url)
const b64 = (p) => readFileSync(new URL(p, root)).toString('base64')
const fontDir = process.env.INTER_DIR || '/root/homelab/hq/assets/fonts'
const inter = (w) => readFileSync(`${fontDir}/inter-latin-${w}.woff2`).toString('base64')
const page = (t, social = false) => {
  const dark = t === 'dark'
  const c = dark
    ? { bg: '#0c0e12', ink: '#f5f5f7', ink2: '#a1a1a6', lime: '#a3e635', limeInk: '#a3e635', tile: '#000', frame: '#1c1e22', edge: 'rgba(255,255,255,.14)', pill: 'rgba(255,255,255,.22)', screen: '#000' }
    : { bg: '#f5f5f7', ink: '#12151b', ink2: '#55585f', lime: '#a3e635', limeInk: '#4d7c0f', tile: '#000', frame: '#1c1e22', edge: 'rgba(0,0,0,.12)', pill: 'rgba(0,0,0,.2)', screen: '#f2f1f6' }
  const shot = (n) => `data:image/webp;base64,${b64(`website/img/${n}-${t}.webp`)}`
  const phone = (n, cls) => `<div class="phone ${cls}"><div class="scr"><div class="sb"><span>9:41</span><i class="island"></i><span class="st"><span class="ic"><b></b><b></b><b></b><b></b></span><svg class="wifi" viewBox="0 0 24 18"><path d="M12 17.5l3.2-3.6a4.6 4.6 0 0 0-6.4 0z M5.6 10.6l2 2.1a6.4 6.4 0 0 1 8.8 0l2-2.1a9.4 9.4 0 0 0-12.8 0z M1.4 6.2l2 2.1a12.3 12.3 0 0 1 17.2 0l2-2.1a15.3 15.3 0 0 0-21.2 0z" fill="currentColor"/></svg><span class="bat"><i></i></span></span></div><img src="${shot(n)}"></div></div>`
  return `<!doctype html><html><head><style>
  @font-face{font-family:I;font-weight:400;src:url(data:font/woff2;base64,${inter(400)})}
  @font-face{font-family:I;font-weight:600;src:url(data:font/woff2;base64,${inter(600)})}
  @font-face{font-family:I;font-weight:700;src:url(data:font/woff2;base64,${inter(700)})}
  *{margin:0;box-sizing:border-box}
  body{width:2024px;height:880px;background:transparent;font-family:I,sans-serif;overflow:hidden}
  .card{position:absolute;inset:0;border-radius:44px;background:${c.bg};overflow:hidden;box-shadow:inset 0 0 0 2px ${c.edge}}
  .left{position:absolute;left:112px;top:108px;width:900px}
  .icon{width:130px;height:130px;border-radius:32px;background:${c.tile};display:grid;place-items:center;box-shadow:inset 0 0 0 2px ${dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,0)'}}
  .icon img{width:96px;height:96px}
  h1{margin-top:44px;font-size:132px;line-height:1;font-weight:700;letter-spacing:-5px;color:${c.ink}}
  h1 span{color:${c.limeInk}}
  h2{margin-top:30px;font-size:54px;font-weight:700;letter-spacing:-1.6px;color:${c.ink}}
  p{margin-top:22px;font-size:31px;line-height:1.45;color:${c.ink2}}
  .pills{display:flex;gap:16px;margin-top:44px}
  .pills span{font-size:28px;font-weight:600;padding:14px 26px;border-radius:999px;color:${c.ink};box-shadow:inset 0 0 0 2px ${c.pill}}
  .pills span.on{background:${c.lime};color:#0c0e12;box-shadow:none}
  .phone{position:absolute;width:420px;height:880px;border-radius:66px;background:${c.frame};padding:14px;box-shadow:inset 0 0 0 2px rgba(255,255,255,.14)}
  .scr{width:100%;height:100%;border-radius:54px;overflow:hidden;background:${c.screen};position:relative}
  .sb{height:62px;display:flex;align-items:center;justify-content:space-between;padding:6px 38px 0 46px;font-weight:600;font-size:22px;color:${dark ? '#fff' : '#000'};background:${dark ? '#000' : c.screen}}
  .island{width:122px;height:36px;border-radius:20px;background:#000;box-shadow:${dark ? 'inset 0 0 0 1.5px rgba(255,255,255,.07)' : 'none'}}
  .st{display:flex;align-items:center;gap:7px}.wifi{width:24px;height:18px}.bat{width:30px;height:15px;border-radius:4.5px;box-shadow:inset 0 0 0 1.6px currentColor;opacity:.95;padding:2.5px;position:relative}.bat i{display:block;height:100%;width:82%;border-radius:2px;background:currentColor}.bat::after{content:"";position:absolute;right:-4px;top:5px;width:2.5px;height:5px;border-radius:0 2px 2px 0;background:currentColor;opacity:.5}.ic{display:flex;gap:3px;align-items:flex-end}.ic b{width:5px;background:currentColor;border-radius:1px}
  .ic b:nth-child(1){height:7px}.ic b:nth-child(2){height:10px}.ic b:nth-child(3){height:13px}.ic b:nth-child(4){height:16px}
  .scr img{width:100%;display:block}
  .p1{left:1000px;top:230px;transform:rotate(-4deg)}
  .p2{left:1290px;top:88px;z-index:2}
  .p3{left:1590px;top:230px;transform:rotate(4deg)}
  ${social ? `body{width:2048px;height:1024px;background:${c.bg}}.card{border-radius:0;box-shadow:none}.left{top:150px;left:120px}.p1{top:300px;left:1010px}.p2{top:150px;left:1300px}.p3{top:300px;left:1600px}` : ''}
  </style></head><body><div class="card">
  <div class="left">
    <div class="icon"><img src="data:image/svg+xml;base64,${b64('assets/logo/opennutrition-mark.svg')}"></div>
    <h1>open<span>Nutrition</span></h1>
    <h2>Eat like you train.</h2>
    <p>Food, supplements and body weight, with targets<br>that follow what you really burn. On your phone<br>or on your own server.</p>
    <div class="pills"><span class="on">Android</span><span>iPhone</span><span>Web</span><span>Docker</span></div>
  </div>
  ${phone('stats', 'p1')}${phone('today', 'p2')}${phone('supplements', 'p3')}
  </div></body></html>`
}
const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH })
for (const t of ['dark', 'light']) {
  const p = await br.newPage({ viewport: { width: 2024, height: 880 } })
  await p.setContent(page(t), { waitUntil: 'load' })
  await p.waitForTimeout(300)
  await p.screenshot({ path: new URL(`assets/readme/hero-${t}.png`, root).pathname, omitBackground: true })
  await p.close()
}
const sp = await br.newPage({ viewport: { width: 2048, height: 1024 }, deviceScaleFactor: 0.625 })
await sp.setContent(page('dark', true), { waitUntil: 'load' })
await sp.waitForTimeout(300)
await sp.screenshot({ path: new URL('assets/readme/social-preview.png', root).pathname })
await br.close()
console.log('hero and social preview written')
