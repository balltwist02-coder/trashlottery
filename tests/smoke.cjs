/* Автопроверки игры: запускают её в браузере без экрана и проходят основные сценарии.
   Запуск:  sh tests/setup.sh  (один раз)  затем  node tests/smoke.cjs  [имена сценариев через пробел]
   Каждый сценарий — в чистом браузере (без сохранений). Упал — код выхода 1, скриншоты всех сценариев в tests/out/.
   Сценарии опираются на window.__dbg (src/18_save_map.js). Перед запуском проверяют, что 3d_main.js собран из свежего src/. */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..'), CACHE = path.join(__dirname, '.cache'), OUT = path.join(__dirname, 'out');
const PAGE = process.env.PAGE || 'index.html';

// помощники внутри страницы (ставятся заново после перезагрузки)
const HELPERS = () => {
    const D = window.__dbg;
    window.T = {
      dig(n) { for (let L = 0; L < n; L++) for (let a = 0; a < D.ACT.length; a++) if (D.d[a] === D.cur()) D.digCell(a) },
      spawn(type, x, y, z, ry = 0) { const t = D.makeTrash(type, x, y, z, ry, 0); D.activate(t); return t },
      put(x, z) { const CH = D.CH; CH.x = x; CH.z = z; CH.y = D.floorY(D.ACT.findIndex(([i, j]) => x >= i && x < i + 1 && z >= j && z < j + 1)) },
      hold(type) { const CH = D.CH, t = this.spawn(type, CH.x - .5, CH.y + .3, CH.z); window.__held = t;
        D.setTool('glove'); CH.face.set(-1, 0, 0); CH.yaw = -Math.PI / 2; D.grabItem(t); return t },
      joy(x, y) { D.joy.x = x; D.joy.y = y },
      st() { const CH = D.CH; return { x: CH.x, y: CH.y, z: CH.z, yaw: CH.yaw, up: CH.up || 0, state: CH.state } },
    };
};
async function openGame(browser, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage(), errors = [];
  // поддельный Телеграм и поддельный сервер оплаты (как server/worker.js): окно оплаты сразу отвечает «paid», сервер выдаёт товар
  const srv = opt.srv || { until: Date.now() + 30 * 864e5, luck: 0, pick: 0, plots: 1, shift: 0, paid: [], log: [], backup: null };
  const taxOf = n => Math.min(49, Math.round(15 + 3 * Math.sqrt(n)));
  const sNow = () => Date.now() + srv.shift, sState = () => ({ now: sNow(), taxUntil: srv.until, tax: taxOf(srv.plots), luck: srv.luck, pick: srv.pick });
  if (opt.tg) await p.addInitScript(cloud => {
    // облако Телеграма (если cloud) — поверх localStorage; cs_glitch = сколько ближайших чтений вернут пусто (как сбой облака)
    const CloudStorage = { getItems(keys, cb) { setTimeout(() => { const g = +localStorage.getItem('cs_glitch') || 0; if (g > 0) { localStorage.setItem('cs_glitch', g - 1); return cb(null, {}) }
        const o = {}; for (const k of keys) o[k] = localStorage.getItem('cs_' + k) || ''; cb(null, o) }, 20) },
      setItem(k, v, cb) { if (v.length > 4096) return setTimeout(() => cb('VALUE_TOO_LONG'), 5); localStorage.setItem('cs_' + k, v); setTimeout(() => cb(null, true), 5) } };
    window.Telegram = { WebApp: { initData: 'test', platform: 'test', version: '9', ready() { }, expand() { }, setHeaderColor() { }, setBackgroundColor() { }, onEvent() { }, isVersionAtLeast: v => cloud || parseFloat(v) < 6.5,
      ...(cloud ? { CloudStorage } : {}), openInvoice(link, cb) { fetch('https://trashlottery-pay.balltwist02.workers.dev/test/paid', { method: 'POST', body: link }).then(() => cb('paid')) } } };
  }, !!opt.cloud);
  p.on('pageerror', e => errors.push('JS: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|vibrate/.test(m.text())) errors.push('console: ' + m.text()); if (m.type() === 'warning' && /без категории/.test(m.text())) errors.push(m.text()) });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.includes('three.module.js')) return r.fulfill({ path: path.join(CACHE, 'three/build/three.module.js'), contentType: 'text/javascript' });
    if (u.includes('cannon-es.js')) return r.fulfill({ path: path.join(CACHE, 'cannon-es/dist/cannon-es.js'), contentType: 'text/javascript' });
    if (u.startsWith('http://game/')) { const f = path.join(ROOT, decodeURIComponent(new URL(u).pathname)); if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
      return r.fulfill({ path: f, contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : undefined }) }
    if (opt.tg && u.includes('workers.dev/')) {
      const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' }, J = o => r.fulfill({ headers: H, contentType: 'application/json', body: JSON.stringify(o) });
      if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: H, body: '' });
      const path = new URL(u).pathname, raw = r.request().postData() || '{}';
      if (path === '/test/paid') { const pr = raw; srv.paid.push(pr);
        if (pr === 'tax') srv.until = Math.max(sNow(), srv.until) + 30 * 864e5; if (pr === 'luck3') srv.luck += 3; if (pr === 'pick22') srv.pick = 1; return J({}) }
      const b = JSON.parse(raw); if (b.plot) srv.plots = Math.max(srv.plots, b.plot);
      if (path === '/api/me') return J(sState());
      if (path === '/api/log') { srv.log.push(...b.events); return J({ ok: true }) }
      if (path === '/api/backup') { srv.backup = { t: sNow(), game: b.game, house: b.house }; return J({ ok: true }) }
      if (path === '/api/restore') return J(srv.backup || {});
      if (path === '/api/luck') { const ok = srv.luck > 0; if (ok) srv.luck--; return J({ ok, ...sState() }) }
      if (path === '/api/invoice') return J({ link: b.product });
    }
    return r.abort();                                            // Telegram, оплата и прочий интернет — не нужны
  });
  await p.goto('http://game/' + PAGE);
  await p.waitForFunction(() => window.__dbg && window.__dbg.CH && window.__dbg.makeTrash, null, { timeout: 30000 });
  await p.waitForFunction(() => document.getElementById('boot').hidden, null, { timeout: 20000 });   // заставка ушла
  await p.waitForTimeout(500);
  await p.evaluate(HELPERS);
  return { p, ctx, errors, srv };
}
const J = { px: [.7, .7], mx: [-.7, -.7], pz: [-.7, .7], mz: [.7, -.7] };   // джойстик: куда идёт Кирью по осям мира (+x, −x, +z, −z)
async function walk(p, dir, ms) { await p.evaluate(([x, y]) => T.joy(x, y), J[dir]); await p.waitForTimeout(ms); await p.evaluate(() => T.joy(0, 0)); await p.waitForTimeout(150); return p.evaluate(() => T.st()) }
async function reload(p) { await p.reload(); await p.waitForFunction(() => window.__dbg && window.__dbg.makeTrash, null, { timeout: 30000 });
  await p.waitForFunction(() => document.getElementById('boot').hidden, null, { timeout: 20000 }); await p.waitForTimeout(500); await p.evaluate(HELPERS) }
const until = (p, fn, ms, arg) => p.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);

const SCEN = {
  async load({ p }, ok) {
    const info = await p.evaluate(() => { const D = window.__dbg; return { cats: Object.keys(D.TYPES).filter(k => !D.CATS[D.TYPES[k].cat]), st: T.st() } });
    ok(info.cats.length === 0, 'у всех вещей есть категория', info.cats.join(','));
    ok(info.st.state === 'walk', 'Кирью стоит и ходит', info.st.state);
  },
  async dig({ p }, ok) {
    await p.evaluate(() => { T.put(4.5, 4.5); T.dig(3) });
    await p.waitForTimeout(2500);
    const r = await p.evaluate(() => ({ cur: window.__dbg.cur(), st: T.st(), fl: window.__dbg.floorY(0) }));
    ok(r.cur === 3, 'выкопано 3 слоя', r.cur);
    ok(Math.abs(r.st.y - r.fl) < .05 && r.st.state === 'walk', 'Кирью упал на дно и стоит', JSON.stringify(r.st));
  },
  async carryEdge({ p }, ok) {
    await p.evaluate(() => { T.put(3.5, 4.5); T.hold('pipeHalf') });
    const s = await walk(p, 'px', 3500);
    ok(s.x > 5.7, 'с вещью доходит до края участка вплотную', s.x.toFixed(2));
    ok(s.up > .99, 'у края вещь над головой', s.up.toFixed(2));
    await p.evaluate(() => window.__dbg.act()); await p.waitForTimeout(2000);
    const b = await p.evaluate(() => { const b = window.__held.body.position; return { x: b.x, y: b.y, held: window.__held.held } });
    ok(!b.held && b.y > -.1 && b.y < .5 && b.x > 2 && b.x < 6, 'положил у края — вещь лежит на полу участка', JSON.stringify(b));
  },
  async carryDepth({ p }, ok) {
    await p.evaluate(() => { T.dig(3); T.put(3.5, 3.5); T.hold('pipeHalf') });
    await p.waitForTimeout(500);
    let path = 0, prev = await p.evaluate(() => T.st());
    for (const d of ['mx', 'mz', 'px', 'pz', 'mx', 'pz', 'px', 'mz']) { const s = await walk(p, d, 1400); path += Math.hypot(s.x - prev.x, s.z - prev.z); prev = s }
    ok(path > 5, 'с вещью ходит по яме у стенок и не застревает', 'путь ' + path.toFixed(2));
    const s = await walk(p, 'mx', 2500); ok(s.x < 2.6, 'подходит к задней стенке', s.x.toFixed(2));
  },
  async noAutoRotate({ p }, ok) {
    await p.evaluate(() => { T.dig(3); T.put(3.5, 3.5); T.hold('skeleton') });
    const r0 = await p.evaluate(() => window.__held.carryRot || 0); let changed = false;
    for (const d of ['mx', 'mz', 'px', 'pz', 'px', 'mz']) { await walk(p, d, 1200); if (await p.evaluate(r => (window.__held.carryRot || 0) !== r, r0)) changed = true }
    // у задней стенки разворачивается вдоль неё: поперёк скелет не помещается — раньше он тут сам перехватывался «за голову»
    await p.evaluate(() => { T.put(2.5, 5.4); const CH = window.__dbg.CH; CH.face.set(0, 0, -1); CH.yaw = Math.PI }); await p.waitForTimeout(600);
    if (await p.evaluate(r => (window.__held.carryRot || 0) !== r, r0)) changed = true;
    ok(!changed, 'скелет в руках сам не перехватывается');
  },
  async pile({ p }, ok) {
    await p.evaluate(() => { T.put(4.4, 4.4); ['coffee', 'beer', 'glass', 'milk', 'tin', 'pipeHalf'].forEach((ty, k) => T.spawn(ty, 5.1 + (k % 3) * .15, .4 + (k / 3 | 0) * .2, 4.3 + (k % 2) * .15, k)) });
    await p.waitForTimeout(4000);                                // появились друг в друге — игра их раздвигает и включает столкновения
    const sep = await p.evaluate(() => window.__dbg.trash.filter(t => t.active && t.sep).map(t => t.type));
    ok(sep.length === 0, 'вещи, появившиеся друг в друге, снова сталкиваются', sep.join(','));
    // кладём банку прямо на пакет молока: она должна лечь сверху или скатиться вбок, но не провалиться в пакет
    await p.evaluate(() => { T.put(3.3, 3.0); T.hold('coffee'); window.__dbg.CH.face.set(1, 0, 0); window.__dbg.CH.yaw = Math.PI / 2 });
    await p.waitForTimeout(700);
    await p.evaluate(() => { const c = window.__held.body.position; window.__milk = T.spawn('milk', c.x, .3, c.z) });
    await p.waitForTimeout(1500); if (process.env.DBG) console.log(await p.evaluate(() => JSON.stringify([window.__held.body.position, window.__milk.body.position, T.st()]))); await p.evaluate(() => window.__dbg.act()); await p.waitForTimeout(2500);
    const r = await p.evaluate(() => { const a = window.__held.body.position, b = window.__milk.body.position; return { dy: a.y - b.y, dh: Math.hypot(a.x - b.x, a.z - b.z) } });
    ok(r.dy > .2 || r.dh > .21, 'поставленная на другую вещь не проваливается в неё', JSON.stringify(r, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
  },
  async bagSurface(g, ok) { await bag(g, ok, 0) },
  async bagDepth(g, ok) { await bag(g, ok, 5) },
  async ladder({ p }, ok) {
    await p.evaluate(() => { T.dig(4); T.put(4.2, 3.5); T.hold('ladder') });
    await walk(p, 'mx', 3000);
    await p.evaluate(() => window.__dbg.act()); await p.waitForTimeout(3000);
    const r = await p.evaluate(() => ({ lads: [...window.__dbg.LADS.keys()], held: !!window.__dbg.CH.held }));
    ok(r.lads.length > 0 && !r.held, 'принёс лестницу к стенке и повесил', JSON.stringify(r));
  },
  async shop({ p, srv }, ok) {
    const s0 = await p.evaluate(() => ({ ok: window.__dbg.SRV.ok, due: window.__dbg.taxDue(), amt: window.__dbg.taxAmount(), vis: !document.getElementById('supbtn').hidden }));
    ok(s0.ok && s0.vis && !s0.due && s0.amt === 18, 'сервер ответил, магазин виден, налог не просрочен, налог за 1 участок — 18 ⭐', JSON.stringify(s0));
    // через 5 дней — письмо налоговой; через 30 — арест круток (время — по часам сервера)
    srv.shift = 5 * 864e5 + 1000; await p.evaluate(async () => { await window.__dbg.srvSync(); window.__dbg.taxTick() });
    ok(await p.evaluate(() => window.__dbg.GAME.tx.L.length === 1 && window.__dbg.SMS.unread() > 0), 'через 5 дней пришло письмо налоговой');
    srv.shift = 31 * 864e5; await p.evaluate(async () => { await window.__dbg.srvSync(); window.__dbg.taxTick() });
    await p.locator('#mapbtn').click(); await p.waitForTimeout(400);
    const m = await p.evaluate(() => ({ arrest: document.querySelector('.rl').classList.contains('arrest'), btn: document.querySelector('.rl-go').textContent, L: window.__dbg.GAME.tx.L.length }));
    ok(m.arrest && /налог/.test(m.btn) && m.L === 2, 'срок прошёл — крутки под арестом, кнопка «оплатить налог»', JSON.stringify(m));
    await p.screenshot({ path: path.join(OUT, 'shop_arrest.png') });
    await p.locator('.rl-go').click(); await p.waitForTimeout(1500);
    const a = await p.evaluate(() => ({ due: window.__dbg.taxDue(), arrest: document.querySelector('.rl').classList.contains('arrest') }));
    ok(!a.due && !a.arrest && srv.paid[0] === 'tax' && srv.until - (Date.now() + srv.shift) > 29 * 864e5, 'налог оплачен — сервер продлил срок, арест снят', JSON.stringify(a));
    await p.locator('#mapclose').click();
    // удача: покупка, шансы, списание сервером при крутке
    await p.locator('#supbtn').click(); await p.waitForTimeout(300);
    await p.locator('#supopts .opt', { hasText: 'Удача' }).click(); await p.waitForTimeout(1500);
    const l = await p.evaluate(() => ({ lk: window.__dbg.GAME.lk, odds: window.__dbg.plotOdds(true).map(x => +x[1].toFixed(1)) }));
    ok(l.lk === 3 && srv.luck === 3 && l.odds[2] > 9, 'удача куплена: 3 крутки на сервере, фиолетовый чаще', JSON.stringify(l));
    await p.evaluate(() => document.getElementById('supwrap').hidden = true);
    await p.evaluate(() => window.__dbg.digAll()); await p.waitForTimeout(500);
    await p.locator('#mapbtn').click(); await p.waitForTimeout(400); await p.locator('.rl-go').click(); await p.waitForTimeout(6500);
    ok(srv.luck === 2 && await p.evaluate(() => window.__dbg.GAME.lk === 2 && !!window.__dbg.GAME.nx), 'крутка с удачей: сервер списал одну', 'на сервере ' + srv.luck);
    const nk = await p.evaluate(() => ({ k: window.__dbg.GAME.nx.k, lv: window.__dbg.GAME.nx.lv, res: document.querySelector('.rl-res').textContent, kinds: document.querySelector('.rl-kinds').textContent }));
    ok(['t', 'f', 'a'].includes(nk.k) && /участок/.test(nk.res) && /Мебельный 25%/.test(nk.kinds), 'у выпавшего участка есть тип, он показан в рулетке, шансы типов видны', JSON.stringify(nk));
    await p.screenshot({ path: path.join(OUT, 'roulette_kind.png') });
    await p.locator('#mapclose').click();
    // кирка 2×2 — в новой игре, чтобы яма была нетронутой
  },
  async pickaxe({ p, srv }, ok) {
    await p.locator('#supbtn').click(); await p.waitForTimeout(300);
    await p.locator('#supopts .opt', { hasText: 'Кирка' }).click(); await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(OUT, 'shop_list.png') });
    await p.evaluate(() => { document.getElementById('supwrap').hidden = true; T.put(2.5, 2.5) });
    await p.evaluate(() => window.__dbg.digHit(0)); await p.waitForTimeout(300);
    const dd = await p.evaluate(() => ({ pk: window.__dbg.GAME.pk, d: window.__dbg.d.slice() }));
    ok(srv.pick === 1 && dd.pk === 1 && dd.d.filter(v => v > 0).length === 4 && dd.d[0] && dd.d[1] && dd.d[4] && dd.d[5], 'кирка 2×2 куплена на сервере, один удар вскрыл квадрат 2×2', JSON.stringify(dd));
  },
  async cloudGlitch({ p, srv }, ok) {
    const load = () => reload(p);
    const cs = () => p.evaluate(() => localStorage.getItem('cs_game') || '');
    await p.evaluate(() => { T.put(4.5, 4.5); T.dig(3) }); await p.waitForTimeout(1500);
    ok(await p.evaluate(() => window.__dbg.saveGame(true)), 'прогресс записан в облако (3 слоя)');
    await p.evaluate(() => window.__dbg.LOG.flush());
    // 1) облако дважды ответило пусто — игра переспрашивает и грузит своё
    await p.evaluate(() => localStorage.setItem('cs_glitch', '2')); await load();
    ok(await p.evaluate(() => window.__dbg.cur()) === 3, 'облако дважды ответило пусто — переспросила, прогресс на месте');
    // 2) облако всё время пусто — берёт копию и записывает её обратно
    await p.evaluate(() => { localStorage.setItem('cs_glitch', '99'); document.addEventListener('visibilitychange', () => localStorage.setItem('tl_alive', '1')) }); await load();   // и будто прошлый запуск вылетел
    ok(await p.evaluate(() => window.__dbg.cur()) === 3, 'облако всё время пусто — прогресс восстановлен из копии');
    await p.evaluate(() => localStorage.setItem('cs_glitch', '0')); await p.waitForTimeout(1500);
    ok(JSON.parse(await cs() || '{}').pl, 'восстановленное записано обратно в облако');
    // 3) сохранение битое и копий нет — ничего не перезаписывает
    await p.evaluate(() => { localStorage.setItem('cs_game', '{битое'); localStorage.removeItem('tl_bak') }); srv.backup = null; await load(); await p.waitForTimeout(4000);
    ok(await cs() === '{битое' && !(await p.evaluate(() => window.__dbg.GAME.ok)), 'битое сохранение без копий — игра его не затирает');
    await p.evaluate(() => window.__dbg.LOG.flush()); await p.waitForTimeout(500);
    const kinds = srv.log.map(e => e[1]);
    ok(kinds.includes('start') && kinds.includes('crash') && kinds.includes('restore') && kinds.includes('load'), 'журнал дошёл до сервера: запуск, вылет, загрузка, восстановление', [...new Set(kinds)].join(','));
  },
  async start({ p }, ok) {
    const s = await p.evaluate(() => ({ tool: [...document.querySelectorAll('.tool')].filter(b => b.getAttribute('aria-pressed') === 'true').length, t: performance.now() }));
    ok(s.tool === 0, 'при запуске ни один инструмент не выбран');
    ok(s.t > 3000, 'заставка держалась не меньше 3 секунд и ушла', Math.round(s.t) + ' мс');
    await p.screenshot({ path: path.join(OUT, 'start.png') });
    await p.evaluate(() => window.__dbg.openShop()); await p.waitForTimeout(300);
    const sh = await p.evaluate(() => ({ wares: document.querySelectorAll('#shoplist .ware').length, sells: document.querySelectorAll('#shoplist .sell, #shoplist .sells').length }));
    ok(sh.wares === 2 && sh.sells === 0, 'в лавке только товары, без списка скупки', JSON.stringify(sh));
    await p.screenshot({ path: path.join(OUT, 'shop_wares.png') });
  },
  async spot({ p }, ok) {
    // 1) ушёл на поверхность в угол — после перезапуска там же
    await p.evaluate(() => { T.dig(3); T.put(-1.2, 4.6); const D = window.__dbg; D.CH.y = 0; D.CH.yaw = 1; D.CH.face.set(Math.sin(1), 0, Math.cos(1)) }); await p.waitForTimeout(800);
    const a = await p.evaluate(() => T.st()); ok(await p.evaluate(() => window.__dbg.saveGame(true)), 'сохранилось');
    await reload(p); let b = await p.evaluate(() => T.st());
    ok(Math.hypot(a.x - b.x, a.z - b.z) < .05 && Math.abs(a.y - b.y) < .05 && Math.abs(b.yaw - 1) < .05, 'на поверхности в углу — после перезапуска там же', JSON.stringify([a, b].map(o => [o.x, o.y, o.z].map(v => +v.toFixed(2)))));
    ok(await p.evaluate(() => window.__dbg.cur()) === 3, 'раскопки на месте');
    // 2) место стало недоступным (сохранение подправлено: точка в воздухе над ямой) — центр участка
    await p.evaluate(() => { window.__dbg.GAME.ok = false; const g = JSON.parse(localStorage.getItem('tl_game')); g.ps = [3.5, 0, 3.5, 0]; localStorage.setItem('tl_game', JSON.stringify(g)) });
    await reload(p); b = await p.evaluate(() => T.st());
    ok(Math.abs(b.x - 4.5) < .1 && b.y < -2, 'точка повисла над ямой — Кирью на дне ямы, а не в воздухе', JSON.stringify(b));
  },
  async drag({ p }, ok) {
    // яма: первый слой снят везде, у правого ряда клеток (x 5..6) — ещё один: там ступенька вниз
    await p.evaluate(() => { const D = window.__dbg; T.dig(1); for (let a = 0; a < D.ACT.length; a++) if (D.ACT[a][0] === 5) D.digCell(a);
      T.put(2.5, 4.3); const CH = D.CH; CH.yaw = Math.PI / 2; CH.face.set(1, 0, 0);
      const y = D.floorY(D.ACT.findIndex(([i, j]) => i === 3 && j === 4)); window.__tire = T.spawn('tire', 3.95, y + .3, 4.3) });
    await p.waitForTimeout(2500);
    const t0 = await p.evaluate(() => { const D = window.__dbg; D.setTool('glove'); D.grabItem(window.__tire); return { x: window.__tire.body.position.x, drag: !!D.CH.drag } });
    ok(t0.drag, 'шину не поднять, но перчаткой Кирью её хватает волоком');
    // тянет на себя (пятится влево)
    const s0 = await p.evaluate(() => T.st()); const s1 = await walk(p, 'mx', 1200);
    const t1 = await p.evaluate(() => window.__tire.body.position.x);
    ok(t1 < t0.x - .15 && Math.abs(s1.yaw - Math.PI / 2) < .05, 'тянет шину за собой, пятясь — лицом к ней, не разворачиваясь', JSON.stringify({ t0: +t0.x.toFixed(2), t1: +t1.toFixed(2), yaw: +s1.yaw.toFixed(2) }));
    ok(s0.x - s1.x < 1.5 * 1.2 * .5, 'с волоком идёт медленно', (s0.x - s1.x).toFixed(2));
    await p.screenshot({ path: path.join(OUT, 'drag.png') });
    // толкает вправо — у ступеньки вниз (x = 5) шина останавливается
    await walk(p, 'px', 6000);
    const e = await p.evaluate(() => { const b = window.__tire.body, L = window.__tire.local; return { right: b.position.x + Math.max(L.max.x, L.max.z), y: b.position.y } });
    ok(e.right < 5.12, 'у ступеньки вниз шина дальше не едет', JSON.stringify(e));
    // отпустил — шина снова обычная
    await p.evaluate(() => window.__dbg.act()); await p.waitForTimeout(800);
    const r = await p.evaluate(() => ({ held: !!window.__dbg.CH.held, drag: !!window.__dbg.CH.drag, dyn: window.__tire.body.type === 1 }));
    ok(!r.held && !r.drag && r.dyn, 'отпустил — шина лежит', JSON.stringify(r));
  },
  async loot({ p }, ok) {
    const g = await p.evaluate(() => { const D = window.__dbg, pl = D.GAME.pl, types = D.trash.filter(t => t.layer > 0).map(t => t.type);
      return { lv: pl.lv, LV: D.LOOT_V, k: pl.k, n: types.length, tire: types.includes('tire'), skel: types.includes('skeleton'), sig: types.join() } });
    ok(g.lv === g.LV && g.k === 't' && g.n > 10 && g.tire && g.skel, 'новый участок собран по последней таблице находок: мусор, шина, скелет', JSON.stringify({ lv: g.lv, k: g.k, n: g.n }));
    await p.evaluate(() => window.__dbg.saveGame(true)); await reload(p);
    const g2 = await p.evaluate(() => window.__dbg.trash.filter(t => t.layer > 0).map(t => t.type).join());
    ok(g2 === g.sig, 'после перезапуска в земле то же самое');
    // старый участок (до таблиц, без lv) собирается по-старому
    await p.evaluate(() => { const D = window.__dbg; D.GAME.ok = false; const s = JSON.parse(localStorage.getItem('tl_game')); delete s.pl.lv; delete s.pl.k; localStorage.setItem('tl_game', JSON.stringify(s)) });
    await reload(p);
    const g3 = await p.evaluate(() => ({ lv: window.__dbg.GAME.pl.lv, n: window.__dbg.trash.filter(t => t.layer > 0).length }));
    ok(g3.lv === undefined && g3.n > 10, 'старый участок без версии таблицы — по-старому', JSON.stringify(g3));
    // типы участков: на мебельном мебели больше всего, на артефактном — артефактов
    const share = await p.evaluate(() => { const D = window.__dbg, L = D.LOOTS[D.LOOT_V], role = t => L.items.find(e => e[0] === t)[1], out = {};
      for (const k of ['t', 'f', 'a']) { const c = { earn: 0, furn: 0, art: 0 }; for (let i = 0; i < 3000; i++) c[role(D.lootPick(L, k, 12))]++; out[k] = c } return out });
    ok(share.f.furn > share.f.earn && share.a.art > share.a.earn && share.t.earn > 2500, 'мебельный участок — в основном мебель, артефактный — артефакты, мусорный — мусор', JSON.stringify(share));
    // контейнер: разбил — внутри вываливается что-то ещё
    const c = await p.evaluate(() => { const D = window.__dbg; D.TYPES.testBox = { ...D.TYPES.pipe, breaks: true, pieces: [], drops: ['coffee', 'tin', 'beer'] };
      const n0 = D.trash.filter(t => t.active).length; const t = T.spawn('testBox', 4.5, .4, 4.5); D.breakTrash(t);
      return { add: D.trash.filter(t => t.active).length - n0, types: D.trash.filter(t => t.active).slice(-3).map(t => t.type).join() } });
    ok(c.add === 3 && c.types === 'coffee,tin,beer', 'контейнер разбит — из него выпали три вещи', JSON.stringify(c));
  },
  async items2({ p }, ok) {
    // новые вещи: в ряд на дне ямы рядом с Кирью — для глаза (скриншот), и проверка, что падают, ложатся и покупаются торговцем
    const D_NOPRICE = ['plank', 'chairFrame', 'pot'];
    const NEW = ['beam', 'brick', 'radiator', 'slipper', 'boot', 'coal', 'gold', 'rug', 'cushion', 'basin', 'ticket', 'cleaver', 'fishbone'];
    await p.evaluate(N => { const D = window.__dbg; T.put(2.5, 2.5); D.CH.yaw = Math.PI * .75; D.CH.face.set(Math.sin(D.CH.yaw), 0, Math.cos(D.CH.yaw));
      N.forEach((k, i) => T.spawn(k, 2.7 + (i % 5) * .65, .5, 2.9 + (i / 5 | 0) * .75, .4)) }, NEW);
    await p.waitForTimeout(3500);
    const r = await p.evaluate(N => { const D = window.__dbg; return N.map(k => { const t = D.trash.find(t => t.type === k && t.active && t.layer === 0);
      return { k, cat: !!D.CATS[D.TYPES[k].cat], price: D.PRICE[k] > 0, y: t ? +t.body.position.y.toFixed(2) : null, sleep: t ? t.body.sleepState === 2 : false } }) }, NEW);
    ok(r.every(x => x.cat && (x.price || D_NOPRICE.includes(x.k))), 'у новых вещей есть категория и цена (кроме того, что сначала надо разломать)', JSON.stringify(r.filter(x => !x.cat || !x.price)));
    ok(r.every(x => x.y !== null && x.y > -.05 && x.y < .5), 'новые вещи упали и лежат на земле', JSON.stringify(r.map(x => x.k + ':' + x.y)));
    await p.screenshot({ path: path.join(OUT, 'items2.png') });
    await p.evaluate(() => { const c = window.__dbg.cam; c.zoom *= 2.6; c.updateProjectionMatrix() }); await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, 'items2_zoom.png') });
    await p.evaluate(() => { const c = window.__dbg.cam; c.zoom /= 2.6; c.updateProjectionMatrix() });
    // в таз можно класть вещи: банка, упавшая в таз, остаётся внутри
    const inb = await p.evaluate(async () => { const D = window.__dbg, b = D.trash.find(t => t.type === 'basin' && t.active).body;
      const c = T.spawn('tin', b.position.x, b.position.y + .5, b.position.z); await new Promise(r => setTimeout(r, 2500));
      return { d: Math.hypot(c.body.position.x - b.position.x, c.body.position.z - b.position.z), dy: c.body.position.y - b.position.y } });
    ok(inb.d < .25 && inb.dy > -.15, 'банка, брошенная в таз, лежит внутри', JSON.stringify(inb));
    // третья партия — крупные вещи, отдельно (прошлые убираем)
    const BIG = [['tv', 2.9, 3.0], ['fridgeDoor', 5.3, 3.3], ['fridge', 5.3, 5.2], ['plank', 3.0, 4.0], ['chairFrame', 3.6, 5.2], ['pot', 2.7, 5.4], ['seal', 4.6, 3.0], ['trashBag', 4.2, 4.0]];
    await p.evaluate(B => { const D = window.__dbg; for (const t of D.trash.filter(t => t.active && t.layer === 0 && !t.held)) D.removeTrash(t);
      B.forEach(([k, x, z]) => T.spawn(k, x, .6, z, .3)) }, BIG);
    await p.waitForTimeout(3500);
    const r3 = await p.evaluate(B => { const D = window.__dbg; return B.map(([k]) => { const t = D.trash.find(t => t.type === k && t.active);
      return { k, cat: !!D.CATS[D.TYPES[k].cat], price: D.PRICE[k] > 0 || !!D.TYPES[k].breaks, y: t ? +t.body.position.y.toFixed(2) : null } }) }, BIG);
    ok(r3.every(x => x.cat && x.price), 'третья партия: категория и цена (или ломается на части с ценой)', JSON.stringify(r3.filter(x => !x.cat || !x.price)));
    ok(r3.every(x => x.y !== null && x.y > -.05 && x.y < .8), 'третья партия упала и лежит на земле', JSON.stringify(r3.map(x => x.k + ':' + x.y)));
    await p.screenshot({ path: path.join(OUT, 'items3.png') });
    await p.evaluate(() => { const c = window.__dbg.cam; c.zoom *= 1.8; c.updateProjectionMatrix() }); await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, 'items3_zoom.png') });
    await p.evaluate(() => { const c = window.__dbg.cam; c.zoom /= 1.8; c.updateProjectionMatrix() });
    // ломаем: горшок — две половины и печать, пакет — три вещи, каркас — два подлокотника и спинка, доска — две половины
    const br = await p.evaluate(() => { const D = window.__dbg, out = {};
      for (const k of ['pot', 'trashBag', 'chairFrame', 'plank']) { const t = D.trash.find(t => t.type === k && t.active), n0 = D.trash.length; D.breakTrash(t); out[k] = D.trash.slice(n0 - 1).map(t => t.type).sort().join() }
      return out });
    ok(br.pot === 'potHalf,potHalf,seal', 'горшок: две половины и печать внутри', br.pot);
    ok(br.trashBag.split(',').length === 3, 'пакет: три вещи внутри', br.trashBag);
    ok(br.chairFrame === 'chairArm,chairArm,chairBack', 'каркас: два подлокотника и спинка', br.chairFrame);
    ok(br.plank === 'plankHalf,plankHalf', 'доска: две половины', br.plank);
    // холодильник не поднять — только волоком
    const fr = await p.evaluate(() => { const D = window.__dbg, t = D.trash.find(t => t.type === 'fridge' && t.active); D.setTool('glove'); D.grabItem(t); const r = !!D.CH.drag; D.act(); return r });
    ok(fr, 'холодильник хватают волоком');
  },
  async ctor({ p, ctx }, ok) {
    // конструктор: собираем участок (6 слоёв, вещи, черви), жмём «Играть» — игра открывает именно его и ничего не сохраняет
    const c = await ctx.newPage(); await c.goto('http://game/constructor.html'); await c.waitForFunction(() => window.CTOR && document.querySelectorAll('#pal button').length > 5, null, { timeout: 15000 });
    await c.evaluate(() => { const C = window.CTOR, L = [];
      for (let z = 0; z < 6; z++) L.push(Array.from({ length: 5 }, () => Array(5).fill(z === 0 ? 'Т' : 'Б')));
      L[2][2][2] = '.';                                           // пещерка в клетке i=3, j=3 на 3-м слое
      C.P = { v: 1, name: 'Проба', layers: L, items: [], worms: [] };
      C.setMode('items'); C.cur = 1; C.item = 'gold'; C.tapCell(2, 2); C.item = 'fridge'; C.rot = 1; C.tapCell(4, 2); C.item = 'chairFrame'; C.cur = 3; C.tapCell(3, 3);
      C.setMode('worms'); C.cur = 1; C.tapCell(1, 3); C.tapCell(4, 1); C.tapCell(1, 1);   // угол — не ставится
      C.setMode('blocks'); C.brush = 'К'; C.cur = 4; C.tapCell(5, 5) });
    const P = await c.evaluate(() => window.CTOR.P);
    ok(P.items.length === 3 && P.worms.length === 2, 'в конструкторе поставились 3 вещи и 2 гнезда червей (угол стенки — нельзя)', JSON.stringify({ items: P.items, worms: P.worms }));
    await c.screenshot({ path: path.join(OUT, 'constructor.png'), fullPage: true });
    await c.evaluate(() => localStorage.setItem('tl_test_plot', JSON.stringify(window.CTOR.P)));
    await c.goto('http://game/' + 'index.html?test'); await c.waitForFunction(() => window.__dbg && window.__dbg.makeTrash, null, { timeout: 30000 });
    await c.waitForFunction(() => document.getElementById('boot').hidden, null, { timeout: 20000 });
    const g = await c.evaluate(() => { const D = window.__dbg; return { test: !!D.GAME.test, dig: D.trash.filter(t => t.layer >= 0).length, types: D.trash.filter(t => t.layer > 0).map(t => t.type + '@' + t.layer).sort().join(),
      c1: D.code(3, 3, 2), c2: D.code(5, 5, 4), c3: D.code(2, 2, 1), spots: D.SPOTS.map(s => [s.i, s.j, s.z].join()).join(' '), depth: D.ACT.length && D.cur() } });
    ok(g.test && g.c1 === '.' && g.c2 === 'К' && g.c3 === 'Б', 'игра открыла участок из конструктора: блоки на своих местах', JSON.stringify(g));
    ok(g.types === 'chairFrame@3,fridge@1,gold@1', 'закопаны ровно те вещи и на тех слоях', g.types);
    ok(g.spots === '1,3,1 4,1,1', 'черви — там, где поставили', g.spots);
    await c.evaluate(() => { window.__dbg.digAll() }); await c.waitForTimeout(1500);
    const found = await c.evaluate(() => window.__dbg.trash.filter(t => t.active && ['gold', 'fridge', 'chairFrame'].includes(t.type)).length);
    ok(found === 3, 'раскопал — все три вещи нашлись', String(found));
    await c.screenshot({ path: path.join(OUT, 'constructor_play.png') });
    ok(await c.evaluate(() => window.__dbg.saveGame(true)) === false, 'проба участка ничего не записывает в настоящее сохранение');
    await c.close();
  },
  async phone({ p }, ok) {
    await p.evaluate(() => window.__dbg.openPhone()); const on = await until(p, () => window.__dbg.PH.on && window.__dbg.PH.k > .9, 6000);
    ok(on, 'телефон открылся');
    await p.evaluate(() => window.__dbg.closePhone()); const off = await until(p, () => !window.__dbg.PH.on && window.__dbg.PH.k < .05, 6000);
    ok(off, 'телефон закрылся');
  },
};
async function bag({ p }, ok, depth) {
  await p.evaluate(dp => { if (dp) T.dig(dp); T.put(dp ? 3.4 : 4.5, dp ? 4.6 : 4.5) }, depth); await p.waitForTimeout(1500);   // на поверхности — там, где лестница дома заслоняла камеру
  await p.evaluate(() => { window.__nearBad = []; const D = window.__dbg;
    const f = () => { const c = D.VCAM; if (c && c.isPerspectiveCamera && D.BC.on) { const r = c.position.distanceTo(new D.THREE.Vector3(D.CH.x, D.CH.y + 1, D.CH.z)); if (r < 25 && c.near > .06) window.__nearBad.push(+c.near.toFixed(2)) } if (!window.__stopNear) requestAnimationFrame(f) }; f() });
  await p.locator('.tool').nth(5).click();
  const ui = await until(p, () => window.__dbg.BAG.ph === 'ui', 20000); ok(ui, 'мешок расстелился');
  await p.waitForTimeout(800); await p.screenshot({ path: path.join(OUT, (depth ? 'bagDepth' : 'bagSurface') + '_open.png') });
  if (ui) await p.locator('#bagui button').click();
  const done = await until(p, () => window.__dbg.CH.state === 'walk' && !window.__dbg.BC.on, 20000); ok(done, 'мешок свернулся, камера вернулась');
  const bad = await p.evaluate(() => { window.__stopNear = true; return window.__nearBad });
  ok(bad.length === 0, 'камера мешка не срезает землю (нет мерцания)', bad.slice(0, 5).join(','));
}

(async () => {
  try { require('child_process').execFileSync('node', [path.join(ROOT, 'tools/build.cjs'), '--check'], { stdio: 'pipe' }) }
  catch (e) { console.error(String(e.stderr || e.stdout || e.message).trim() + '\nСборка устарела: сначала node tools/build.cjs'); process.exit(1) }
  fs.mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2), names = Object.keys(SCEN).filter(n => !only.length || only.includes(n));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let fails = 0; const t0 = Date.now();
  for (const n of names) {
    const g = await openGame(browser, { tg: ['shop', 'pickaxe', 'cloudGlitch'].includes(n), cloud: n === 'cloudGlitch' }), res = [];
    const ok = (cond, what, info = '') => res.push([!!cond, what, info]);
    try { await SCEN[n](g, ok) } catch (e) { res.push([false, 'сценарий упал', e.message.split('\n')[0]]) }
    await g.p.waitForTimeout(300); await g.p.screenshot({ path: path.join(OUT, n + '.png') });
    for (const e of g.errors) res.push([false, 'ошибка в игре', e.slice(0, 200)]);
    const bad = res.filter(r => !r[0]); fails += bad.length;
    console.log((bad.length ? '✗ ' : '✓ ') + n);
    for (const [c, w, i] of res) if (!c || process.env.V) console.log('    ' + (c ? 'ok  ' : 'FAIL') + ' ' + w + (i !== '' ? ' — ' + i : ''));
    await g.ctx.close();
  }
  await browser.close();
  console.log(`\n${names.length} сценариев, ${fails ? fails + ' ошибок' : 'всё прошло'} · ${((Date.now() - t0) / 1000).toFixed(0)} с`);
  process.exit(fails ? 1 : 0);
})();
