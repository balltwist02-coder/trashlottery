import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { createKiryu } from './kiryu_demo.js?v=8';
import { createMerchant } from './merchant.js?v=1';
import { createKudzuya } from './kudzuya.js?v=1';

/* ===== 3D-версия: яма 4×4 на 20 слоёв, кубы из ваших тайлов, физика мусора ===== */
/* ---------- сохранение игры и участки ----------
   участок: редкость (зелёный / синий / фиолетовый), номер и зерно генерации; первый зелёный — ручной план из редактора.
   из зерна заново получаются и слои, и закопанный мусор, поэтому сохраняем только то, что изменил игрок:
   сколько выкопано в каждой клетке, какие предметы уже откопаны, где лежат откопанные вещи вне дома, монеты и счётчики.
   ключи облака Телеграма (у каждого игрока своё; в браузере — localStorage): game = {v, …, n}, game_0.. = вещи «тип,x,y,z,qx,qy,qz,qw;…» */
const RAR = {
  g: { name: 'Зелёный', col: '#5fc24a', layers: 20, trash: .6, tier: 0 },     // tier — уровень редкости: удача умножает шанс на LUCK_MUL^tier,
  b: { name: 'Синий', col: '#4a90ff', layers: 27, trash: .7, tier: 1 },       // так что новой редкости достаточно дать уровень
  p: { name: 'Фиолетовый', col: '#b65cff', layers: 35, trash: .8, tier: 2 },
};
const GAME_V = 1, LOOT_V = 5;                  // LOOT_V — последняя версия таблицы находок (02_items.js): новые участки собираются по ней
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
const GCLOUD = (() => { const w = window.Telegram && window.Telegram.WebApp; return w && w.initData && w.CloudStorage && w.isVersionAtLeast && w.isVersionAtLeast('6.9') ? w.CloudStorage : null })();
const gGet = keys => new Promise(res => {
  const t = setTimeout(() => res(null), 5000), done = v => { clearTimeout(t); res(v) };
  if (GCLOUD) { try { GCLOUD.getItems(keys, (e, v) => done(e ? null : v || {})) } catch (_) { done(null) } return }
  const v = {}; try { for (const k of keys) v[k] = localStorage.getItem('tl_' + k) || '' } catch (_) { return done(null) } done(v);
});
const gSet = (key, val) => new Promise(res => {
  if (GCLOUD) { try { GCLOUD.setItem(key, val, e => res(!e)) } catch (_) { res(false) } return }
  try { localStorage.setItem('tl_' + key, val); res(true) } catch (_) { res(false) }
});
/* заставка загрузки (разметка — в html, чтобы чёрный экран был с первого мгновения): полоска идёт по этапам,
   а убирает заставку конец файла 18 — когда дом загружен и вещи улеглись */
const BOOT = { el: document.getElementById('boot'), bar: document.getElementById('bootbar'),
  step(p) { if (this.bar) this.bar.style.width = Math.max(parseFloat(this.bar.style.width) || 0, p) + '%' } };
BOOT.step(15);
const newSeed = () => 1 + (Math.random() * 2147483000 | 0);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- сервер, журнал и защита сохранения ----------
   журнал: игра коротко сообщает серверу, что происходит у игрока (запуск, загрузка, ошибки, вылеты, переезды, покупки);
   владелец читает его в боте командой /log. резервная копия сохранения — на сервере и в памяти телефона:
   если облако Телеграма при загрузке ответило пусто или битым, игра берёт копию, а не начинает с нуля поверх прогресса */
const SERVER = 'https://trashlottery-pay.balltwist02.workers.dev';
const TGW = window.Telegram && window.Telegram.WebApp, TG_ID = !!(TGW && TGW.initData);
const srvPost = (path, body) => fetch(SERVER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: TGW.initData, ...body }), keepalive: true }).then(r => r.json());
const LOG = {                                                    // очередь хранится и в памяти телефона: не отправленное до вылета уйдёт при следующем запуске
  q: (() => { try { return JSON.parse(localStorage.getItem('tl_logq') || '[]').slice(-80) } catch (_) { return [] } })(),
  keep() { try { localStorage.setItem('tl_logq', JSON.stringify(this.q)) } catch (_) { } },
  add(kind, data) { this.q.push([Date.now(), kind, data == null ? '' : String(data).slice(0, 500)]); if (this.q.length > 80) this.q.splice(0, this.q.length - 80); this.keep() },
  async flush() { if (!TG_ID || !this.q.length || this.busy) return; this.busy = true; const ev = this.q.slice(0, 50);
    try { const r = await srvPost('/api/log', { events: ev }); if (r && r.ok) { this.q.splice(0, ev.length); this.keep() } } catch (_) { } this.busy = false },
};
window.addEventListener('error', e => LOG.add('error', `${e.message} @ ${String(e.filename || '').split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', e => LOG.add('error', 'promise: ' + (e.reason && (e.reason.message || e.reason))));
setInterval(() => LOG.flush(), 15000);
{ // вылет: прошлый запуск не дошёл ни до «свернул», ни до «закрыл» (на айфоне так выглядит выгрузка страницы из памяти)
  let was = null; try { was = localStorage.getItem('tl_alive'); localStorage.setItem('tl_alive', String(Date.now())) } catch (_) { }
  if (was) LOG.add('crash', 'прошлый запуск: ' + new Date(+was).toLocaleString('ru-RU'));
  document.addEventListener('visibilitychange', () => { try { if (document.hidden) localStorage.removeItem('tl_alive'); else localStorage.setItem('tl_alive', String(Date.now())) } catch (_) { }
    if (document.hidden) { LOG.add('hide', LOG.sum ? LOG.sum() : ''); LOG.flush() } else LOG.add('back', '') });
}
LOG.add('start', [TGW ? `${TGW.platform || '?'} tg${TGW.version || '?'}` : 'браузер', 'игра ' + ((document.querySelector('script[src*="main.js"]') || {}).src || '').split('v=')[1],
  GCLOUD ? 'облако Телеграма' : TG_ID ? 'память телефона (облако недоступно)' : 'память браузера', `${innerWidth}×${innerHeight}`].join(' · '));
const lsGet = k => { try { return localStorage.getItem(k) } catch (_) { return null } }, lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch (_) { } };
const validHead = h => h && h.v === GAME_V && h.pl && RAR[h.pl.r];
const parseItems = strs => { const items = []; for (const s of strs) for (const r of (s || '').split(';')) { const [type, ...n] = r.split(','), a = n.map(Number); if (type && a.length === 7 && !a.some(isNaN)) items.push([type, ...a]) } return items };
async function loadBackup() {                                    // самая свежая годная копия: с сервера или из памяти телефона
  const cands = [];
  try { const l = JSON.parse(lsGet('tl_bak') || 'null'); if (l) cands.push({ ...l, from: 'память телефона' }) } catch (_) { }
  if (TG_ID) try { const r = await Promise.race([srvPost('/api/restore', {}), sleep(6000)]); if (r && r.game) cands.push({ ...r, from: 'сервер' }) } catch (_) { }
  let best = null;
  for (const c of cands) { let h = null; try { h = JSON.parse(c.game.head) } catch (_) { } if (validHead(h) && (!best || c.t > best.t)) best = { ...c, h } }
  return best;
}
async function loadGame() {
  const fresh = ok => ({ v: GAME_V, c: 0, p: 0, pl: { r: 'g', s: newSeed(), n: 1, h: 1, lv: LOOT_V, k: 't' }, d: null, u: [], st: { f: 0, e: 0 }, w: null, nx: null, items: [], fresh: true, ok });
  const fromBackup = b => { LOG.add('restore', `${b.from}, копия от ${new Date(b.t).toLocaleString('ru-RU')}: участок №${b.h.pl.n}, монет ${b.h.c}`);
    return { ...b.h, u: b.h.u || [], st: b.h.st || { f: 0, e: 0 }, items: parseItems(b.game.items || []), houseBak: b.house || '', fresh: true, ok: true } };   // fresh — сразу записать обратно в облако
  let v = null, h = null, why = '';
  for (let k = 0; k < 3 && !h; k++) {                            // облако на секунду ответило ошибкой или пусто — спрашиваем ещё раз
    if (k) await sleep(800);
    v = await gGet(['game']);
    if (!v) { why = 'хранилище не ответило'; continue }
    if (!v.game) { why = 'пусто'; continue }
    try { h = JSON.parse(v.game) } catch (_) { h = null } if (!validHead(h)) { h = null; why = 'не читается: ' + v.game.slice(0, 120) }
  }
  if (!h) {
    const b = await loadBackup(); if (b) return fromBackup(b);
    if (why !== 'пусто') { LOG.add('load', why + ' — прогресс в этот раз не сохраняется'); return fresh(false) }   // хранилище молчит или сохранение битое — ничего не перезаписываем
    if (lsGet('tl_played') && (+lsGet('tl_empty') || 0) < 2) { lsSet('tl_empty', String((+lsGet('tl_empty') || 0) + 1));   // тут уже играли — пустое облако подозрительно; на третий раз подряд верим
      LOG.add('load', 'пусто, хотя на этом телефоне уже играли — прогресс в этот раз не сохраняется'); return fresh(false) }
    LOG.add('load', lsGet('tl_played') ? 'пусто третий раз подряд — начинаем заново' : 'пусто — новый игрок');
    return fresh(true);
  }
  lsSet('tl_empty', '0');
  let items = [];
  if (h.n) {
    let w = null; for (let k = 0; k < 3 && !w; k++) { if (k) await sleep(800); w = await gGet([...Array(h.n).keys()].map(i => 'game_' + i)) }
    if (!w) { const b = await loadBackup(); if (b) return fromBackup(b); LOG.add('load', 'вещи не загрузились — играем без сохранения'); return fresh(false) }
    items = parseItems([...Array(h.n).keys()].map(i => w['game_' + i]));
  }
  LOG.add('load', `участок №${h.pl.n} (${RAR[h.pl.r].name}), монет ${h.c}, вещей ${items.length}`);
  return { ...h, u: h.u || [], st: h.st || { f: 0, e: 0 }, items, fresh: false, ok: true };
}
/* слои нового участка: полосы материалов по глубине, свои у каждой редкости, плюс пещеры; ниже дна — 10 слоёв камня */
function genPlot(r, seed) {
  const R = mulberry(seed ^ 0x5bd1e995), L = RAR[r].layers, out = [];
  const PAL = {
    g: [[.06, 'Т'], [.22, 'ЗЗЗП'], [.5, 'ППЯГЗ'], [.75, 'ККПБ'], [1, 'ГБКК']],
    b: [[.04, 'Т'], [.14, 'ЗЗГ'], [.5, 'ГГГББП'], [.78, 'БККГ'], [1, 'ККГБ']],
    p: [[.03, 'Т'], [.1, 'ЗП'], [.32, 'ККБР'], [.6, 'ВРЯК'], [.85, 'ККВВР'], [1, 'ЯРВК']],
  }[r], CAVE = { g: .05, b: .08, p: .13 }[r];
  const pick = s => s[R() * s.length | 0];
  for (let z = 0; z < L; z++) {
    const band = (PAL.find(([f]) => z / L < f) || PAL[PAL.length - 1])[1], base = pick(band);
    const row = [0, 1, 2].map(() => [0, 1, 2].map(() => R() < .7 ? base : pick(band)));
    if (z === 0) row.forEach(rr => rr.fill('Т'));
    if (z > 3 && z < L - 2 && R() < CAVE) { const n = 1 + (R() < .4 ? 1 : 0); for (let k = 0; k < n; k++) row[1 + (R() * 2 | 0)][1 + (R() * 2 | 0)] = '.' }
    out.push(row);
  }
  for (let z = 0; z < 10; z++) out.push([0, 1, 2].map(() => ['К', 'К', 'К']));
  return out;
}
/* проба участка из конструктора (constructor.html → «Играть»): 3d.html?test берёт участок из памяти браузера;
   игра идёт как обычно, но ничего не сохраняет и не трогает настоящий прогресс */
const TEST = (() => { if (!new URLSearchParams(location.search).has('test')) return null;
  try { const c = JSON.parse(lsGet('tl_test_plot') || 'null'); return c && Array.isArray(c.layers) && c.layers.length ? c : null } catch (_) { return null } })();
const GAME = TEST ? { v: GAME_V, c: 0, p: 0, pl: { r: 'g', s: 1, n: 0, k: 't', custom: 1 }, d: null, u: [], st: { f: 0, e: 0 }, w: null, nx: null, items: [], fresh: false, ok: false, test: true }
  : await loadGame(); BOOT.step(40);
if (!GAME.tx || !(GAME.tx.until > 0)) { const now = Date.now(); GAME.tx = { t0: now, until: now + 30 * 864e5, L: [] } }   // налог на землю: срок — через месяц от первого запуска (магазин — src/19_shop.js)
const CUSTOM = TEST;                                           // участок, собранный руками: слои 5×5 (стенки и яма), вещи и черви — как задумано
const PLOT = CUSTOM ? CUSTOM.layers.concat(Array.from({ length: 10 }, () => null)) : GAME.pl.h ? window.PLOT3D : genPlot(GAME.pl.r, GAME.pl.s), TEX = window.TEX3D;
const N = 6, DIG = PLOT.length - 10, BOT = DIG + 10;   // ниже дна ямы — ещё 10 слоёв цельного камня, чтобы мир не обрывался            // сетка 6×6: две декоративные стенки сзади и сбоку, яма — передние 4×4; нижние 10 слоёв срезаны
const PIT0 = 2, PIT1 = 6, PC = (PIT0 + PIT1) / 2; // яма занимает x,z от 2 до 6
const ACT = []; for (let j = PIT0; j < PIT1; j++) for (let i = PIT0; i < PIT1; i++) ACT.push([i, j]);
const BH = 0.8165;                               // высота блока: кубы выглядят ровно как изометрические спрайты
/* лавка подземного торговца — ниша в правой декоративной стенке (ряд j=1): клетки i0..i1-1, слои z0..z1 (3 блока высотой, вход — 2.5 блока: сверху подзор) */
const SHOP = { i0: 2, i1: 6, j0: 0, j1: 1, z0: 2, z1: 4, revealed: false };   // во всю видимую стенку, 2 блока в глубину; сбоку открыто
SHOP.floor = -(SHOP.z1 + 1) * BH; SHOP.ceil = -SHOP.z0 * BH; SHOP.door = SHOP.floor + 2.5 * BH;   // door — верх входа (низ подзора)
const SALE = { x0: 4.25, x1: 5.6, z0: .15, z1: 1.85 };          // ковёр для продажи: что на нём лежит — в списке у торговца
const MERCH = { x: 3.75, z: 1.4, ry: .15 };                 // где сидит торговец: у самого края, чуть развёрнут к игроку
const inShop = (i, j, z) => j >= SHOP.j0 && j <= SHOP.j1 && i >= SHOP.i0 && i < SHOP.i1 && z >= SHOP.z0 && z <= SHOP.z1;
const PX1 = 64 / Math.SQRT2;                     // «пикселей стиля» на единицу мира (ромб верха = 64 px)
let PX = PX1;                                    // точек кадра на единицу мира (ставит resize)

/* ---------- Telegram ---------- */
const tg = window.Telegram && window.Telegram.WebApp;
if (tg) { try { tg.ready(); tg.expand(); tg.disableVerticalSwipes && tg.disableVerticalSwipes(); tg.setHeaderColor('#1b2a3a'); tg.setBackgroundColor('#1b2a3a'); tg.setBottomBarColor && tg.setBottomBarColor('#14202c') } catch (e) {} }
const haptic = k => { try { tg && tg.HapticFeedback && (k === 'warn' ? tg.HapticFeedback.notificationOccurred('warning') : tg.HapticFeedback.impactOccurred(k)) } catch (e) {} };

/* ---------- иконки ---------- */
function icon(rows, pal, host) { const c = document.createElement('canvas'); c.width = c.height = rows.length; const x = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, i) => { if (pal[ch]) { x.fillStyle = pal[ch]; x.fillRect(i, y, 1, 1) } })); if (host) host.appendChild(c); return c }
const MAPI = ["................", "................", ".kkkkkkkkkkkkkk.", ".kppppPPPPppppk.", ".kpggpPPPPpppbk.", ".kpggpPPPbpprpk.", ".kpppbPPbPprrpk.", ".kpppbPPPPpprpk.", ".kppbpPPPPppppk.", ".kpbppPPPPpgggk.", ".kbpppPPPPpgggk.", ".kppppPPPPppppk.", ".kkkkkkkkkkkkkk.", "................", "................", "................"];
icon(MAPI, { k: '#10141f', p: '#e7d7a4', P: '#c4ad74', g: '#5f9c4f', b: '#7a4836', r: '#c8423a' }, document.getElementById('mapbtn'));
const XI = ["................", ".kk..........kk.", ".kxk........kxk.", "..kxk......kxk..", "...kxk....kxk...", "....kxk..kxk....", ".....kxkkxk.....", "......kxxk......", "......kxxk......", ".....kxkkxk.....", "....kxk..kxk....", "...kxk....kxk...", "..kxk......kxk..", ".kxk........kxk.", ".kk..........kk.", "................"];

/* ---------- инструменты в кожаной сумке: телефон (пока неактивен), кирка, лом, перчатка, садовая лопатка ---------- */
const TOOLS = ['phone', 'pick', 'bar', 'glove', 'trowel', 'bag', null, null, null];
const TOOL_NAME = { phone: 'Телефон', pick: 'Кирка', bar: 'Лом', glove: 'Перчатка', trowel: 'Садовая лопатка', bag: 'Мешок' };
const toolBtns = [...document.querySelectorAll('.tool')];
let tool = null, bagOn = false;                            // bagOn — Кирью занят мешком
const iconFx = {};                                         // тряска и подъём 3D-иконок
for (const t of TOOLS) if (t) iconFx[t] = { shake: 0, lift: 0 };
function shakeTool(t) { if (iconFx[t]) iconFx[t].shake = .4; haptic('warn') }
function setTool(t) {
  if (t === 'bag') { bagToggle(); return }
  if (bagOn) { shakeTool(t); toast('Сначала сверну мешок', 0); return }
  if (t === 'phone') { openPhone(); return }
  tool = tool === t ? null : t; haptic('light');
  if (tool === 'trowel' && !setTool.tw) { setTool.tw = true; toast('Лопатка… ей рыхлят землю, где на стенке черви', 0) }
  toolBtns.forEach((b, k) => b.setAttribute('aria-pressed', TOOLS[k] && TOOLS[k] === tool ? 'true' : 'false'));
}
toolBtns.forEach((b, k) => { const t = TOOLS[k];
  if (!t) { b.disabled = true; b.setAttribute('aria-label', 'Пустой карман'); return }
  b.setAttribute('aria-label', TOOL_NAME[t]);
  b.addEventListener('click', () => setTool(t)) });
/* кожаная сумка рисуется по пикселям один раз (80×90, на экране вдвое крупнее): откинутый клапан, скатанная горловина
   с ремешком и пряжкой, строчка по краю, полукольцо сбоку и 3×3 кармашка — тёмная глубина и передняя стенка со строчкой */
function drawBag(cnv) {
  const x = cnv.getContext('2d'), W = cnv.width, H = cnv.height; x.clearRect(0, 0, W, H);
  const put = (px, py, c) => { x.fillStyle = c; x.fillRect(px, py, 1, 1) };
  const nz = (px, py) => { let h = Math.imul(px * 374761393 + py * 668265263, 1274126177); h ^= h >>> 15; return (h >>> 0) / 4294967296 };   // крапинки кожи
  const ins = (px, py, s) => { if (px < s.x || py < s.y || px >= s.x + s.w || py >= s.y + s.h) return false;
    const top = py < s.y + s.h / 2, r = top ? s.rt : s.rb; if (!r) return true;
    const cx = px < s.x + r ? s.x + r : px >= s.x + s.w - r ? s.x + s.w - r : null, cy = top ? (py < s.y + r ? s.y + r : null) : (py >= s.y + s.h - r ? s.y + s.h - r : null);
    return cx === null || cy === null || (px + .5 - cx) ** 2 + (py + .5 - cy) ** 2 <= r * r };
  const paint = (s, col, edge) => { for (let py = s.y; py < s.y + s.h; py++) for (let px = s.x; px < s.x + s.w; px++) if (ins(px, py, s)) {
    const e = !ins(px - 1, py, s) || !ins(px + 1, py, s) || !ins(px, py - 1, s) || !ins(px, py + 1, s); put(px, py, e && edge ? edge : col(px, py)) } };
  const OUT = '#2a1408', ST = '#e9c88c', BR = '#e3b24b', BRL = '#fff3bf', BRD = '#8a5f1a', STRAP = '#6e3d1d';
  const body = { x: 2, y: 12, w: 72, h: 75, rt: 3, rb: 7 }, flap = { x: 7, y: 2, w: 62, h: 14, rt: 6, rb: 0 };
  x.fillStyle = 'rgba(0,0,0,.34)';                               // тень сумки
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) if (!ins(px, py, body) && ins(px - 2, py - 3, body)) x.fillRect(px, py, 1, 1);
  paint(flap, (px, py) => py < 4 ? '#5d331b' : nz(px, py) < .07 ? '#3a1f0e' : '#4a2814', OUT);   // откинутый клапан позади
  for (let px = flap.x + 5; px < flap.x + flap.w - 5; px++) if ((px >> 1) % 2 === 0) put(px, 5, '#9c7748');
  paint(body, (px, py) => { const dy = py - body.y, l = px - body.x, r = body.x + body.w - 1 - px;   // корпус: свет слева сверху, тень справа и снизу
    if (dy <= 1) return '#cd9056'; if (dy === 2) return '#b4743f'; if (dy === 3) return '#9a5f33'; if (dy === 4) return '#5e3318';   // скатанный край горловины
    if (l === 1) return '#b4743f'; if (r <= 2) return '#7a4625';
    if (dy > body.h - 6) return '#6a3b1d'; if (dy > body.h - 11) return '#7d4826';
    if (px > 4 && px < 73 && py > 16 && py < 85) return '#9a5f33';   // вокруг ячеек кожа ровная, без крапинок
    const n = nz(px, py); return n < .05 ? '#87502a' : n < .085 ? '#ab6d3b' : '#9a5f33' }, OUT);
  for (let py = body.y + 8; py < body.y + body.h - 4; py++) if ((py >> 1) % 2 === 0) { put(body.x + 2, py, ST); put(body.x + body.w - 3, py, ST) }   // строчка по краю
  for (let px = body.x + 6; px < body.x + body.w - 6; px++) if ((px >> 1) % 2 === 0) put(px, body.y + body.h - 3, ST);
  for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) {      // простые ячейки: тёмное углубление без узоров — инструменты читаются сразу
    const x0 = 7 + 22 * q, y0 = 19 + 22 * r;
    paint({ x: x0, y: y0, w: 20, h: 20, rt: 2, rb: 2 }, (px, py) => py - y0 <= 1 ? '#22130a' : py - y0 >= 18 ? '#55361f' : '#3a2416', '#1c0f07');
  }
  paint({ x: 34, y: 4, w: 8, h: 13, rt: 0, rb: 0 }, (px, py) => px === 35 ? '#8e5530' : STRAP, OUT);   // ремешок от клапана
  for (let py = 6; py < 10; py += 2) put(38, py, '#c9a26a');
  paint({ x: 32, y: 9, w: 12, h: 8, rt: 1, rb: 1 }, (px, py) => py === 10 || px === 33 ? BRL : BR, BRD);   // пряжка
  for (let px = 34; px < 42; px++) for (let py = 11; py < 15; py++) put(px, py, py === 11 ? '#8e5530' : STRAP);
  put(37, 11, BRL); put(37, 12, BR); put(37, 13, BR); put(37, 14, BRD);   // язычок пряжки
  paint({ x: 72, y: 22, w: 4, h: 11, rt: 0, rb: 0 }, (px, py) => px === 72 ? '#8e5530' : STRAP, OUT);   // петля и полукольцо сбоку
  for (const [px, py, c] of [[76, 22, BR], [77, 23, BRL], [78, 24, BRL], [78, 25, BR], [78, 26, BR], [78, 27, BR], [78, 28, BR], [78, 29, BRD], [77, 30, BRD], [76, 31, BRD], [76, 23, BRD], [76, 30, BR]]) put(px, py, c);
  for (const [px, py] of [[73, 24], [73, 30]]) put(px, py, BR);
}

{ const c = document.querySelector('.pouch .bagbg'); if (c) drawBag(c) }

/* ---------- состояние раскопа ---------- */
const d = GAME.d && GAME.d.length === ACT.length ? GAME.d.map(v => Math.max(0, Math.min(v | 0, DIG))) : ACT.map(() => 0);   // сколько блоков уже выкопано в каждой клетке ямы
// план из редактора — 3×3: кольцо декора (индекс 0) + яма 2×2 (индексы 1..2).
// яму 4×4 собираем из него зеркально, ближняя к яме декоративная стенка берёт кольцо плана, дальняя — просто земля
const MIR = [1, 2, 2, 1];
const pm = v => v >= PIT0 ? MIR[v - PIT0] : 0;
const code = (i, j, z) => z >= DIG ? 'К' : inShop(i, j, z) ? '.' : (i === 0 || j === 0) ? '*' : CUSTOM ? (PLOT[z][j - 1] || [])[i - 1] || 'З' : PLOT[z][pm(j)][pm(i)];
function settle() { for (let a = 0; a < ACT.length; a++) while (d[a] < DIG && code(ACT[a][0], ACT[a][1], d[a]) === '.') d[a]++ }
settle();
const cur = () => Math.min(...d);
const isAct = (i, j) => ACT.findIndex(a => a[0] === i && a[1] === j);
const hash = (a, b, c) => { let h = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) % 3 };
const diggable = (a, z) => d[a] === z && z === cur() && z < DIG;
const floorY = a => -d[a] * BH;                  // верх самого верхнего блока в клетке ямы

/* ---------- рендер в низком разрешении, растянутый без сглаживания ---------- */
const stage = document.getElementById('stage'), cv = document.getElementById('cv'), bgc = document.getElementById('bg');
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: true });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const C30 = Math.cos(Math.PI / 6);
const VIEW = new THREE.Vector3(C30 * Math.SQRT1_2, 0.5, C30 * Math.SQRT1_2);   // 30° сверху, 45° вбок
const SCR_R = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);               // единичные векторы экрана в мире
const SCR_U = new THREE.Vector3(-0.5 * Math.SQRT1_2, C30, -0.5 * Math.SQRT1_2);
let W = 200, H = 300, SCALE = 2;
const VIEW_W = 300;                                          // столько «пикселей стиля» в ширину кадра
/* чёткость: кадр около 600 точек в ширину. Если телефон не тянет (меньше 26 кадров/с две проверки подряд) — сам становится грубее:
   low 1 — точка на одну экранную крупнее, low 2 — как было раньше (300). Запоминается на неделю */
const GFX = { want: 600, low: 0, n: 0, t: 0, bad: 0 };
try { const g = JSON.parse(localStorage.getItem('gfx') || 'null'); if (g && Date.now() - g.t < 7 * 864e5) GFX.low = Math.max(0, Math.min(2, g.low | 0)) } catch (_) { }
function gfxWatch(raw) {                                       // каждый кадр: raw — мс с прошлого
  if (GFX.low > 1 || raw > 250 || document.hidden) { GFX.n = GFX.t = 0; return }   // вкладку прятали — не считаем
  GFX.n++; GFX.t += raw; if (GFX.t < 4000) return;
  const fps = GFX.n * 1000 / GFX.t; GFX.n = GFX.t = 0; GFX.bad = fps < 26 ? GFX.bad + 1 : 0;
  if (GFX.bad < 2) return;
  GFX.bad = 0; GFX.low++; try { localStorage.setItem('gfx', JSON.stringify({ low: GFX.low, t: Date.now() })) } catch (_) { }
  resize();
}
function resize() {
  const r = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1, sc = r.width / VIEW_W, bs = sc >= 2 ? Math.floor(sc) : Math.max(1, sc);   // bs — экранных пикселей на «пиксель стиля»: яма 4×4 целиком и немного запаса
  const st = Math.max(1, Math.round(r.width * dpr / GFX.want)) + (GFX.low === 1 ? 1 : 0);
  SCALE = GFX.low > 1 ? bs : Math.min(bs, st / dpr);         // чёткий кадр: точка игры — целое число точек экрана, ширина около 600
  W = Math.ceil(r.width / SCALE / 2) * 2; H = Math.ceil(r.height / SCALE / 2) * 2;   // чётные: центр кадра — между пикселями, края текселей не ложатся на центры пикселей (иначе мерцают)
  PX = PX1 * bs / SCALE; camSX = camSY = null;
  renderer.setSize(W, H, false);
  for (const c of [cv, bgc]) { c.style.width = W * SCALE + 'px'; c.style.height = H * SCALE + 'px' }
  cam.left = -W / 2 / PX; cam.right = W / 2 / PX; cam.top = H / 2 / PX; cam.bottom = -H / 2 / PX; cam.updateProjectionMatrix();
  makeBg(); idRT.setSize(W, H); olMat.uniforms.px.value.set(1 / W, 1 / H);
}
function makeBg() {                                          // город вдали — крупными пикселями, как раньше
  const k = PX / PX1, W = Math.ceil(cv.width / k), H = Math.ceil(cv.height / k); bgc.width = W; bgc.height = H; const x = bgc.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b4a78'); g.addColorStop(.6, '#4f8ea0'); g.addColorStop(1, '#7cc0b6');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const rows = [['#3d7891', '#9fe0d6', .10, .30], ['#2f6278', '#c8f0e0', .07, .42], ['#24506a', '#f7e7a6', .05, .56]];
  rows.forEach(([col, win, p, base], L) => { let xx = -6; const seed = L * 997;
    while (xx < W) { const r1 = ((Math.sin(xx * 12.9898 + seed) * 43758.5453) % 1 + 1) % 1, r2 = ((Math.sin(xx * 78.233 + seed) * 12345.678) % 1 + 1) % 1;
      const w = 10 + Math.floor(r1 * 20), h = Math.floor(H * (base + r2 * .25)); const y = H - h;
      x.fillStyle = col; x.fillRect(xx, y, w, h); x.fillStyle = win;
      for (let wy = y + 3; wy < H - 2; wy += 4) for (let wx = xx + 2; wx < xx + w - 2; wx += 3) { const q = ((Math.sin(wx * 3.1 + wy * 7.7 + seed) * 9999) % 1 + 1) % 1; if (q < p) x.fillRect(wx, wy, 1, 2) }
      xx += w + 1 } });
}
/* камера следует за персонажем и двигается только на целые пиксели — иначе пиксельные текстуры «дрожат» */
const camF = new THREE.Vector3(PC, 0, PC);                   // точка, за которой следит камера (сглаженная)
let camO = 0, camSX = null, camSY = null;                    // сдвиг камеры вбок по экрану; на каком целом пикселе стоит камера
function placeCam(dt) {
  const k = 1 - Math.exp(-dt * 4);                           // по горизонтали камера стоит на центре ямы, по глубине плавно идёт за персонажем
  const cs = (CH.x - CH.z) * Math.SQRT1_2, half = Math.max(.5, W / 2 / PX - 2), o = Math.abs(cs) > half ? cs - Math.sign(cs) * half : 0;   // ушёл к краю кадра — камера сдвигается вбок
  camO += (o - camO) * k; camF.x = PC + camO * Math.SQRT1_2; camF.z = PC - camO * Math.SQRT1_2; camF.y += (CH.y + .3 - camF.y) * k;
  const fx = camF.dot(SCR_R) * PX, fy = camF.dot(SCR_U) * PX;   // переходим на соседний пиксель только с запасом — иначе на границе картинка дёргается туда-сюда на пиксель
  if (camSX === null || Math.abs(fx - camSX) > .75) camSX = Math.round(fx); if (camSY === null || Math.abs(fy - camSY) > .75) camSY = Math.round(fy);
  const sx = camSX, sy = camSY;
  const t = SCR_R.clone().multiplyScalar(sx / PX).addScaledVector(SCR_U, sy / PX);
  cam.position.copy(t).addScaledVector(VIEW, 60); cam.lookAt(t);
}

/* ---------- блоки: кубы с гранями из ваших тайлов ---------- */
/* свет: солнце почти сверху (чуть со стороны задней стенки) даёт настоящие тени, мягкий свет спереди — объём мусору.
   у блоков яркость каждой грани заранее выровнена, чтобы нарисованные тайлы выглядели как раньше,
   а темнело только то, что попало в тень */
const SUN_DIR = new THREE.Vector3(-.3, 1, -.42).normalize(), FILL_DIR = new THREE.Vector3(.19, .875, .45).normalize();
const AMB = .4, SUN = .72, FILL = .26;
const FACE_K = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(a => { const n = new THREE.Vector3(...a);
  return 1 / (AMB + SUN * Math.max(0, n.dot(SUN_DIR)) + FILL * Math.max(0, n.dot(FILL_DIR))) });
/* все тайлы блоков — в одном атласе: тогда весь слой земли рисуется одной командой видеокарте */
const ATL_T = 32, ATL_C = 8, TKEYS = Object.keys(TEX), ATL_R = Math.ceil(TKEYS.length * 3 / ATL_C);
const atlC = document.createElement('canvas'); atlC.width = ATL_C * ATL_T; atlC.height = ATL_R * ATL_T;
const atlas = new THREE.CanvasTexture(atlC); atlas.magFilter = atlas.minFilter = THREE.NearestFilter; atlas.generateMipmaps = false; atlas.colorSpace = THREE.SRGBColorSpace;
const TILE = {};                                             // ключ блока -> номера тайлов [бок R, бок L, верх T]
TKEYS.forEach((k, n) => { TILE[k] = [n * 3, n * 3 + 1, n * 3 + 2];
  TEX[k].forEach((src, q) => { const im = new Image(), t = n * 3 + q;
    im.onload = () => { atlC.getContext('2d').drawImage(im, (t % ATL_C) * ATL_T, (t / ATL_C | 0) * ATL_T, ATL_T, ATL_T); atlas.needsUpdate = true }; im.src = src }) });
// подсветка блоков, которые можно копать: атрибут hl у вершин + общий пульс
const pulseU = { value: 0 };
const chunkMat = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });
chunkMat.onBeforeCompile = sh => { sh.uniforms.uPulse = pulseU;
  sh.vertexShader = 'attribute float hl;\nvarying float vHl;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHl = hl;');
  sh.fragmentShader = 'uniform float uPulse;\nvarying float vHl;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 + vHl * uPulse;') };
const matKey = (i, j, z) => { const c = code(i, j, z); return c === '*' || c === 'З' ? ['З', 'З1', 'З2'][hash(i, j, z)] : c };
const boxGeo = new THREE.BoxGeometry(1, BH, 1);
// камера смотрит с +x +y +z, поэтому у блока бывают видны только три грани: +x (бок R), +y (верх T), +z (бок L)
const FT = [[0, 0], [2, 2], [4, 1]].map(([f, tx]) => { const g = boxGeo.groups[f], ix = Array.from(boxGeo.index.array.slice(g.start, g.start + g.count)), v0 = Math.min(...ix);
  return { f, tx, pos: Array.from(boxGeo.attributes.position.array.slice(v0 * 3, v0 * 3 + 12)), uv: Array.from(boxGeo.attributes.uv.array.slice(v0 * 2, v0 * 2 + 8)), nrm: Array.from(boxGeo.attributes.normal.array.slice(v0 * 3, v0 * 3 + 12)), idx: ix.map(x => x - v0) } });
const blocks = new Map();                                   // "i,j,z" -> {k, body}
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -24, 0) });
world.broadphase = new CANNON.SAPBroadphase(world); world.allowSleep = true;
world.solver.iterations = 15;
world.defaultContactMaterial.friction = .4; world.defaultContactMaterial.restitution = 0;   // без отскоков
const G_BLOCK = 1, G_TRASH = 2, G_CHAR = 4;
/* с чем сталкивается предмет: всегда с землёй; с Кирью — если не «призрак» (упал прямо на него); с другими вещами — если не застрял в них при появлении.
   Раньше вещи друг с другом не сталкивались вовсе: поставленная на кучу проваливалась сквозь соседей */
const tMask = t => G_BLOCK | (t.ghost ? 0 : G_CHAR) | (t.sep ? 0 : G_TRASH);
function trashOverlap(t) {                                     // с какой вещью пересекается предмет (по коробкам, с небольшим допуском); null — ни с какой
  const a = t.body; a.updateAABB(); const m = .02;
  for (const o of trash) { if (o === t || !o.body || o.held || o.inBag || o.kz || !o.active) continue; const b = o.body; b.updateAABB();
    if (a.aabb.lowerBound.x + m < b.aabb.upperBound.x && a.aabb.upperBound.x - m > b.aabb.lowerBound.x && a.aabb.lowerBound.y + m < b.aabb.upperBound.y && a.aabb.upperBound.y - m > b.aabb.lowerBound.y
      && a.aabb.lowerBound.z + m < b.aabb.upperBound.z && a.aabb.upperBound.z - m > b.aabb.lowerBound.z) return o }
  return null;
}
function wakeNear(t) { const p = t.body.position; for (const o of trash) if (o.body && o !== t && Math.abs(o.body.position.x - p.x) < 1.5 && Math.abs(o.body.position.z - p.z) < 1.5) o.body.wakeUp() }
function sepStep(t, dt) {                                      // застрявшие друг в друге вещи понемногу раздвигаем вбок; через 2 с — включаем столкновения как есть
  const o = trashOverlap(t); t.sepT = (t.sepT || 0) + dt;
  if (!o || t.sepT > 2) { t.sep = false; t.sepT = 0; t.body.collisionFilterMask = tMask(t); t.body.wakeUp(); return }
  const a = t.body.position, b = o.body.position; let dx = a.x - b.x, dz = a.z - b.z, l = Math.hypot(dx, dz); if (l < 1e-3) { dx = Math.random() - .5; dz = Math.random() - .5; l = Math.hypot(dx, dz) }
  a.x += dx / l * .6 * dt; a.z += dz / l * .6 * dt; t.body.wakeUp();
}
function sepCheck(t) { t.sep = !!trashOverlap(t); t.sepT = 0; if (t.body) t.body.collisionFilterMask = tMask(t) }   // появился внутри другой вещи — пока не разойдутся, проходит сквозь
const blockShape = new CANNON.Box(new CANNON.Vec3(.5, BH / 2, .5));
for (let z = 0; z <= BOT; z++) for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (code(i, j, z) !== '.') blocks.set(i + ',' + j + ',' + z, { k: matKey(i, j, z), body: null });
for (let z = SHOP.z0; z <= SHOP.z1; z++) for (let i = SHOP.i0; i < SHOP.i1; i++) blocks.set(i + ',-1,' + z, { k: ['З', 'З1', 'З2'][hash(i, -1, z)], body: null });   // задняя стенка выемки
for (let a = 0; a < ACT.length; a++) for (let z = 0; z < d[a]; z++) blocks.delete(ACT[a][0] + ',' + ACT[a][1] + ',' + z);   // уже выкопанное из сохранения
const hasB = (i, j, z) => blocks.has(i + ',' + j + ',' + z);
// физика нужна только верхним блокам ямы (на них лежит мусор); глубже тела добавляются по мере раскопок
function ensureBodies() {
  let lo = Infinity, hi = -1; for (let a = 0; a < ACT.length; a++) { lo = Math.min(lo, d[a]); hi = Math.max(hi, d[a]) }
  for (let a = 0; a < ACT.length; a++) { const [i, j] = ACT[a];
    for (let z = lo; z <= Math.min(DIG, hi + 2); z++) { const b = blocks.get(i + ',' + j + ',' + z); if (!b || b.body) continue;
      b.body = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, shape: blockShape, position: new CANNON.Vec3(i + .5, -(z + .5) * BH, j + .5), collisionFilterGroup: G_BLOCK, collisionFilterMask: G_TRASH });
      world.addBody(b.body) } }
}
/* слой земли = один меш из видимых граней. Перестраивается, только когда в нём или над ним выкопали блок */
const chunks = [];                                          // z -> {mesh, faces, hlKey}
function buildChunk(z) {
  let ch = chunks[z]; if (ch) { scene.remove(ch.mesh); ch.mesh.geometry.dispose() }
  const pos = [], nrm = [], uv = [], idx = [], faces = [];
  for (let i = 0; i < N; i++) for (let j = -1; j < N; j++) { const b = blocks.get(i + ',' + j + ',' + z); if (!b) continue;
    const open = [!hasB(i + 1, j, z) || i === N - 1, z === 0 || !hasB(i, j, z - 1), !hasB(i, j + 1, z) || j === N - 1];
    FT.forEach((ft, q) => { if (!open[q]) return;
      const v0 = pos.length / 3, t = TILE[b.k][ft.tx], tu = (t % ATL_C) * ATL_T, tv = (t / ATL_C | 0) * ATL_T;
      for (let v = 0; v < 4; v++) {
        pos.push(ft.pos[v * 3] + i + .5, ft.pos[v * 3 + 1] - (z + .5) * BH, ft.pos[v * 3 + 2] + j + .5); nrm.push(ft.nrm[v * 3], ft.nrm[v * 3 + 1], ft.nrm[v * 3 + 2]);
        uv.push((tu + .01 + ft.uv[v * 2] * (ATL_T - .02)) / atlC.width, 1 - (tv + .01 + (1 - ft.uv[v * 2 + 1]) * (ATL_T - .02)) / atlC.height) }
      for (const x of ft.idx) idx.push(v0 + x);
      faces.push({ i, j, z, f: ft.f, key: i + ',' + j + ',' + z, p: ft.pos }) }) }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  g.setAttribute('hl', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1)); g.setIndex(idx); g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, chunkMat); mesh.userData.chunk = z; mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.visible = faces.length > 0;
  scene.add(mesh); chunks[z] = { mesh, faces, hlKey: '' }; return chunks[z];
}
let lightDirty = true;
const chunkDirty = new Set();
function removeBlock(i, j, z) { const b = blocks.get(i + ',' + j + ',' + z); if (!b) return; lightDirty = true; if (b.body) world.removeBody(b.body); blocks.delete(i + ',' + j + ',' + z);
  chunkDirty.add(z); if (z + 1 <= BOT) chunkDirty.add(z + 1); decoGone(i, j, z) }
// невидимые стенки по краю ямы от неба до дна: мусор не вылетит из участка
{ const top = 3, bot = -(DIG + 1) * BH, hw = (PIT1 - PIT0) / 2 + 1;
  const wall = (x0, x1, y0, y1, z0, z1) => world.addBody(new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)),
    position: new CANNON.Vec3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), collisionFilterGroup: G_BLOCK, collisionFilterMask: G_TRASH }));
  wall(PIT0 - .45, PIT0, bot, top, PC - hw, PC + hw); wall(PIT1, PIT1 + 1, bot, top, PC - hw, PC + hw); wall(PC - hw, PC + hw, bot, top, PIT1, PIT1 + 1);
  // сторона лавки: правая стенка — до её верха (сверху кран ставит груз); вход в лавку открыт от пола до подзора
  const X0 = SHOP.i0, X1 = SHOP.i1;
  wall(PC - hw, X0, bot, 0, PIT0 - 1, PIT0); wall(X1, PC + hw, bot, 0, PIT0 - 1, PIT0);
  wall(X0, X1, SHOP.door, 0, PIT0 - 1, PIT0); wall(X0, X1, bot, SHOP.floor, PIT0 - 1, PIT0);
  // сама лавка для вещей: пол, задняя стенка, бока, потолок (у блоков стенки своих тел нет)
  wall(X0, X1, SHOP.floor - .4, SHOP.floor, -.3, PIT0 - 1); wall(X0, X1, SHOP.floor, SHOP.ceil, -.3, 0);
  wall(X0 - .3, X0, SHOP.floor, SHOP.ceil, -.3, PIT0); wall(X1, X1 + .3, SHOP.floor, SHOP.ceil, -.3, PIT0); wall(X0, X1, SHOP.ceil, SHOP.ceil + .3, -.3, PIT0 - 1) }

/* ---------- свет только для мусора (блоки уже нарисованы с тенью) ---------- */
scene.add(new THREE.AmbientLight(0xffffff, AMB * Math.PI));
const fill = new THREE.DirectionalLight(0xffffff, FILL * Math.PI); fill.position.copy(FILL_DIR); scene.add(fill);
const sun = new THREE.DirectionalLight(0xffffff, SUN * Math.PI); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);                         // «пиксели» тени — под чёткий кадр
Object.assign(sun.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 1, far: 45 }); sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -.002; sun.shadow.normalBias = .02;
scene.add(sun, sun.target);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.BasicShadowMap; renderer.shadowMap.autoUpdate = false;

/* ---------- общие кирпичики для украшений: хеш, склейка квадратов, шейдер шевеления ---------- */
const hr = (a, b, c, d = 0) => { let h = Math.imul(a + 1013, 73856093) ^ Math.imul(b + 2027, 19349663) ^ Math.imul(c + 3037, 83492791) ^ Math.imul(d + 4099, 668265263);
  h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 };
const timeU = { value: 0 }, clipU = { value: -1e9 };            // время для шевеления; ниже clipU — чёрная толща под миром, там украшения прячем
function geoB(ex) { const b = { pos: [], col: [], idx: [], ex: {} }; for (const k in ex) b.ex[k] = { n: ex[k].length, d: ex[k], a: [] }; return b }
function bV(b, p, c, ex) { b.pos.push(p.x, p.y, p.z); b.col.push(c.r, c.g, c.b); for (const k in b.ex) b.ex[k].a.push(...((ex && ex[k]) || b.ex[k].d)); return b.pos.length / 3 - 1 }
function bQuad(b, p, c, ex) { const v = p.map(q => bV(b, q, c, ex)); b.idx.push(v[0], v[1], v[2], v[0], v[2], v[3]) }
const quadPts = (C, U, hU, V, hV) => [C.clone().addScaledVector(U, -hU).addScaledVector(V, -hV), C.clone().addScaledVector(U, hU).addScaledVector(V, -hV), C.clone().addScaledVector(U, hU).addScaledVector(V, hV), C.clone().addScaledVector(U, -hU).addScaledVector(V, hV)];
function bBox(b, F, P, hu, hv, hn, c, ex) {                     // брусок на грани блока: только стороны, которые видит камера
  const { n, u, v } = F;
  bQuad(b, quadPts(P.clone().addScaledVector(n, hn), u, hu, v, hv), c, ex);
  bQuad(b, quadPts(P.clone().addScaledVector(v, hv), n, hn, u, hu), c.clone().multiplyScalar(1.18), ex);
  if (u.dot(VIEW) >= 0) bQuad(b, quadPts(P.clone().addScaledVector(u, hu), v, hv, n, hn), c.clone().multiplyScalar(.74), ex);
  else bQuad(b, quadPts(P.clone().addScaledVector(u, -hu), n, hn, v, hv), c.clone().multiplyScalar(.74), ex);
}
function bGeo(b) { const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  for (const k in b.ex) g.setAttribute(k, new THREE.Float32BufferAttribute(b.ex[k].a, b.ex[k].n));
  g.setIndex(b.idx); g.computeBoundingSphere(); return g }
/* материал украшений: цвет уже в вершинах (свет учтён), лишайник мерцает, черви шевелятся, под мир ничего не вылезает */
function decoMat(kind) {                                        // 'moss' | 'lich' | 'glow' (ореол лишайника) | 'worm' | 'item' (черви в банке)
  const worm = kind === 'worm' || kind === 'item', m = new THREE.MeshBasicMaterial({ vertexColors: true, side: worm ? THREE.DoubleSide : THREE.FrontSide });
  if (kind === 'glow') Object.assign(m, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  m.onBeforeCompile = sh => {
    sh.uniforms.uT = timeU; sh.uniforms.uMinY = clipU;
    let head = 'uniform float uT;\nvarying float vWY;\nvarying float vK;\n', bv = 'vK = 1.0;\n', pv = 'vWY = (modelMatrix * vec4(transformed, 1.0)).y;\n';
    if (!worm) { head += 'attribute float al;\n'; pv += 'if (al < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n' }
    if (kind === 'lich' || kind === 'glow') { head += 'attribute float gw;\nattribute float ph;\n'; bv += 'vK = 1.0 + gw * 0.12 * sin(uT * 1.2 + ph * 6.2832);\n' }
    if (worm) { head += 'attribute vec4 wa;\nattribute vec3 wd;\nattribute vec3 we;\n';
      bv += 'float wp = uT * wa.w + wa.y;\ntransformed += (wd * sin(wp - wa.x * 4.0) + we * 0.6 * cos(wp * 0.73 + 1.3 - wa.x * 3.0)) * wa.z * wa.x;\n' }
    sh.vertexShader = head + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + bv).replace('#include <project_vertex>', '#include <project_vertex>\n' + pv);
    sh.fragmentShader = 'uniform float uMinY;\nvarying float vWY;\nvarying float vK;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + (kind !== 'item' ? 'if (vWY < uMinY) discard;\n' : '') + 'diffuseColor.rgb *= vK;');
  };
  m.customProgramCacheKey = () => 'deco-' + kind;
  return m;
}
/* червяк: изогнутая трубка из колец — растёт из основания и свисает; шевелится в шейдере (атрибуты wa/wd/we) */
const PINK = new THREE.Color(0xe58ca0), PINK_D = new THREE.Color(0xb65a72), PINK_L = new THREE.Color(0xf6bac6);
function addWorm(b, P0, out, down, len, ph, amp, spd, w0 = .012) {
  const S = 5, pts = [], A = new THREE.Vector3().crossVectors(out, down).normalize();
  for (let s = 0; s <= S; s++) { const u = s / S; pts.push(P0.clone().addScaledVector(out, len * u * (1 - .3 * u)).addScaledVector(down, len * .6 * u * u)) }
  const ring = pts.map((P, s) => { const u = s / S, T = pts[Math.min(S, s + 1)].clone().sub(pts[Math.max(0, s - 1)]).normalize(), B = new THREE.Vector3().crossVectors(T, A).normalize(), r = w0 * (1 - .45 * u);
    return { c: [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => P.clone().addScaledVector(A, x * r).addScaledVector(B, y * r)), col: u > .22 && u < .42 ? PINK_D : u > .85 ? PINK_L : PINK,
      ex: { wa: [u, ph, amp, spd], wd: [A.x, A.y, A.z], we: [B.x, B.y, B.z] } } });
  for (let s = 0; s < S; s++) for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4, sh = k === 2 ? .68 : k === 0 ? 1.08 : .86, r0 = ring[s], r1 = ring[s + 1];
    const v = [bV(b, r0.c[k], r0.col.clone().multiplyScalar(sh), r0.ex), bV(b, r0.c[k2], r0.col.clone().multiplyScalar(sh), r0.ex), bV(b, r1.c[k2], r1.col.clone().multiplyScalar(sh), r1.ex), bV(b, r1.c[k], r1.col.clone().multiplyScalar(sh), r1.ex)];
    b.idx.push(v[0], v[1], v[2], v[0], v[2], v[3]) }
  const t = ring[S], v = t.c.map(p => bV(b, p, PINK_L, t.ex)); b.idx.push(v[0], v[1], v[2], v[0], v[2], v[3]);
}

/* ---------- мусор ---------- */
const M = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
const GREY = new THREE.MeshLambertMaterial({ color: 0x8a8f96, flatShading: true });
function part(g, geo, mat, x, y, z, ry = 0, rx = 0, rz = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m }
const QZ90 = new CANNON.Quaternion().setFromEuler(0, 0, Math.PI / 2);   // цилиндр физики по оси X
const RUST = [0x8a4b2a, 0xa35a2c, 0x6e3a22];
function pipeMesh(g, len, seed) {                            // синеватая труба с пятнами ржавчины, лежит вдоль X
  const steel = M(0x5f7f9e), inner = M(0x24303c), r = .075;
  part(g, new THREE.CylinderGeometry(r, r, len, 10, 1, true), steel, 0, r, 0, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) part(g, new THREE.RingGeometry(r * .55, r, 10), inner, s * len / 2, r, 0, s * Math.PI / 2);
  part(g, new THREE.CylinderGeometry(r * .56, r * .56, len - .002, 10, 1, true), new THREE.MeshLambertMaterial({ color: 0x1b232d, side: THREE.BackSide }), 0, r, 0, 0, 0, Math.PI / 2);   // тёмная внутренность трубы
  let q = seed;
  for (let k = 0; k < Math.round(len * 5); k++) { q = (q * 9301 + 49297) % 233280; const t = q / 233280;
    const w = .05 + (k % 3) * .03;
    part(g, new THREE.CylinderGeometry(r * 1.02, r * 1.02, w, 10, 1, true, t * 6.28, 1.6 + (k % 2)), M(RUST[k % 3]), -len / 2 + .06 + (len - .12) * ((k * .37 + t) % 1), r, 0, 0, 0, Math.PI / 2) }
}
// труба для физики — цепочка шариков вдоль оси X: шар со всем остальным сталкивается очень дёшево, а катится как цилиндр
const rod = len => { const n = Math.max(3, Math.ceil(len / .2) + 1); return Array.from({ length: n }, (_, k) => [new CANNON.Sphere(.075), [-len / 2 + .075 + k * (len - .15) / (n - 1), .075, 0]]) };
function tinCan(g, full) {                                     // консервная банка: закатки, выцветшая этикетка, крышка отогнута вверх рваным краем
  const r = .105, h = .15, tin = M(0xaab3ba), rib = M(0x7d868e), lid = M(0xc9d1d7);
  part(g, new THREE.CylinderGeometry(r, r, h, 12, 1, true), tin, 0, h / 2, 0);
  const inn = new THREE.CylinderGeometry(r - .006, r - .006, h - .004, 12, 1, true); inn.scale(-1, 1, 1);
  part(g, inn, M(0x3a3632), 0, h / 2 + .002, 0);
  part(g, new THREE.CylinderGeometry(r, r, .008, 12), tin, 0, .004, 0);
  part(g, new THREE.CylinderGeometry(r + .003, r + .003, .074, 12, 1, true), M(0xb1532f), 0, .072, 0);
  part(g, new THREE.CylinderGeometry(r + .004, r + .004, .016, 12, 1, true), M(0xe0cd96), 0, .072, 0);
  for (const y of [.012, h - .006]) part(g, new THREE.TorusGeometry(r + .001, .007, 4, 12), rib, 0, y, 0, 0, Math.PI / 2);
  const hinge = new THREE.Group(); hinge.position.set(0, h, -r + .012); hinge.rotation.x = -1.95; g.add(hinge);   // крышка на «петле» у дальнего края
  part(hinge, new THREE.CylinderGeometry(r - .01, r - .01, .006, 12), lid, 0, 0, r - .012);
  for (let k = 0; k < 6; k++) { const a = Math.PI * (.18 + .64 * k / 5); part(hinge, new THREE.BoxGeometry(.026, .006, .024), lid, Math.cos(a) * (r - .01), 0, (r - .012) + Math.sin(a) * (r - .006), a + (k % 2 ? .4 : -.3)) }
  if (!full) { part(g, new THREE.CylinderGeometry(r - .008, r - .008, .004, 12), M(0x26231f), 0, .012, 0); return }
  part(g, new THREE.CylinderGeometry(r - .007, r - .009, .03, 12), M(0x3a2415), 0, h - .022, 0);   // земля доверху
  for (let k = 0; k < 5; k++) part(g, new THREE.BoxGeometry(.03, .022, .03), M(k % 2 ? 0x4a2e1a : 0x2e1c10), Math.cos(k * 2.4) * .055, h - .004, Math.sin(k * 2.4) * .055, k);
  const b = geoB({ wa: [0, 0, 0, 0], wd: [0, 0, 0], we: [0, 0, 0] });
  for (let k = 0; k < 5; k++) { const a = k * 2.4 + .5, o = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    addWorm(b, new THREE.Vector3(o.x * .045, h - .008, o.z * .045), new THREE.Vector3(0, 1, 0).addScaledVector(o, .5).normalize(), o, .08 + (k % 3) * .02, k * 1.7, .018, 4 + k * .7, .011) }
  g.add(new THREE.Mesh(bGeo(b), decoMat('item')));             // черви свешиваются через край и шевелятся
}
/* ---------- новый мусор: бутылки, пакет молока, огромная шина, скелет ---------- */
const ZR = Math.PI / 2, TAU = Math.PI * 2;                     // ZR — поворот на бок: ось предмета вдоль X
const lathe = (prof, seg, a = 0, len = TAU) => new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), seg, a, len);
/* бутылки большие — длиной почти в клетку: стоя достали бы Кирью до предплечья. Внутри группы b бутылка стоит (дно в 0), сама группа лежит вдоль X */
function bottleBase(g, L, R) { const b = new THREE.Group(); b.position.set(-L / 2, R, 0); b.rotation.z = -ZR; g.add(b); return b }
function beerCan(g) {                                         // высокая пивная банка размером с банку кофе: серебристо-белая спереди, красная сзади, красные пояса, без надписей и марки
  const wh = M(0xeceef0), red = M(0xe0262c), redD = M(0xb3161d), alu = M(0xb9c0c8), dk = M(0x5b636c), R = .105, H = .36;
  part(g, new THREE.CylinderGeometry(R, R, H - .04, 14), [wh, alu, alu], 0, .02 + (H - .04) / 2, 0);
  part(g, new THREE.CylinderGeometry(R + .003, R + .003, H - .05, 14, 1, true, Math.PI * .55, Math.PI * .9), red, 0, .025 + (H - .05) / 2, 0);   // красная спинка
  part(g, new THREE.CylinderGeometry(R + .005, R + .005, .045, 14, 1, true), red, 0, .06, 0);            // красный пояс внизу
  part(g, new THREE.CylinderGeometry(R + .006, R + .006, .012, 14, 1, true), redD, 0, .088, 0);
  part(g, new THREE.CylinderGeometry(R + .005, R + .005, .03, 14, 1, true), red, 0, H - .07, 0);         // и под горлышком
  part(g, new THREE.CylinderGeometry(R * .9, R, .02, 14), alu, 0, .01, 0);                               // донышко
  part(g, new THREE.CylinderGeometry(R * .86, R, .03, 14), alu, 0, H - .025, 0);                         // скос к крышке
  part(g, new THREE.CylinderGeometry(R * .88, R * .88, .012, 14), alu, 0, H - .004, 0);                  // крышка с ободком
  part(g, new THREE.BoxGeometry(.05, .006, .03), dk, .02, H + .004, 0);                                  // ключ-открывашка
  part(g, new THREE.BoxGeometry(.03, .006, .02), M(0x2a2e33), -.03, H + .002, 0);                        // дырочка
}
function glassBottle(g) {                                      // светло-зелёная стеклянная бутылка: бумажная этикетка, длинное горлышко, блики
  const gl = M(0x96e2a2), gd = M(0x5fb672), hl = M(0xf0fff2), lab = M(0xf3e5b6), labR = M(0xd2483a), dk = M(0x1c3a25), L = .98, R = .125, b = bottleBase(g, L, R), hy = R + Math.sqrt(R * R - .0025) + .005;
  part(b, lathe([[0, 0], [R * .88, 0], [R, .03], [R, .53], [R * .95, .59], [R * .76, .65], [R * .52, .7], [R * .4, .745], [R * .37, .9], [R * .48, .91], [R * .48, .955], [R * .3, .965], [0, .965]], 12), gl, 0, 0, 0);
  part(b, new THREE.CylinderGeometry(R + .004, R + .004, .2, 12, 1, true), lab, 0, .3, 0);        // этикетка
  part(b, new THREE.CylinderGeometry(R + .007, R + .007, .04, 12, 1, true), labR, 0, .3, 0);      // красная полоса на этикетке
  part(b, new THREE.CylinderGeometry(R * .5, R * .5, .045, 10, 1, true), gd, 0, .932, 0);         // венчик горлышка потемнее
  part(b, new THREE.CylinderGeometry(R * .3, R * .3, .014, 8), dk, 0, .966, 0);                   // тёмная дырочка горлышка
  part(b, new THREE.CylinderGeometry(R * .93, R * .93, .02, 12), gd, 0, .011, 0);                 // толстое донышко
  part(g, new THREE.BoxGeometry(.17, .014, .03), hl, -.385, hy, .05);                             // блики сверху на боку и на горлышке
  part(g, new THREE.BoxGeometry(.1, .014, .026), hl, -.025, hy, .05);
  part(g, new THREE.BoxGeometry(.12, .012, .02), hl, .33, R + R * .37 + .004, .01);
}
function milkCarton(g) {                                       // картонный пакет молока: белый, синяя полоса, двускатный верх с гребнем
  const wh = M(0xe9e5da), bl = M(0x4f86c6), bl2 = M(0x2e5f9e), w = .13, h = .22;
  part(g, new THREE.BoxGeometry(w, h, w), wh, 0, h / 2, 0);
  part(g, new THREE.BoxGeometry(w + .004, .08, w + .004), bl, 0, .07, 0);
  part(g, new THREE.BoxGeometry(w + .006, .014, w + .006), bl2, 0, .115, 0);
  for (const s of [-1, 1]) part(g, new THREE.BoxGeometry(w, .01, .087), wh, 0, h + .0285, s * .0325, 0, s * .72);   // скаты
  part(g, new THREE.BoxGeometry(w, .028, .012), wh, 0, h + .07, 0);                            // гребень
  part(g, new THREE.BoxGeometry(.04, .04, .004), bl, w * .22, .165, w / 2 + .003);              // кружок на боку
}
/* огромная шина с тракторным протектором «ёлочкой»; лежит плашмя на 2×2 клетки. Лом рубит её пополам, половинки — ещё пополам.
   Кусок шины — дуга от угла a0 до a1 (угол a — точка (cos a, sin a) в плоскости XZ), у куска на срезах видна полость и стальной корд */
const TIRE = { R: .93, Rin: .46, H: .52 };
function tireArc(g, a0, a1) {
  const rub = M(0x25262a), lug = M(0x34353a), side = M(0x2e2f34), mud = M(0x4e3b29), cut = M(0x4a4b52), hole = M(0x0b0b0e), steel = M(0xc8ced6);
  const { R, Rin, H } = TIRE, span = a1 - a0, full = span > TAU - 1e-6, inA = a => full || (a > a0 + .07 && a < a1 - .07), seg = k => Math.max(3, Math.round(k * span / TAU));
  const prof = [[Rin, .05], [Rin + .05, 0], [R - .07, 0], [R, .07], [R, H - .07], [R - .07, H], [Rin + .05, H], [Rin, H - .05], [Rin, .05]];
  part(g, lathe(prof, seg(28), Math.PI / 2 - a1, span), rub, 0, 0, 0);
  for (let k = 0; k < 22; k++) for (const s of [-1, 1]) { const a = (k + (s > 0 ? .5 : 0)) / 22 * TAU; if (!inA(a)) continue;   // грунтозацепы
    const l = new THREE.Group(); l.position.set(Math.cos(a) * (R + .02), H / 2 + s * .12, Math.sin(a) * (R + .02)); l.rotation.y = -a; g.add(l);
    part(l, new THREE.BoxGeometry(.06, .25, .09), lug, 0, 0, 0, 0, s * .75, 0) }
  const ring = new THREE.TorusGeometry((R + Rin) / 2, .025, 4, seg(28), span); ring.rotateX(ZR); ring.rotateY(-a0);
  part(g, ring, side, 0, H, 0);                                // выпуклое кольцо на боковине
  for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; if (inA(a)) part(g, new THREE.BoxGeometry(.16, .025, .035), side, Math.cos(a) * .58, H + .005, Math.sin(a) * .58, -a) }
  for (let k = 0; k < 6; k++) { const a = (k * 1.7 + .4) % TAU; if (inA(a)) part(g, new THREE.BoxGeometry(.14, .02, .1), mud, Math.cos(a) * .7, H + .008, Math.sin(a) * .7, -a + .3) }   // налипшая земля
  if (full) return;
  const inner = [[Rin + .07, .1], [R - .1, .08], [R - .06, .12], [R - .06, H - .12], [R - .1, H - .08], [Rin + .07, H - .1]], up = new THREE.Vector3(0, 1, 0);
  for (const [a, e] of [[a0, -1], [a1, 1]]) {                  // срез: резина посветлее, внутри темнота полой шины, торчит стальной корд
    const rad = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), tan = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(e);
    const basis = e > 0 ? new THREE.Matrix4().makeBasis(rad, up, tan) : new THREE.Matrix4().makeBasis(up, rad, tan);   // грань среза смотрит наружу, вдоль tan
    for (const [pts, mat, off] of [[prof.slice(0, -1), cut, .002], [inner, hole, .005]]) {
      const geo = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([r, y]) => e > 0 ? new THREE.Vector2(r, y) : new THREE.Vector2(y, r))));
      geo.applyMatrix4(basis); geo.translate(tan.x * off, 0, tan.z * off); part(g, geo, mat, 0, 0, 0) }
    for (const [y, dr] of [[.15, .03], [.26, .045], [.37, .03]]) part(g, new THREE.BoxGeometry(.016, .016, .08), steel, rad.x * (R - dr) + tan.x * .035, y, rad.z * (R - dr) + tan.z * .035, Math.atan2(tan.x, tan.z));
  }
}
const tireShapes = (a0, a1) => { const n = Math.max(2, Math.round(14 * (a1 - a0) / TAU));   // физика шины — шары по кольцу
  return Array.from({ length: n }, (_, k) => { const a = a0 + (k + .5) / n * (a1 - a0); return [new CANNON.Sphere(.25), [Math.cos(a) * .7, .26, Math.sin(a) * .7]] }) };
const TIRE_CHIPS = ['#25262a', '#4a4b52', '#4e3b29', '#c8ced6'];
/* скелет Егора Филатова лежит на спине вдоль X, огромный череп у −x. Кости толстые, с шишками-мыщелками на концах.
   Три части — каждая сама по себе предмет: лом разбирает скелет на них */
const BONE = () => M(0xe9e0c6), BONE_D = () => M(0xc4b692), BHOLE = () => M(0x17110c), TOOTH = () => M(0xf8f3e3), UP = new THREE.Vector3(0, 1, 0);
function bone(g, a, b, r, mat, knob = 1.3) {                   // кость от точки a до b; knob — размер шишек на концах (0 — без них)
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), len = d.length(); d.normalize();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, len, 7), mat); m.position.copy(A).add(Bv).multiplyScalar(.5); m.quaternion.setFromUnitVectors(UP, d); g.add(m);
  if (!knob) return;
  const sd = new THREE.Vector3().crossVectors(d, UP); if (sd.lengthSq() < 1e-4) sd.set(1, 0, 0); sd.normalize();
  for (const [p, k] of [[A, 1], [Bv, -1]]) for (const s of [-1, 1]) { const n = new THREE.Mesh(new THREE.SphereGeometry(r * knob, 7, 5), mat);
    n.position.copy(p).addScaledVector(sd, s * r * .7).addScaledVector(d, k * r * .3); g.add(n) }
}
function skullPart(g) {                                        // аномально большой череп: лежит затылком вниз, лицом вверх, подбородком к телу (+x)
  const B = BONE(), S = BONE_D(), D = BHOLE(), T = TOOTH();
  const cr = new THREE.SphereGeometry(.27, 12, 9); cr.scale(1.05, .78, 1); part(g, cr, B, -.07, .22, 0);   // свод
  part(g, new THREE.BoxGeometry(.28, .3, .46), B, .08, .25, 0);                                  // плоское лицо смотрит вверх
  part(g, new THREE.BoxGeometry(.07, .05, .5), S, -.03, .415, 0);                                // тяжёлая надбровная дуга
  for (const s of [-1, 1]) {
    part(g, new THREE.BoxGeometry(.15, .022, .16), D, .075, .405, s * .125);                       // огромные пустые глазницы
    part(g, new THREE.BoxGeometry(.13, .1, .07), S, .1, .33, s * .245);                         // скулы торчат вбок
    part(g, new THREE.BoxGeometry(.26, .09, .05), S, .2, .2, s * .19);                          // ветви челюсти
  }
  part(g, new THREE.CylinderGeometry(.055, .055, .022, 3), D, .18, .405, 0, -ZR);                 // носовая дыра — треугольник остриём к глазам
  part(g, new THREE.BoxGeometry(.05, .12, .34), D, .235, .33, 0);                                 // темнота рта за зубами
  part(g, new THREE.BoxGeometry(.1, .03, .32), D, .28, .25, 0);
  for (let k = 0; k < 6; k++) part(g, new THREE.BoxGeometry(.055, .085, .045), T, .245, .355, -.1375 + k * .055);   // верхние зубы
  part(g, new THREE.BoxGeometry(.09, .13, .36), S, .335, .2, 0);                                  // нижняя челюсть отвисла — рот открыт
  for (let k = 0; k < 5; k++) part(g, new THREE.BoxGeometry(.05, .06, .045), T, .31, .29, -.11 + k * .055);         // нижние зубы
  part(g, new THREE.BoxGeometry(.1, .016, .018), D, -.2, .405, .12, .6); part(g, new THREE.BoxGeometry(.08, .016, .018), D, -.13, .41, .075, -.5);   // трещина
}
function chestPart(g) {                                        // позвоночник, рёбра бочкой, грудина, ключицы и руки вдоль тела
  const B = BONE(), S = BONE_D();
  for (let k = 0; k < 6; k++) { const x = -.27 + k * .085; part(g, new THREE.BoxGeometry(.06, .07, .1), k % 2 ? S : B, x, .045, 0); part(g, new THREE.BoxGeometry(.03, .035, .2), S, x, .04, 0) }
  for (let k = 0; k < 5; k++) for (const s of [-1, 1]) { const t = new THREE.TorusGeometry(.15, .032, 5, 9, Math.PI); t.rotateZ(-ZR); t.rotateY(-s * ZR); t.scale(1, 1, 1.4); part(g, t, k % 2 ? S : B, -.2 + k * .08, .2, 0) }
  part(g, new THREE.BoxGeometry(.32, .05, .08), B, -.07, .385, 0);                               // грудина
  for (const s of [-1, 1]) {
    bone(g, [-.26, .33, s * .05], [-.29, .16, s * .29], .028, B, 0);                             // ключица
    part(g, new THREE.SphereGeometry(.06, 7, 5), B, -.28, .09, s * .33);                         // плечевой сустав
    bone(g, [-.26, .065, s * .34], [0, .06, s * .35], .042, B);                                   // плечевая кость
    bone(g, [.03, .05, s * .32], [.24, .045, s * .32], .03, S); bone(g, [.03, .045, s * .375], [.24, .04, s * .37], .022, B);   // лучевая и локтевая
    part(g, new THREE.BoxGeometry(.08, .035, .11), B, .29, .03, s * .345);                       // кисть
    for (let f = 0; f < 4; f++) part(g, new THREE.BoxGeometry(.08, .028, .022), S, .365, .025, s * (.305 + f * .027)) }
}
function legsPart(g) {                                         // таз и толстые ноги, стопы торчат пальцами вверх
  const B = BONE(), S = BONE_D(), D = BHOLE();
  part(g, new THREE.BoxGeometry(.1, .07, .11), S, .03, .05, 0);                                   // крестец
  for (const s of [-1, 1]) { const w = new THREE.SphereGeometry(.1, 8, 6); w.scale(.8, .55, 1.2); part(g, w, B, .07, .085, s * .11) }   // крылья таза
  part(g, new THREE.BoxGeometry(.06, .06, .22), S, .17, .065, 0);
  for (const s of [-1, 1]) {
    part(g, new THREE.BoxGeometry(.045, .012, .05), D, .17, .1, s * .06);                        // дыры в тазу
    bone(g, [.13, .06, s * .13], [.42, .06, s * .13], .052, B);                                   // бедренная кость
    part(g, new THREE.SphereGeometry(.045, 6, 5), B, .44, .115, s * .13);                        // коленная чашечка
    bone(g, [.46, .055, s * .12], [.66, .05, s * .12], .042, B); bone(g, [.47, .045, s * .19], [.65, .045, s * .19], .022, S);   // голень
    part(g, new THREE.BoxGeometry(.08, .07, .1), B, .69, .045, s * .13);                         // пятка
    part(g, new THREE.BoxGeometry(.07, .16, .1), S, .7, .15, s * .13);                           // стопа вверх
    for (let f = 0; f < 4; f++) part(g, new THREE.BoxGeometry(.035, .055, .022), B, .7, .255, s * (.093 + f * .025)) }
}
const SKEL = { skull: [-.62, skullPart, [-1, 0, 0]], skelChest: [.06, chestPart, [-.25, 0, 0]], skelLegs: [.25, legsPart, [1, 0, 0]] };   // где часть лежит в целом скелете и куда отлетает
const SKEL_SHAPES = {
  skull: () => [[new CANNON.Box(new CANNON.Vec3(.325, .21, .27)), [-.025, .21, 0]]],
  skelChest: () => [[new CANNON.Box(new CANNON.Vec3(.235, .2, .26)), [-.065, .2, 0]], ...[-1, 1].map(s => [new CANNON.Box(new CANNON.Vec3(.34, .05, .065)), [.04, .05, s * .345]])],
  skelLegs: () => [[new CANNON.Box(new CANNON.Vec3(.37, .07, .2)), [.35, .07, 0]], [new CANNON.Box(new CANNON.Vec3(.05, .14, .18)), [.7, .14, 0]]],
};
const BOTTLE_SH = R => () => [[new CANNON.Cylinder(R, R, .56, 10), [-.21, R, 0], QZ90], [new CANNON.Cylinder(R * .55, R * .55, .42, 8), [.28, R, 0], QZ90]];
/* ---------- категории вещей ----------
   у каждого типа в TYPES есть cat — по ней группируем вещи, когда будем заново считать цены, шансы и глубину появления */
const CATS = {
  bytovoy: 'Бытовой мусор',     // банки, бутылки, пакеты — мелочь, которой больше всего
  metal: 'Металлолом',          // трубы и прочее железо
  rubber: 'Резина',             // шины и куски шин
  bones: 'Кости',               // скелеты и их части
  bait: 'Наживка',              // банки с червями
  gear: 'Снаряжение',           // то, чем пользуется сам Кирью: фонари, лестницы
  story: 'Сюжетное',            // улики и находки для истории (пока пусто)
};
const TYPES = {
  coffee: { name: 'Банка кофе', cat: 'bytovoy', size: 1, mass: 1,
    build(g) { const red = M(0xa8383a), band = M(0xe8d3a0), lid = M(0xc9d3dc);
      part(g, new THREE.CylinderGeometry(.15, .15, .3, 10), [red, lid, lid], 0, .15, 0);
      part(g, new THREE.CylinderGeometry(.153, .153, .09, 10, 1, true), band, 0, .15, 0) },
    shapes: () => [[new CANNON.Cylinder(.15, .15, .3, 10), [0, .15, 0]]] },
  pipe: { name: 'Ржавая труба', cat: 'metal', size: 2, mass: 2, foot: [2, 1], breaks: true, pieces: [['pipeHalf', [-.43, 0, 0]], ['pipeHalf', [.43, 0, 0]]],
    build(g) { pipeMesh(g, 1.7, 17) },
    shapes: () => rod(1.7) },
  lantern: { name: 'Фонарь', cat: 'gear', size: 1, mass: .8, light: 15,
    build(g) { const metal = M(0x2b2f36), glass = new THREE.MeshBasicMaterial({ color: 0xffd27a }); glass.userData.glow = true;
      part(g, new THREE.BoxGeometry(.2, .04, .2), metal, 0, .02, 0);
      part(g, new THREE.BoxGeometry(.14, .17, .14), glass, 0, .125, 0);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) part(g, new THREE.BoxGeometry(.03, .19, .03), metal, x * .075, .125, z * .075);
      part(g, new THREE.BoxGeometry(.2, .04, .2), metal, 0, .23, 0);
      part(g, new THREE.ConeGeometry(.1, .07, 4), metal, 0, .285, 0, Math.PI / 4);
      part(g, new THREE.TorusGeometry(.055, .012, 4, 8, Math.PI), metal, 0, .31, 0) },
    shapes: () => [[new CANNON.Box(new CANNON.Vec3(.1, .16, .1)), [0, .16, 0]]] },
  tin: { name: 'Консервная банка', cat: 'bytovoy', size: 1, mass: .6,
    build(g) { tinCan(g, false) },
    shapes: () => [[new CANNON.Cylinder(.105, .105, .15, 8), [0, .075, 0]]] },
  wormTin: { name: 'Банка с червями', cat: 'bait', size: 1, mass: .7,
    build(g) { tinCan(g, true) },
    shapes: () => [[new CANNON.Cylinder(.105, .105, .15, 8), [0, .075, 0]]] },
  pipeHalf: { name: 'Половина трубы', cat: 'metal', size: 1, mass: 1,
    build(g) { pipeMesh(g, .82, 5) },
    shapes: () => rod(.82) },
  beer: { name: 'Банка пива', cat: 'bytovoy', size: 1, mass: .5,
    build(g) { beerCan(g) },
    shapes: () => [[new CANNON.Cylinder(.105, .105, .36, 10), [0, .18, 0]]] },
  glass: { name: 'Зелёная бутылка', cat: 'bytovoy', size: 1, mass: .8, align: true,
    build(g) { const s = new THREE.Group(); s.scale.setScalar(.9); g.add(s); glassBottle(s) },   // на 10% меньше исходной
    shapes: () => [[new CANNON.Cylinder(.1125, .1125, .504, 10), [-.189, .1125, 0], QZ90], [new CANNON.Cylinder(.062, .062, .378, 8), [.252, .1125, 0], QZ90]] },
  milk: { name: 'Пакет молока', cat: 'bytovoy', size: 1, mass: .4,
    build(g) { milkCarton(g) },
    shapes: () => [[new CANNON.Box(new CANNON.Vec3(.065, .14, .065)), [0, .14, 0]]] },
  tire: { name: 'Огромная шина', cat: 'rubber', size: 4, mass: 10, foot: [2, 2], heavy: 'Не поднять — только тащить волоком. Или разруби ломом', drag: true, breaks: true, brokeMsg: 'Шина разрублена пополам', chips: TIRE_CHIPS,
    pieces: [['tireHalf', [0, 0, 0], 0, [0, 0, 1]], ['tireHalf', [0, 0, 0], Math.PI, [0, 0, -1]]],
    build(g) { tireArc(g, 0, TAU) },
    shapes: () => tireShapes(0, TAU) },
  tireHalf: { name: 'Половина шины', cat: 'rubber', size: 2, mass: 5, heavy: 'Всё ещё не поднять — тащи волоком или разруби ещё раз', drag: true, breaks: true, brokeMsg: 'Половина шины разрублена', chips: TIRE_CHIPS,
    pieces: [['tireQuarter', [0, 0, 0], 0, [.7, 0, .7]], ['tireQuarter', [0, 0, 0], -ZR, [-.7, 0, .7]]],
    build(g) { tireArc(g, 0, Math.PI) },
    shapes: () => tireShapes(0, Math.PI) },
  tireQuarter: { name: 'Кусок шины', cat: 'rubber', size: 1, mass: 2,
    build(g) { tireArc(g, 0, ZR) },
    shapes: () => tireShapes(0, ZR) },
  skeleton: { name: 'Скелет Егора Филатова', cat: 'bones', size: 2, mass: 3, foot: [2, 1], breaks: true, brokeMsg: 'Егор Филатов разобран на части', chips: ['#e9e0c6', '#c4b692', '#8c8170'],
    pieces: Object.entries(SKEL).map(([k, [ox, , push]]) => [k, [ox, 0, 0], 0, push]),
    build(g) { for (const [ox, fn] of Object.values(SKEL)) { const p = new THREE.Group(); p.position.x = ox; g.add(p); fn(p) } },
    shapes: () => Object.entries(SKEL_SHAPES).flatMap(([k, f]) => f().map(([sh, o]) => [sh, [o[0] + SKEL[k][0], o[1], o[2]]])) },
  skull: { name: 'Череп Егора Филатова', cat: 'bones', size: 1, mass: 1, build(g) { skullPart(g) }, shapes: SKEL_SHAPES.skull },
  skelChest: { name: 'Рёбра Егора Филатова', cat: 'bones', size: 1, mass: 1.1, build(g) { chestPart(g) }, shapes: SKEL_SHAPES.skelChest },
  skelLegs: { name: 'Ноги Егора Филатова', cat: 'bones', size: 1, mass: 1, build(g) { legsPart(g) }, shapes: SKEL_SHAPES.skelLegs },
  ladder: { name: 'Лестница', cat: 'gear', size: 2, mass: 1.2,                // высотой ровно в блок, три ступеньки
    build(g) { const rl = M(0xd9a35c), rg = M(0xa8692f);
      for (const z of [-.2, .2]) part(g, new THREE.BoxGeometry(BH, .07, .085), rl, 0, .035, z);           // толстые брусья
      for (const x of [-BH / 3, 0, BH / 3]) part(g, new THREE.BoxGeometry(.065, .05, .33), rg, x, .035, 0) },   // и широкие ступеньки
    shapes: () => [[new CANNON.Box(new CANNON.Vec3(BH / 2, .035, .243)), [0, .035, 0]]] },
};
const trash = [];
const rnd = (a, b) => a + Math.random() * (b - a);
/* все обычные детали предмета — в один меш с цветами вершин (светящиеся и двусторонние детали остаются отдельными) */
function mergeParts(g) {
  g.updateMatrixWorld(true); const pos = [], nrm = [], col = [], parts = [];
  g.traverse(o => { if (!o.isMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
    if (ms.some(m => m.userData.glow || m.side !== THREE.FrontSide || !m.isMeshLambertMaterial)) return; parts.push(o) });
  if (parts.length < 2) return;
  const inv = g.matrixWorld.clone().invert();                 // координаты деталей — относительно самой группы
  for (const o of parts) { const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); geo.applyMatrix4(inv.clone().multiply(o.matrixWorld));
    const p = geo.attributes.position.array, n = geo.attributes.normal.array, ms = Array.isArray(o.material) ? o.material : [o.material];
    const grp = geo.groups.length ? geo.groups : [{ start: 0, count: p.length / 3, materialIndex: 0 }];
    for (const gr of grp) { const c = (Array.isArray(o.material) ? ms[gr.materialIndex || 0] : ms[0]).color;
      for (let v = gr.start; v < gr.start + gr.count; v++) { pos.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]); nrm.push(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]); col.push(c.r, c.g, c.b) } }
    o.parent.remove(o) }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
}
function makeTrash(type, x, y, z, ry, layer) {
  const g = new THREE.Group(); TYPES[type].build(g); mergeParts(g);
  g.position.set(x, y, z); g.rotation.y = ry; scene.add(g); g.updateMatrixWorld(true);
  const colors = new Map(); g.traverse(o => { if (o.isMesh) colors.set(o, o.material) });
  const t = { type, layer, g, colors, cells: [], active: false, body: null, held: false };
  g.traverse(o => { if (o.isMesh) { o.userData.t = t; o.castShadow = true; o.receiveShadow = !TYPES[type].noRecv } });   // noRecv: тонкие плоские вещи на свету иначе в полоску
  trash.push(t); return t;
}
function genTrashV0() {                                        // участки, созданные до таблиц находок (без pl.lv): ровно как было, иначе у них перемешался бы мусор
  const cellOk = (i, j, z) => code(i, j, z) !== '.', pick = () => PIT0 + (Math.random() * (PIT1 - PIT0) | 0);
  const place = (type, z) => {
    let x, zz, ry;
    if (type === 'tire') { const a = PIT0 + (Math.random() * (PIT1 - PIT0 - 1) | 0), b = PIT0 + (Math.random() * (PIT1 - PIT0 - 1) | 0);   // 2×2 клетки
      if (![[0, 0], [1, 0], [0, 1], [1, 1]].every(([p, q]) => cellOk(a + p, b + q, z))) return false; x = a + 1; zz = b + 1; ry = rnd(0, 6.28) }
    else if (type === 'pipe' || type === 'skeleton') { const along = Math.random() < .5, a = PIT0 + (Math.random() * (PIT1 - PIT0 - 1) | 0), b = pick(), flip = Math.random() < .5 ? Math.PI : 0;
      if (along) { if (!cellOk(a, b, z) || !cellOk(a + 1, b, z)) return false; x = a + 1; zz = b + .5; ry = flip }
      else { if (!cellOk(b, a, z) || !cellOk(b, a + 1, z)) return false; x = b + .5; zz = a + 1; ry = Math.PI / 2 + flip } }
    else if (type === 'glass') { const [i, j] = ACT[Math.random() * ACT.length | 0]; if (!cellOk(i, j, z)) return false; x = i + .5; zz = j + .5; ry = (Math.random() * 4 | 0) * ZR + rnd(-.1, .1) }   // длинная бутылка — вдоль клетки
    else { const [i, j] = ACT[Math.random() * ACT.length | 0]; if (!cellOk(i, j, z)) return false; x = i + .5 + rnd(-.15, .15); zz = j + .5 + rnd(-.15, .15); ry = rnd(0, 6.28) }
    const t = makeTrash(type, x, -(z + 1) * BH + .01, zz, ry, z); t.g.visible = false;
    const cells = new Set();                                     // какие клетки ямы задевает предмет
    t.g.traverse(o => { if (!o.isMesh) return; const bb = new THREE.Box3().setFromObject(o, true);
      for (let a = 0; a < ACT.length; a++) { const [i, j] = ACT[a]; if (bb.max.x > i + .03 && bb.min.x < i + .97 && bb.max.z > j + .03 && bb.min.z < j + .97) cells.add(a) } });
    t.cells = [...cells]; return true;
  };
  for (let z = 1; z < DIG; z++) for (let n = 0; n < 2; n++) {    // на слой — до двух предметов; шанс каждого зависит от редкости участка (60 / 70 / 80%)
    if (Math.random() >= RAR[GAME.pl.r].trash) continue;
    const r = Math.random(); place(r < .26 ? 'coffee' : r < .46 ? 'tin' : r < .58 ? 'beer' : r < .68 ? 'glass' : r < .78 ? 'milk' : 'pipe', z);
  }
  for (let k = 0, z = 5 + (Math.random() * 9 | 0); k < 6 && !place('tire', z); k++, z++);        // огромная шина — одна на участок
  for (let k = 0, z = 9 + (Math.random() * 9 | 0); k < 6 && !place('skeleton', z); k++, z = Math.min(DIG - 1, z + 1));   // скелет — тоже один, поглубже
}
/* ---------- что закопано на участке (новые участки, pl.lv ≥ 1) ----------
   роль предмета: earn — мусор на продажу, furn — мебель для дома, art — артефакт (квестовая находка), gear — снаряжение Кирью.
   тип участка (pl.k) задаёт, какой роли сколько: на мусорном — в основном мусор, на мебельном — мебель, на артефактном — артефакты.
   таблицы находок по версиям: участок помнит версию (pl.lv), с которой его создали, и всегда собирается по ней —
   поэтому ДОБАВЛЯЯ ПРЕДМЕТ, НЕ ПРАВЬ СТАРУЮ ВЕРСИЮ: скопируй последнюю в новый номер, правь копию и подними LOOT_V (он в 00_start.js) */
const ROLES = { earn: 'Заработок', furn: 'Мебель', art: 'Артефакт', gear: 'Снаряжение' };
const PLOT_KINDS = {
  t: { name: 'Мусорный', short: 'мусор', col: '#c9a27a', w: { earn: 90, furn: 7, art: 3 } },
  f: { name: 'Мебельный', short: 'мебель', col: '#f0a04b', w: { earn: 30, furn: 60, art: 10 } },
  a: { name: 'Артефактный', short: 'артефакт', col: '#5fd0c0', w: { earn: 35, furn: 15, art: 50 } },
};
const KIND_ODDS = [['t', 60], ['f', 25], ['a', 15]];          // какой тип участка выпадает в рулетке (независимо от редкости)
const LOOTS = {
  1: { // [тип, роль, вес внутри роли, с какого слоя]; одно на участок: [тип, с какого слоя, разброс слоёв]
    items: [['coffee', 'earn', 26, 1], ['tin', 'earn', 20, 1], ['beer', 'earn', 12, 1], ['glass', 'earn', 10, 1], ['milk', 'earn', 10, 1], ['pipe', 'earn', 22, 1]],
    once: [['tire', 5, 9], ['skeleton', 9, 9]],
  },
  2: { // + брусок, кирпич, батарея, тапок, сапог, уголь, золото (02_items2.js)
    items: [['coffee', 'earn', 26, 1], ['tin', 'earn', 20, 1], ['beer', 'earn', 12, 1], ['glass', 'earn', 10, 1], ['milk', 'earn', 10, 1], ['pipe', 'earn', 22, 1],
      ['beam', 'earn', 9, 1], ['brick', 'earn', 11, 1], ['slipper', 'earn', 7, 1], ['boot', 'earn', 6, 2], ['radiator', 'earn', 5, 3], ['coal', 'earn', 7, 6], ['gold', 'earn', 2, 10]],
    once: [['tire', 5, 9], ['skeleton', 9, 9]],
  },
  3: { // + обрезок ковра, подушка, таз, золотой билет, тесак, скелет рыбы
    items: [['coffee', 'earn', 26, 1], ['tin', 'earn', 20, 1], ['beer', 'earn', 12, 1], ['glass', 'earn', 10, 1], ['milk', 'earn', 10, 1], ['pipe', 'earn', 22, 1],
      ['beam', 'earn', 9, 1], ['brick', 'earn', 11, 1], ['slipper', 'earn', 7, 1], ['boot', 'earn', 6, 2], ['radiator', 'earn', 5, 3], ['coal', 'earn', 7, 6], ['gold', 'earn', 2, 10],
      ['rug', 'earn', 7, 1], ['cushion', 'earn', 6, 1], ['basin', 'earn', 4, 2], ['ticket', 'earn', 2, 4], ['cleaver', 'earn', 4, 3], ['fishbone', 'earn', 5, 2]],
    once: [['tire', 5, 9], ['skeleton', 9, 9]],
  },
  4: { // + телевизор, дверца и холодильник, доска с дырками, каркас кресла, пакет; артефакты: горшок (внутри печать) и печать
    items: [['coffee', 'earn', 26, 1], ['tin', 'earn', 20, 1], ['beer', 'earn', 12, 1], ['glass', 'earn', 10, 1], ['milk', 'earn', 10, 1], ['pipe', 'earn', 22, 1],
      ['beam', 'earn', 9, 1], ['brick', 'earn', 11, 1], ['slipper', 'earn', 7, 1], ['boot', 'earn', 6, 2], ['radiator', 'earn', 5, 3], ['coal', 'earn', 7, 6], ['gold', 'earn', 2, 10],
      ['rug', 'earn', 7, 1], ['cushion', 'earn', 6, 1], ['basin', 'earn', 4, 2], ['ticket', 'earn', 2, 4], ['cleaver', 'earn', 4, 3], ['fishbone', 'earn', 5, 2],
      ['plank', 'earn', 7, 1], ['trashBag', 'earn', 5, 1], ['tv', 'earn', 3, 3], ['fridgeDoor', 'earn', 2, 4], ['chairFrame', 'earn', 2, 3], ['fridge', 'earn', 1, 6],
      ['pot', 'art', 3, 4], ['seal', 'art', 1, 8]],
    once: [['tire', 5, 9], ['skeleton', 9, 9]],
  },
  5: { // мебель (для дома и Розовых): батарея, ковёр, подушка, телевизор, кресло, холодильник и его дверца
    items: [['coffee', 'earn', 26, 1], ['tin', 'earn', 20, 1], ['beer', 'earn', 12, 1], ['glass', 'earn', 10, 1], ['milk', 'earn', 10, 1], ['pipe', 'earn', 22, 1],
      ['beam', 'earn', 9, 1], ['brick', 'earn', 11, 1], ['slipper', 'earn', 7, 1], ['boot', 'earn', 6, 2], ['coal', 'earn', 7, 6], ['gold', 'earn', 2, 10],
      ['basin', 'earn', 4, 2], ['ticket', 'earn', 2, 4], ['cleaver', 'earn', 4, 3], ['fishbone', 'earn', 5, 2], ['plank', 'earn', 7, 1], ['trashBag', 'earn', 5, 1],
      ['rug', 'furn', 8, 1], ['cushion', 'furn', 8, 1], ['radiator', 'furn', 6, 2], ['tv', 'furn', 5, 3], ['chairFrame', 'furn', 4, 3], ['fridgeDoor', 'furn', 4, 4], ['fridge', 'furn', 2, 6],
      ['pot', 'art', 3, 4], ['seal', 'art', 1, 8]],
    once: [['tire', 5, 9], ['skeleton', 9, 9]],
  },
};
/* где предмет лежит в земле: foot — сколько клеток занимает ([2,2] — квадрат, [2,1] — вдоль или поперёк), align — ровно по клетке */
function placeBuried(type, z) {
  const T = TYPES[type], [fw, fd] = T.foot || [1, 1], cellOk = (i, j) => code(i, j, z) !== '.', n = PIT1 - PIT0;
  let x, zz, ry;
  if (fw === 2 && fd === 2) { const a = PIT0 + (Math.random() * (n - 1) | 0), b = PIT0 + (Math.random() * (n - 1) | 0);
    if (![[0, 0], [1, 0], [0, 1], [1, 1]].every(([p, q]) => cellOk(a + p, b + q))) return false; x = a + 1; zz = b + 1; ry = rnd(0, 6.28) }
  else if (fw === 2) { const along = Math.random() < .5, a = PIT0 + (Math.random() * (n - 1) | 0), b = PIT0 + (Math.random() * n | 0), flip = Math.random() < .5 ? Math.PI : 0;
    if (along) { if (!cellOk(a, b) || !cellOk(a + 1, b)) return false; x = a + 1; zz = b + .5; ry = flip }
    else { if (!cellOk(b, a) || !cellOk(b, a + 1)) return false; x = b + .5; zz = a + 1; ry = Math.PI / 2 + flip } }
  else { const [i, j] = ACT[Math.random() * ACT.length | 0]; if (!cellOk(i, j)) return false;
    if (T.align) { x = i + .5; zz = j + .5; ry = (Math.random() * 4 | 0) * ZR + rnd(-.1, .1) } else { x = i + .5 + rnd(-.15, .15); zz = j + .5 + rnd(-.15, .15); ry = rnd(0, 6.28) } }
  return buryAt(type, x, zz, ry, z);
}
function buryAt(type, x, zz, ry, z) {                          // закопать вещь: невидима, пока не раскопают все клетки ямы, которые она задевает
  const t = makeTrash(type, x, -(z + 1) * BH + .01, zz, ry, z); t.g.visible = false;
  const cells = new Set();
  t.g.traverse(o => { if (!o.isMesh) return; const bb = new THREE.Box3().setFromObject(o, true);
    for (let a = 0; a < ACT.length; a++) { const [i, j] = ACT[a]; if (bb.max.x > i + .03 && bb.min.x < i + .97 && bb.max.z > j + .03 && bb.min.z < j + .97) cells.add(a) } });
  t.cells = [...cells]; return true;
}
/* вещи участка из конструктора: [тип, клетка i, клетка j, слой, поворот 0/1]. Длинная вещь лежит от клетки вправо (поворот 0) или вниз (1), квадрат 2×2 — от клетки вправо-вниз */
function buryCustom(list) {
  for (const [type, i, j, z, rot] of list || []) { const T = TYPES[type]; if (!T || z >= DIG) continue;
    const [fw, fd] = T.foot || [1, 1];
    if (fw === 2 && fd === 2) buryAt(type, i + 1, j + 1, rot ? ZR : 0, z);
    else if (fw === 2) buryAt(type, rot ? i + .5 : i + 1, rot ? j + 1 : j + .5, rot ? ZR : 0, z);
    else buryAt(type, i + .5, j + .5, rot ? ZR : 0, z) }
}
function lootPick(L, kind, z) {                                // роль по типу участка, потом предмет по весу; роли без предметов (пока) — мусор
  const W = (PLOT_KINDS[kind] || PLOT_KINDS.t).w, pool = role => L.items.filter(([, r, , z0]) => r === role && z >= z0);
  let r = Math.random() * Object.values(W).reduce((a, b) => a + b, 0), role = 'earn';
  for (const [k, w] of Object.entries(W)) { if ((r -= w) < 0) { role = k; break } }
  let P = pool(role); if (!P.length) P = pool('earn'); if (!P.length) return null;
  let q = Math.random() * P.reduce((a, e) => a + e[2], 0); for (const e of P) if ((q -= e[2]) < 0) return e[0];
  return P[P.length - 1][0];
}
function genTrash() {
  if (CUSTOM) return buryCustom(CUSTOM.items);
  const pl = GAME.pl, L = LOOTS[pl.lv]; if (!L) return genTrashV0();
  for (let z = 1; z < DIG; z++) for (let n = 0; n < 2; n++) {    // на слой — до двух предметов; шанс зависит от редкости участка
    if (Math.random() >= RAR[pl.r].trash) continue;
    const type = lootPick(L, pl.k, z); if (type) placeBuried(type, z);
  }
  for (const [type, z0, spread] of L.once) for (let k = 0, z = z0 + (Math.random() * spread | 0); k < 6 && !placeBuried(type, Math.min(DIG - 1, z)); k++, z++);
}
function setGrey(t, on) { if (!t.grey) t.grey = GREY.clone(); t.g.traverse(o => { if (o.isMesh) o.material = on ? t.grey : t.colors.get(o) }) }
let LOADING = false;                                           // восстановление из сохранения — без «Найдено!» и счётчиков
function updateTrash() {
  for (const t of trash) {
    if (t.active) continue;
    const dug = t.cells.filter(a => d[a] > t.layer).length;
    t.g.visible = dug > 0;
    if (dug > 0 && dug < t.cells.length) setGrey(t, true);
    if (dug === t.cells.length) { activate(t); if (t.pk != null && !GAME.u.includes(t.pk)) GAME.u.push(t.pk); if (LOADING) continue; GAME.st.f++;
      const c = t.g.position; burst(c.x, c.y + .2, c.z, ['#fff6c8', '#f2c14e', '#ffffff'], 18, .6); toast('Нашёл: ' + TYPES[t.type].name.toLowerCase() + '!', 2); haptic('medium') }
  }
  for (const t of trash) if (t.body) t.body.wakeUp();          // убрали блок — пусть всё, что на нём лежало, проверит опору
}
function activate(t) {
  t.active = true; t.g.visible = true; setGrey(t, false);
  // габариты предмета в его собственных осях; центр масс ставим ровно в середину предмета —
  // раньше он был у дна, и упавшая на бок банка сама вставала, как неваляшка
  t.g.updateMatrixWorld(true);
  const inv = t.g.matrixWorld.clone().invert(), bb = new THREE.Box3();
  t.g.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); bb.union(o.geometry.boundingBox.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld))) } });
  const c = bb.getCenter(new THREE.Vector3()); t.com = c; t.local = bb.translate(c.clone().negate());
  // умеренное торможение: предмет не «липнет» к стенкам и не застывает в наклоне
  const body = new CANNON.Body({ mass: TYPES[t.type].mass, collisionFilterGroup: G_TRASH, collisionFilterMask: G_BLOCK | G_CHAR | G_TRASH, linearDamping: .3, angularDamping: .45 });
  for (const [s, o, q] of TYPES[t.type].shapes()) body.addShape(s, new CANNON.Vec3(o[0] - c.x, o[1] - c.y, o[2] - c.z), q);
  const wc = c.clone().applyQuaternion(t.g.quaternion).add(t.g.position);
  body.position.set(wc.x, wc.y, wc.z);
  body.quaternion.set(t.g.quaternion.x, t.g.quaternion.y, t.g.quaternion.z, t.g.quaternion.w);
  body.sleepSpeedLimit = .12; body.sleepTimeLimit = .5;
  world.addBody(body); t.body = body;
  t.ghost = charHits(t); sepCheck(t);
}
/* ---------- мусор, часть 2: новые предметы ----------
   правило размеров: вещь должна читаться издалека (не тонкая, не мелкая), но рядом с Кирью (рост ~1,7) выглядеть правдоподобно —
   берём настоящий размер и укрупняем примерно в 1,2–1,4 раза. Низ модели — на y = 0, центр — над началом координат.
   Чтобы вещь попадалась в земле — строка в LOOTS (02_items.js), цена — в PRICE (05_character.js) */
Object.assign(CATS, {
  stroy: 'Стройматериалы',    // доски, бруски, кирпичи
  odezhda: 'Одежда и обувь',  // тапки, сапоги
  iskop: 'Ископаемые',        // уголь, золото
  tekstil: 'Текстиль',        // ковры, подушки
  posuda: 'Утварь',           // тазы, тесаки
  tehnika: 'Техника',         // телевизоры, холодильники
  mebel: 'Мебель',            // кресла и их части
  glina: 'Глина',             // горшки
});
const BOX = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const CBOX = (x, y, z) => new CANNON.Box(new CANNON.Vec3(x / 2, y / 2, z / 2));
function lumpMesh(g, cols, n, r, seed) {                       // бесформенный кусок (уголь, самородок): несколько повёрнутых кубиков
  let q = seed; const rn = () => (q = (q * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < n; k++) { const s = r * (.38 + rn() * .42);
    part(g, BOX(s, s * (.7 + rn() * .4), s * (.8 + rn() * .4)), M(cols[k % cols.length]), (rn() - .5) * r * .75, s * .45 + rn() * r * .3, (rn() - .5) * r * .75, rn() * 3, rn() * 1.2, rn() * 1.2) }
}
Object.assign(TYPES, {
  beam: { name: 'Деревянный брусок', cat: 'stroy', size: 1, mass: 1.2,
    build(g) { const w = M(0x9a6a3c), d = M(0x6f4a28), e = M(0xb7875a);
      part(g, BOX(.72, .15, .15), w, 0, .075, 0);
      for (const x of [-.36, .36]) part(g, BOX(.006, .14, .14), e, x + Math.sign(x) * .003, .075, 0);   // торцы посветлее
      for (const [x, z] of [[-.18, .076], [.12, .076], [.02, -.076]]) part(g, BOX(.22, .012, .004), d, x, .05 + Math.abs(x) * .2, z);   // волокна
      part(g, BOX(.03, .03, .004), d, .25, .09, .077) },          // сучок
    shapes: () => [[CBOX(.72, .15, .15), [0, .075, 0]]] },
  brick: { name: 'Крупный кирпич', cat: 'stroy', size: 1, mass: 1.6,
    build(g) { const r = M(0xb5523b), rd = M(0x8e3a28), mo = M(0xa39b8e);
      part(g, BOX(.38, .15, .19), r, 0, .075, 0);
      part(g, BOX(.12, .02, .192), mo, -.1, .14, 0);             // присохший раствор
      part(g, BOX(.06, .05, .192), mo, .17, .035, 0);
      for (const x of [-.1, 0, .1]) part(g, BOX(.05, .004, .055), rd, x, .151, 0) },   // дырки сверху
    shapes: () => [[CBOX(.38, .15, .19), [0, .075, 0]]] },
  radiator: { name: 'Ржавая батарея', cat: 'metal', size: 1, mass: 3,
    build(g) { const p = M(0xd8d2c0), r1 = M(RUST[0]), r2 = M(RUST[1]);
      for (let k = 0; k < 6; k++) { const x = -.225 + k * .09; part(g, BOX(.07, .4, .13), k % 3 === 1 ? r2 : p, x, .22, 0);
        part(g, BOX(.072, .08, .132), r1, x, .06 + (k % 2) * .2, 0) }   // облезлая краска — пятна ржавчины
      for (const y of [.05, .39]) part(g, new THREE.CylinderGeometry(.035, .035, .56, 8), r1, 0, y, 0, 0, 0, Math.PI / 2) },   // коллекторы сверху и снизу
    shapes: () => [[CBOX(.56, .42, .14), [0, .21, 0]]] },
  slipper: { name: 'Тапочек', cat: 'odezhda', size: 1, mass: .3,
    build(g) { const s = M(0x3a2d24), u = M(0x8e3b3b), u2 = M(0x6d2b2b), f = M(0xe8dccb);
      part(g, BOX(.36, .05, .15), s, 0, .025, 0);                         // толстая подошва
      part(g, BOX(.18, .1, .155), u, .09, .1, 0);                         // носок закрыт
      part(g, BOX(.006, .09, .14), u2, .003, .095, 0);
      part(g, BOX(.06, .06, .06), f, .16, .17, 0) },                     // помпон
    shapes: () => [[CBOX(.36, .15, .15), [0, .075, 0]]] },
  boot: { name: 'Солдатский сапог', cat: 'odezhda', size: 1, mass: .9,
    build(g) { const k = M(0x2b2620), k2 = M(0x3a332b), s = M(0x161310);
      part(g, BOX(.34, .03, .13), s, .03, .015, 0);                      // подошва
      part(g, BOX(.025, .05, .13), s, -.115, .045, 0);                   // каблук
      part(g, BOX(.3, .1, .125), k, .03, .08, 0);                        // стопа
      part(g, BOX(.14, .32, .14), k, -.07, .27, 0);                      // голенище
      part(g, BOX(.145, .02, .145), k2, -.07, .2, 0); part(g, BOX(.145, .025, .145), k2, -.07, .42, 0) },   // складки и край
    shapes: () => [[CBOX(.34, .13, .13), [.03, .065, 0]], [CBOX(.14, .3, .14), [-.07, .28, 0]]] },
  coal: { name: 'Кусок угля', cat: 'iskop', size: 1, mass: .8,
    build(g) { lumpMesh(g, [0x1d1d22, 0x2b2b33, 0x15151a, 0x3a3a44], 8, .26, 11) },
    shapes: () => [[CBOX(.26, .2, .26), [0, .1, 0]]] },
  gold: { name: 'Кусок золота', cat: 'iskop', size: 1, mass: 1.5,
    build(g) { lumpMesh(g, [0xe9b93a, 0xffd85a, 0xc8961f, 0xf5c94a], 7, .22, 7) },
    shapes: () => [[CBOX(.22, .17, .22), [0, .085, 0]]] },
  rug: { name: 'Обрезок ковра', cat: 'tekstil', size: 1, mass: .6,
    build(g) { const o = M(0xd9792b), o2 = M(0x9c4a1c), dirt = M(0x5c4630), e = M(0xc9b48a);
      part(g, BOX(.5, .045, .5), o, 0, .0225, 0);
      for (const z of [-.15, 0, .15]) part(g, BOX(.502, .047, .05), o2, 0, .0235, z);   // полосы
      for (const x of [-.251, .251]) part(g, BOX(.012, .03, .48), e, x, .02, 0);         // бахрома по краям
      for (const [x, z, w] of [[-.12, .08, .14], [.1, -.13, .1], [.16, .14, .07]]) part(g, BOX(w, .048, w * .8), dirt, x, .0245, z) },   // грязь
    shapes: () => [[CBOX(.5, .05, .5), [0, .025, 0]]] },
  cushion: { name: 'Подушка от кресла', cat: 'tekstil', size: 1, mass: .4,
    build(g) { const c = M(0x2fb5a8), c2 = M(0x1f8077), dirt = M(0x5a6b5e);
      part(g, BOX(.42, .11, .42), c, 0, .055, 0);
      part(g, BOX(.44, .02, .44), c2, 0, .055, 0);                       // кант по шву
      part(g, BOX(.05, .012, .05), c2, 0, .115, 0);                      // пуговица
      part(g, BOX(.14, .112, .1), dirt, .11, .056, -.12) },              // пятно
    shapes: () => [[CBOX(.42, .11, .42), [0, .055, 0]]] },
  basin: { name: 'Железный таз', cat: 'posuda', size: 1, mass: 2,
    build(g) { const m = M(0x8d969e), m2 = M(0x6d757c), r1 = M(RUST[0]), r2 = M(RUST[1]), N = 12, R = .31, H = .2;
      part(g, new THREE.CylinderGeometry(R * .82, R * .82, .03, N), m2, 0, .015, 0);   // дно
      for (let k = 0; k < N; k++) { const a = k / N * TAU, rust = k % 4 === 1 || k === 6;
        part(g, BOX(2 * R * Math.sin(Math.PI / N) + .01, H, .025), rust ? (k % 2 ? r1 : r2) : m, Math.sin(a) * R * .91, H / 2 + .01, Math.cos(a) * R * .91, a, -.18) }   // стенки — чуть наружу
      part(g, new THREE.TorusGeometry(R * .98, .018, 4, N), m2, 0, H + .01, 0, 0, Math.PI / 2) },   // загнутый край
    shapes: () => { const N = 10, R = .3, H = .2, out = [[new CANNON.Cylinder(.26, .26, .03, 10), [0, .015, 0]]];   // дно и стенки отдельно — внутрь можно класть вещи
      for (let k = 0; k < N; k++) { const a = k / N * TAU; out.push([CBOX(2 * R * Math.sin(Math.PI / N) + .02, H, .03), [Math.sin(a) * R, H / 2 + .01, Math.cos(a) * R], new CANNON.Quaternion().setFromEuler(0, a, 0)]) }
      return out } },
  ticket: { name: 'Золотой лотерейный билет', cat: 'bytovoy', size: 1, mass: .2,
    build(g) { const gd = M(0xe8c04a), gd2 = M(0xb8892a), dk = M(0x5a3d12), wh = M(0xfff3c4);
      part(g, BOX(.36, .03, .21), gd, 0, .015, 0);
      for (const z of [-.1, .1]) part(g, BOX(.36, .032, .012), gd2, 0, .016, z);         // рамка
      for (const x of [-.175, .175]) part(g, BOX(.012, .032, .21), gd2, x, .016, 0);
      part(g, BOX(.1, .033, .1), wh, -.1, .016, 0);                       // защитный слой — не стёрт
      for (const [z, w] of [[-.05, .14], [-.01, .11], [.03, .16]]) part(g, BOX(w, .034, .014), dk, .07, .017, z);   // надписи
      part(g, new THREE.CylinderGeometry(.03, .03, .035, 5), dk, -.1, .018, 0) },   // звезда-печать
    shapes: () => [[CBOX(.36, .03, .21), [0, .015, 0]]] },
  cleaver: { name: 'Тесак мясника', cat: 'posuda', size: 1, mass: .9,
    build(g) { const st = M(0xb8bec6), st2 = M(0x8f969e), r1 = M(RUST[0]), wd = M(0x4a2e1c), riv = M(0xd9d9d9);
      part(g, BOX(.26, .03, .17), st, -.06, .015, 0);                    // лезвие лежит плашмя
      part(g, BOX(.26, .032, .02), st2, -.06, .016, .085);               // кромка
      part(g, BOX(.06, .033, .05), r1, -.13, .016, -.03); part(g, BOX(.04, .033, .04), r1, .0, .016, .04);   // ржавчина
      part(g, BOX(.035, .034, .035), M(0x222222), -.16, .017, -.055);    // дырка у обуха
      part(g, BOX(.16, .045, .045), wd, .14, .0225, -.03);               // рукоять
      for (const x of [.1, .18]) part(g, BOX(.015, .047, .015), riv, x, .0235, -.03) },
    shapes: () => [[CBOX(.26, .03, .17), [-.06, .015, 0]], [CBOX(.16, .045, .045), [.14, .0225, -.03]]] },
  fishbone: { name: 'Скелет большой рыбы', cat: 'bones', size: 1, mass: .4,
    build(g) { const b = M(0xe9e0c6), b2 = M(0xc4b692);
      part(g, BOX(.5, .03, .03), b, 0, .03, 0);                          // хребет
      for (let k = 0; k < 7; k++) { const x = -.15 + k * .055, l = .16 - Math.abs(k - 3) * .015;
        for (const s of [-1, 1]) part(g, BOX(.015, .02, l), b2, x, .025, s * (l / 2 + .01), s * .35) }   // рёбра
      part(g, BOX(.13, .07, .12), b, .29, .035, 0); part(g, BOX(.05, .04, .08), b2, .37, .025, 0);   // голова
      part(g, BOX(.025, .03, .025), M(0x2a2a2a), .31, .072, .03);        // глазница
      for (const s of [-1, 1]) part(g, BOX(.12, .02, .03), b, -.29, .02, s * .04, s * .6) },   // хвост
    shapes: () => [[CBOX(.5, .05, .1), [0, .03, 0]], [CBOX(.15, .07, .12), [.3, .035, 0]], [CBOX(.12, .03, .14), [-.29, .02, 0]]] },
  tv: { name: 'Плазменный телевизор', cat: 'tehnika', size: 2, mass: 4, foot: [2, 1],
    build(g) { const fr = M(0x1b1c20), sc = M(0x2c3440), cr = M(0x8fa3b8), st = M(0x3a3c42);
      part(g, BOX(.36, .03, .22), st, 0, .015, 0); part(g, BOX(.07, .12, .05), st, 0, .09, -.02);   // подставка
      part(g, BOX(.92, .56, .07), fr, 0, .43, 0);                                                   // корпус
      part(g, BOX(.84, .48, .01), sc, 0, .43, .036);                                                // экран
      for (const [x, y, l, r] of [[-.1, .5, .3, .5], [.05, .4, .26, -.7], [-.2, .36, .18, .2]]) part(g, BOX(l, .012, .012), cr, x, y, .042, 0, 0, r);   // трещины
      part(g, BOX(.05, .015, .012), M(0x5fe07a), .38, .17, .036) },                                 // лампочка
    shapes: () => [[CBOX(.36, .03, .22), [0, .015, 0]], [CBOX(.08, .12, .06), [0, .09, -.02]], [CBOX(.92, .56, .07), [0, .43, 0]]] },
  fridgeDoor: { name: 'Дверца холодильника', cat: 'tehnika', size: 2, mass: 4, foot: [2, 1],
    build(g) { const w = M(0xe8e6dc), w2 = M(0xc9c6b8), in_ = M(0xd4dbe0), h = M(0x9aa3ab), r1 = M(RUST[0]);
      part(g, BOX(1.1, .08, .56), w, 0, .04, 0);                                  // лежит плашмя, наружной стороной вверх
      part(g, BOX(1.1, .03, .5), in_, 0, -.0, 0);                                 // уплотнитель и внутренняя сторона
      part(g, BOX(.5, .035, .05), h, .1, .095, .2);                               // ручка
      part(g, BOX(.012, .082, .56), w2, -.2, .04, 0);                             // стык морозилки
      for (const [x, z] of [[-.45, -.2], [.4, .15]]) part(g, BOX(.07, .082, .05), r1, x, .041, z) },   // ржавые сколы
    shapes: () => [[CBOX(1.1, .1, .56), [0, .045, 0]]] },
  fridge: { name: 'Холодильник без дверцы', cat: 'tehnika', size: 4, mass: 14, foot: [2, 1], heavy: 'Не поднять — только тащить волоком', drag: true,
    build(g) { const w = M(0xe8e6dc), w2 = M(0xbdb9aa), in_ = M(0xd4dbe0), sh = M(0xa9b4bc), dk = M(0x6d7479), r1 = M(RUST[0]);
      const L = 1.16, W = .62, H = .6;                                            // лежит на спине, открытой стороной вверх
      part(g, BOX(L, .05, W), w, 0, .025, 0);                                     // спинка (теперь — дно)
      for (const z of [-1, 1]) part(g, BOX(L, H, .04), w, 0, H / 2, z * (W / 2 - .02));   // бока
      for (const x of [-1, 1]) part(g, BOX(.05, H, W), w2, x * (L / 2 - .025), H / 2, 0);  // верх и низ
      part(g, BOX(.04, H - .1, W - .08), w2, -.18, H / 2, 0);                     // перегородка морозилки
      for (const x of [.05, .3]) part(g, BOX(.02, .02, W - .1), sh, x, .3, 0);    // полки-решётки
      part(g, BOX(L - .12, .01, W - .09), in_, 0, .055, 0);
      part(g, BOX(.2, .1, .3), dk, .42, .1, 0);                                   // ящик для овощей
      for (const [x, z] of [[-.4, .31], [.3, -.31], [.5, .31]]) part(g, BOX(.1, .12, .01), r1, x, .2, z) },
    shapes: () => { const L = 1.16, W = .62, H = .6; return [[CBOX(L, .05, W), [0, .025, 0]], [CBOX(L, H, .04), [0, H / 2, -(W / 2 - .02)]], [CBOX(L, H, .04), [0, H / 2, W / 2 - .02]],
      [CBOX(.05, H, W), [-(L / 2 - .025), H / 2, 0]], [CBOX(.05, H, W), [L / 2 - .025, H / 2, 0]]] } },
  plank: { name: 'Доска с дырками', cat: 'stroy', size: 2, mass: 1.4, foot: [2, 1], breaks: true, brokeMsg: 'Доска сломана пополам', chips: ['#9a6a3c', '#6f4a28', '#c9a27a'],
    pieces: [['plankHalf', [-.23, 0, 0]], ['plankHalf', [.23, 0, 0], Math.PI]],
    build(g) { for (const x of [-.23, .23]) { const h = new THREE.Group(); h.position.x = x; if (x > 0) h.rotation.y = Math.PI; g.add(h); plankHalfMesh(h) } },
    shapes: () => [[CBOX(.92, .06, .22), [0, .03, 0]]] },
  plankHalf: { name: 'Обломок доски', cat: 'stroy', size: 1, mass: .7,
    build(g) { plankHalfMesh(g) },
    shapes: () => [[CBOX(.46, .06, .22), [0, .03, 0]]] },
  chairFrame: { name: 'Каркас двухместного кресла', cat: 'mebel', size: 4, mass: 5, foot: [2, 2], breaks: true, brokeMsg: 'Каркас разобран: два подлокотника и спинка', chips: ['#7a4e2c', '#5a3a20', '#a8784c'],
    pieces: [['chairArm', [0, 0, -.5], 0, [0, 0, -1]], ['chairArm', [0, 0, .5], 0, [0, 0, 1]], ['chairBack', [-.33, 0, 0], 0, [-1, 0, 0]]],
    build(g) { for (const z of [-.5, .5]) { const a = new THREE.Group(); a.position.z = z; g.add(a); chairArmMesh(a) } const b = new THREE.Group(); b.position.x = -.33; g.add(b); chairBackMesh(b) },
    shapes: () => [...[-.5, .5].flatMap(z => CHAIR_ARM_SH().map(([s, o]) => [s, [o[0], o[1], o[2] + z]])), ...CHAIR_BACK_SH().map(([s, o]) => [s, [o[0] - .33, o[1], o[2]]])] },
  chairArm: { name: 'Подлокотник кресла', cat: 'mebel', size: 2, mass: 1.6,
    build(g) { chairArmMesh(g) }, shapes: () => CHAIR_ARM_SH() },
  chairBack: { name: 'Спинка кресла', cat: 'mebel', size: 2, mass: 1.6,
    build(g) { chairBackMesh(g) }, shapes: () => CHAIR_BACK_SH() },
  pot: { name: 'Глиняный горшок', cat: 'glina', size: 1, mass: 2, breaks: true, brokeMsg: 'Горшок раскололся — внутри что-то есть!', chips: ['#b8643a', '#8e4a28', '#d98b5a'],
    pieces: [['potHalf', [0, 0, 0], 0, [0, 0, -1]], ['potHalf', [0, 0, 0], Math.PI, [0, 0, 1]]], drops: ['seal'],
    build(g) { for (const ry of [0, Math.PI]) { const h = new THREE.Group(); h.rotation.y = ry; g.add(h); potHalfMesh(h) } },
    shapes: () => [[new CANNON.Cylinder(.17, .22, .44, 10), [0, .22, 0]]] },
  potHalf: { name: 'Черепок горшка', cat: 'glina', size: 1, mass: .8,
    build(g) { potHalfMesh(g) },
    shapes: () => [[CBOX(.42, .44, .2), [0, .22, -.1]]] },
  seal: { name: 'Каменная печать со звездой', cat: 'story', size: 1, mass: 3,
    build(g) { const c = M(0x8a6a4a), c2 = M(0x6b5038), pat = M(0x5e8a6e), dk = M(0x3a2a1c);
      part(g, new THREE.CylinderGeometry(.26, .27, .13, 16), c, 0, .065, 0);
      part(g, new THREE.CylinderGeometry(.22, .22, .008, 16), c2, 0, .133, 0);                       // поле печати
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; part(g, BOX(.032, .008, .19), dk, Math.sin(a) * .07, .14, Math.cos(a) * .07, a) }   // звезда
      part(g, new THREE.TorusGeometry(.235, .012, 4, 16), dk, 0, .137, 0, 0, Math.PI / 2);               // ободок
      for (const [x, z, w] of [[.16, -.09, .08], [-.17, .11, .07], [.03, .2, .06]]) part(g, BOX(w, .134, w), pat, x, .066, z) },   // патина
    shapes: () => [[new CANNON.Cylinder(.26, .27, .13, 12), [0, .065, 0]]] },
  trashBag: { name: 'Синий мусорный пакет', cat: 'bytovoy', size: 2, mass: 1.5, breaks: true, brokeMsg: 'Пакет порвался — из него посыпался мусор', chips: ['#2d55a8', '#1a1a22', '#4a74c8'],
    pieces: [], drops: () => bagDrops(3),
    build(g) { const b = M(0x2d55a8), b2 = M(0x24478e), b3 = M(0x3a66bd), k = M(0x1a1a22);   // набитый мешок: круглый, осевший книзу, с горловиной и узлом
      const ball = (r, c, x, y, z, sx, sy, sz) => { const m = part(g, new THREE.IcosahedronGeometry(r, 1), c, x, y, z); m.scale.set(sx, sy, sz) };
      ball(.29, b, 0, .24, 0, 1, .82, .92);                               // основной ком
      ball(.2, b3, -.12, .2, .1, 1, .9, 1); ball(.19, b2, .14, .19, -.1, 1, .95, 1);   // выпирающее содержимое
      ball(.15, k, -.21, .2, -.03, .45, .9, 1.1); ball(.15, k, .2, .17, .07, .45, .85, 1.1); ball(.13, k, .02, .15, -.21, 1.1, .85, .45);   // почерневшие бока — пятнами по плёнке
      part(g, new THREE.CylinderGeometry(.05, .13, .14, 7), b2, 0, .45, 0);   // горловина собрана
      part(g, new THREE.IcosahedronGeometry(.05, 0), b, 0, .53, 0);
      part(g, BOX(.05, .11, .04), b, .04, .58, 0, 0, 0, .6); part(g, BOX(.05, .1, .04), b, -.04, .58, 0, 0, 0, -.6) },   // ушки узла
    shapes: () => [[CBOX(.56, .44, .5), [0, .22, 0]], [CBOX(.14, .16, .14), [0, .5, 0]]] },
});
function plankHalfMesh(g) {                                    // половина доски: торец со сломом наружу, дырки от гвоздей и сучков
  const w = M(0x8e6236), d = M(0x5a3d20), hole = M(0x1e1611), nail = M(0x9aa3ab);
  part(g, BOX(.46, .06, .22), w, 0, .03, 0);
  for (const z of [-.07, .02, .08]) part(g, BOX(.4, .004, .008), d, -.01, .061, z);   // волокна
  for (const [x, z, r] of [[-.12, -.04, .045], [.08, .05, .035], [.15, -.06, .025]]) part(g, new THREE.CylinderGeometry(r, r, .062, 6), hole, x, .03, z);   // дырки
  part(g, BOX(.012, .05, .012), nail, -.03, .085, .07);              // торчащий гвоздь
  for (const [z, l] of [[-.08, .05], [0, .03], [.07, .06]]) part(g, BOX(l, .06, .06), w, .23 + l / 2 - .02, .03, z);   // рваный край слома
}
function chairArmMesh(g) {                                     // боковина кресла: подлокотник, две ножки и царга — лежит в плоскости X–Y
  const w = M(0x7a4e2c), w2 = M(0x5a3a20);
  part(g, BOX(.66, .06, .09), w, 0, .5, 0);                          // подлокотник
  for (const x of [-.28, .28]) part(g, BOX(.07, .47, .07), w2, x, .235, 0);   // ножки
  part(g, BOX(.5, .06, .05), w2, 0, .16, 0);                         // царга
  part(g, BOX(.07, .04, .1), w, .3, .53, 0);                         // закруглённый край
}
const CHAIR_ARM_SH = () => [[CBOX(.66, .06, .09), [0, .5, 0]], [CBOX(.07, .47, .07), [-.28, .235, 0]], [CBOX(.07, .47, .07), [.28, .235, 0]], [CBOX(.5, .06, .05), [0, .16, 0]]];
function chairBackMesh(g) {                                    // спинка двухместного кресла: три стойки и три длинные перекладины — в плоскости Z–Y
  const w = M(0x7a4e2c), w2 = M(0x5a3a20);
  for (const z of [-.47, 0, .47]) part(g, BOX(.07, .78, .07), w2, 0, .39, z);
  for (const y of [.3, .52, .74]) part(g, BOX(.05, .07, .98), w, 0, y, 0);
}
const CHAIR_BACK_SH = () => [[CBOX(.07, .78, .07), [0, .39, -.47]], [CBOX(.07, .78, .07), [0, .39, .47]], [CBOX(.07, .78, .07), [0, .39, 0]], [CBOX(.05, .5, .98), [0, .52, 0]]];
function potHalfMesh(g) {                                      // половина горшка (сторона −z): стенки из граней, срез закрыт тёмной глиной
  const c = M(0xb8643a), c2 = M(0x8e4a28), c3 = M(0xd98b5a), N = 7;
  for (let k = 0; k <= N; k++) { const a = Math.PI / 2 + k / N * Math.PI, prof = [[.04, .16, .08], [.13, .21, .1], [.23, .22, .1], [.32, .17, .08], [.39, .11, .06], [.43, .14, .03]];   // пузатый, с горлышком и отогнутым краем   // [высота, радиус, высота слоя]
    for (const [y, r, h] of prof) part(g, BOX(2 * r * Math.sin(Math.PI / (2 * N)) + .015, h, .03), y > .35 ? c3 : c, Math.sin(a) * r, y, Math.cos(a) * r, a) }
  part(g, new THREE.CylinderGeometry(.16, .16, .03, 12, 1, false, Math.PI / 2, Math.PI), c2, 0, .015, 0);   // дно
  part(g, BOX(.4, .4, .012), c2, 0, .22, -.005);                     // срез
  part(g, BOX(.05, .05, .006), M(0x3a2a1c), .08, .3, -.24);          // узор
}
function bagDrops(n) {                                         // что выпадает из пакета: случайный однoблочный мусор из последней таблицы находок (может повторяться)
  const P = (LOOTS[LOOT_V] || LOOTS[1]).items.filter(([t, r]) => r === 'earn' && TYPES[t].size === 1 && !TYPES[t].breaks), sum = P.reduce((a, e) => a + e[2], 0), out = [];
  for (let k = 0; k < n; k++) { let q = Math.random() * sum; for (const e of P) if ((q -= e[2]) < 0) { out.push(e[0]); break } }
  return out;
}
/* укрупнить вещь целиком (модель и физику) — когда в игре она оказалась мелковата. Физика — только из коробок (CBOX) */
function grow(type, k) {
  const T = TYPES[type], b = T.build, sh = T.shapes;
  T.build = g => { const s = new THREE.Group(); s.scale.setScalar(k); g.add(s); b(s) };
  T.shapes = () => sh().map(([s, o, q]) => [CBOX(s.halfExtents.x * 2 * k, s.halfExtents.y * 2 * k, s.halfExtents.z * 2 * k), o.map(v => v * k), q]);
  if (T.pieces) T.pieces = T.pieces.map(([t, o, ...r]) => [t, o.map(v => v * k), ...r]);   // части при разломе — на свои места в крупной вещи
}
grow('cushion', 1.3);                                          // 55 см и толще
grow('cleaver', 1.45);                                         // лезвие ~38 см
for (const t of ['chairFrame', 'chairArm', 'chairBack']) grow(t, 1.5);   // двухместное кресло: ~1×1,6 м, доски шире и толще
for (const t of ['fridge', 'fridgeDoor', 'plank', 'plankHalf']) grow(t, 1.35);   // холодильник ~1,6 м в длину, дверца под него; доска ~1,25 м, толще и шире
/* ---------- освещение по блокам (как в Minecraft) ----------
   в каждой клетке мира хранится уровень света 0..15. Небо светит сверху и слабеет с глубиной — ниже SKY_D слоёв полный мрак.
   фонарь — источник 15, свет теряет LA за клетку воздуха, а в толщу земли уходит с потерей LS за блок.
   грани блоков красятся по вершинам: каждая вершина берёт среднее из четырёх клеток перед гранью — получаются мягкие переходы */
const SKY_D = 7, LA = 4, LS = 4, NL = BOT + 3;            // слои -1..BOT+1
const LG = new Float32Array(N * N * NL);
const OUTL = new Float32Array(2 * NL * N);                   // свет лишайника на внешнем срезе (там клетки вне сетки)
const li = (i, j, z) => (z + 1) * N * N + j * N + i;
const solidAt = (i, j, z) => z >= 0 && (z > BOT || hasB(i, j, z));
const skyAt = z => 15 * Math.max(0, Math.min(1, 1 - (z + 1) / SKY_D));
function Lget(i, j, z) {
  if (z < 0) return 15; if (z > BOT + 1) return 0;
  if (i < 0 || j < 0) return i >= N || j >= N ? skyAt(z) : 0;   // за задними стенками ничего не видно; срез расширения участка — под небом
  if (i >= N || j >= N) return Math.max(skyAt(z), LG[li(Math.min(i, N - 1), Math.min(j, N - 1), z)], i >= N && j < N ? OUTL[(z + 1) * N + j] : j >= N && i < N ? OUTL[NL * N + (z + 1) * N + i] : 0);   // открытый срез участка
  return LG[li(i, j, z)];
}
const brOf = l => Math.pow(Math.max(0, Math.min(15, l)) / 15, 2);   // уровень -> яркость (в линейном цвете)
function lightSources() {
  const out = [];
  for (const t of trash) { const L = TYPES[t.type].light; if (!L || !t.active || !t.body) continue;
    if (t.held) { out.push([Math.floor(CH.x), Math.floor(CH.z), Math.floor(-(CH.y + .9) / BH), L]); continue }   // в руках — светит там, где стоит Кирью
    const p = t.body.position; out.push([Math.floor(p.x), Math.floor(p.z), Math.floor(-(p.y + .05) / BH), L]) }
  for (const L of SHOP.lamps) out.push([Math.floor(L.x), Math.floor(L.z), Math.floor(-L.y / BH), 15]);
  if (BAG.lit > 0) out.push([Math.floor(BAG.lp.x), Math.floor(BAG.lp.z), Math.floor(-(BAG.lp.y + .6) / BH), BAG.lit]);   // рабочий свет у расстеленного мешка   // фонарь в лавке (видно через открытый бок)
  return out;
}
function computeLight(src) {
  LG.fill(0); const q = [];
  const push = (i, j, z, v) => { const k = li(i, j, z); if (v > LG[k] + .01) { LG[k] = v; q.push(i, j, z) } };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let z = -1; z <= BOT + 1 && !solidAt(i, j, z); z++) push(i, j, z, skyAt(z));   // небо в открытых колодцах
  decoLight(push, OUTL);                                      // светящийся лишайник
  for (const [i0, j0, z0, L] of src) {                      // источник не должен «гаснуть» в стене или за краем: ищем ближайший воздух
    let i = Math.max(0, Math.min(N - 1, i0)), j = Math.max(0, Math.min(N - 1, j0)), z = Math.max(-1, Math.min(BOT, z0));
    if (solidAt(i, j, z)) { const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [i + a, j + b]).find(([a, b]) => a >= 0 && b >= 0 && a < N && b < N && !solidAt(a, b, z));
      if (nb) [i, j] = nb; else while (z > -1 && solidAt(i, j, z)) z-- }
    push(i, j, z, L) }
  for (let h = 0; h < q.length; h += 3) {
    const i = q[h], j = q[h + 1], z = q[h + 2], v = LG[li(i, j, z)], sol = solidAt(i, j, z);
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const ni = i + a, nj = j + b, nz = z + c; if (ni < 0 || nj < 0 || ni >= N || nj >= N || nz < -1 || nz > BOT + 1) continue;
      const ns = solidAt(ni, nj, nz);
      if (sol && !ns) continue;                               // свет не выходит из земли обратно в воздух
      push(ni, nj, nz, v - (sol ? LS : ns ? 0 : LA)) }        // грань блока освещена воздухом перед ней
  }
}
// грани BoxGeometry: +x, -x, +y, -y, +z, -z; ось y мира — это слои наоборот
const FACE_AX = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]];
function shadeChunk(ch) {                                   // цвет вершины = свет перед гранью (среднее 4 клеток) × поправка грани
  const col = ch.mesh.geometry.attributes.color, arr = col.array; let changed = false;
  ch.faces.forEach((fc, n) => { const [ax, sg] = FACE_AX[fc.f];
    const dl = [0, 0, 0]; dl[ax === 0 ? 0 : ax === 2 ? 1 : 2] = ax === 1 ? -sg : sg;
    const fi = fc.i + dl[0], fj = fc.j + dl[1], fz = fc.z + dl[2];
    for (let q = 0; q < 4; q++) { const v = n * 4 + q, px = fc.p[q * 3], py = fc.p[q * 3 + 1], pz = fc.p[q * 3 + 2];
      const su = [px > 0 ? 1 : -1, pz > 0 ? 1 : -1, py > 0 ? -1 : 1];
      const s0 = ax === 0 ? [0, su[1], su[2]] : ax === 1 ? [su[0], su[1], 0] : [su[0], 0, su[2]];
      const A = [s0[0], 0, 0], B = [0, s0[1], 0], C = [0, 0, s0[2]];
      const t1 = ax === 0 ? B : A, t2 = ax === 1 ? B : C;
      const l = (Lget(fi, fj, fz) + Lget(fi + t1[0], fj + t1[1], fz + t1[2]) + Lget(fi + t2[0], fj + t2[1], fz + t2[2]) + Lget(fi + t1[0] + t2[0], fj + t1[1] + t2[1], fz + t1[2] + t2[2])) / 4;
      const br = brOf(l) * FACE_K[fc.f];
      if (Math.abs(arr[v * 3] - br) > .002) { arr[v * 3] = arr[v * 3 + 1] = arr[v * 3 + 2] = br; changed = true } } });
  if (changed) col.needsUpdate = true;
}
function setHighlight(set) {                                 // подсветить блоки из набора "i,j,z"
  const key = [...set].sort().join(';');
  for (const ch of chunks) { if (!ch) continue; const mine = ch.faces.some(f => set.has(f.key));
    if (!mine && !ch.hlKey) continue; const k = mine ? key : ''; if (k === ch.hlKey) continue; ch.hlKey = k;
    const at = ch.mesh.geometry.attributes.hl; ch.faces.forEach((f, n) => at.array.fill(set.has(f.key) ? 1 : 0, n * 4, n * 4 + 4)); at.needsUpdate = true }
}
function lightAt(x, y, z) {                                  // плавная яркость в точке мира (для мусора, персонажа, частиц)
  const gi = x - .5, gj = z - .5, gz = -y / BH - .5, i0 = Math.floor(gi), j0 = Math.floor(gj), z0 = Math.floor(gz), fx = gi - i0, fy = gj - j0, fz = gz - z0;
  let l = 0;
  for (const [a, wa] of [[0, 1 - fx], [1, fx]]) for (const [b, wb] of [[0, 1 - fy], [1, fy]]) for (const [c, wc] of [[0, 1 - fz], [1, fz]]) {
    const ii = i0 + a, jj = j0 + b, zz = z0 + c;
    l += wa * wb * wc * (solidAt(ii, jj, zz) && ii >= 0 && jj >= 0 && ii < N && jj < N ? Lget(ii, jj, zz) * .7 : Lget(ii, jj, zz)) }
  const b = brOf(l); return SHOP.revealed && y > SHOP.floor - .2 && y < SHOP.ceil && inShopRoom(x, z) ? Math.max(b, .32) : b;   // в шатре не бывает совсем темно
}
function dimGroup(o, br, store) {                            // умножаем цвета материалов на яркость (светящиеся части не трогаем)
  o.traverse(m => { if (!m.isMesh) return; for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
    if (!mat || !mat.color || mat.userData.glow) continue;
    if (!store.has(mat)) store.set(mat, mat.color.clone());
    mat.color.copy(store.get(mat)).multiplyScalar(br) } });
}
let lightKey = '';
const chBase = new Map();
function updateLight() {
  const src = lightSources(), key = JSON.stringify(src);
  for (const z of chunkDirty) buildChunk(z);
  if (lightDirty || key !== lightKey || chunkDirty.size) { lightDirty = false; lightKey = key; perf.lightN++; computeLight(src); for (const ch of chunks) if (ch) shadeChunk(ch); shadeChunk(EXT); shadeStall(); shadeDeco(); shadeWorms() }
  chunkDirty.clear();
  for (const t of trash) if (t.g.visible) { const p = t.g.position, br = lightAt(p.x, p.y + .15, p.z);
    if (t.br === undefined || Math.abs(t.br - br) > .004) { t.br = br; if (!t.base) t.base = new Map(); dimGroup(t.g, br, t.base) } }
  for (const p of PANELS.values()) { const br = lightAt(p.i + .5, panTop(p.z) + .15, p.j + .5);   // висящие панели — освещены как вещи (иначе слишком яркие и полосатые)
    if (p.br === undefined || Math.abs(p.br - br) > .004) { p.br = br; if (!p.base) p.base = new Map(); dimGroup(p.g, br, p.base) } }
  { const mb = Math.min(1.7, .45 + 2.5 * lightAt(MERCH.x, SHOP.floor + .7, MERCH.z));
    if (shopG.br === undefined || Math.abs(shopG.br - mb) > .004) { shopG.br = mb; dimGroup(shopG.userData.mer.root, mb, merBase) } }
  const cb = Math.max(.05, .5 * BAG.k, lightAt(CH.x, CH.y + .8, CH.z)) * (HOUSE.under ? .62 : 1);   // под полом дома — в тени    // Кирью совсем не пропадает во тьме — виден силуэт и огонёк каски
  if (CH.br === undefined || Math.abs(CH.br - cb) > .004) { CH.br = cb; dimGroup(chG, cb, chBase) }
}
function removeTrash(t) { scene.remove(t.g); if (t.body) world.removeBody(t.body); trash.splice(trash.indexOf(t), 1) }

/* ---------- сетка: габариты предмета в мире и высота пола под ним ---------- */
function worldBox(t, pos) {                                  // AABB предмета, если его центр стоит в pos (поворот — текущий)
  const q = new THREE.Quaternion(t.body.quaternion.x, t.body.quaternion.y, t.body.quaternion.z, t.body.quaternion.w);
  const b = new THREE.Box3(), v = new THREE.Vector3();
  for (const x of [t.local.min.x, t.local.max.x]) for (const y of [t.local.min.y, t.local.max.y]) for (const z of [t.local.min.z, t.local.max.z])
    b.expandByPoint(v.set(x, y, z).applyQuaternion(q).add(pos));
  return b;
}
function floorUnder(minX, maxX, minZ, maxZ) {               // самый высокий верх блока под прямоугольником
  let y = -Infinity;
  for (let a = 0; a < ACT.length; a++) { const [i, j] = ACT[a]; if (maxX > i + .001 && minX < i + .999 && maxZ > j + .001 && minZ < j + .999) y = Math.max(y, floorY(a)) }
  return y === -Infinity ? floorY(0) : y;
}

/* ---------- тень под предметом, пока его держат: показывает, куда он упадёт ---------- */
// пиксельный овал, повёрнутый вместе с предметом: у банки — кружок, у трубы — длинный овал
const shC = document.createElement('canvas'); shC.width = shC.height = 16;
{ const x = shC.getContext('2d'); x.fillStyle = '#000'; for (let yy = 0; yy < 16; yy++) for (let xx = 0; xx < 16; xx++) { const u = (xx + .5 - 8) / 8, v = (yy + .5 - 8) / 8; if (u * u + v * v <= 1) x.fillRect(xx, yy, 1, 1) } }
const shTex = new THREE.CanvasTexture(shC); shTex.magFilter = shTex.minFilter = THREE.NearestFilter; shTex.generateMipmaps = false;
const shGeo = new THREE.PlaneGeometry(1, 1); shGeo.rotateX(-Math.PI / 2);
const shadow = new THREE.Mesh(shGeo, new THREE.MeshBasicMaterial({ map: shTex, color: 0x000000, transparent: true, opacity: .38, depthWrite: false })); shadow.visible = false; scene.add(shadow);
// «след» предмета на полу: повёрнутый прямоугольник по его собственным осям (а не рамка вокруг него)
function footprint(t, pos) {
  const q = new THREE.Quaternion(t.body.quaternion.x, t.body.quaternion.y, t.body.quaternion.z, t.body.quaternion.w);
  const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q); ax.y = 0; if (ax.lengthSq() < 1e-3) ax.set(1, 0, 0); ax.normalize();
  const az = new THREE.Vector3(-ax.z, 0, ax.x), v = new THREE.Vector3();
  let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
  for (const x of [t.local.min.x, t.local.max.x]) for (const y of [t.local.min.y, t.local.max.y]) for (const z of [t.local.min.z, t.local.max.z]) {
    v.set(x, y, z).applyQuaternion(q); const a = v.dot(ax), b = v.dot(az); a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b) }
  const c = pos.clone().addScaledVector(ax, (a0 + a1) / 2).addScaledVector(az, (b0 + b1) / 2);
  return { c, ax, az, ha: (a1 - a0) / 2, hb: (b1 - b0) / 2 };
}
const extX = f => Math.abs(f.ax.x) * f.ha + Math.abs(f.az.x) * f.hb, extZ = f => Math.abs(f.ax.z) * f.ha + Math.abs(f.az.z) * f.hb;
function obbFloor(f, m = .03) {                            // самый высокий пол среди клеток, которые след реально задевает
  let y = -Infinity;
  for (let a = 0; a < ACT.length; a++) { const [i, j] = ACT[a], dx = i + .5 - f.c.x, dz = j + .5 - f.c.z;
    if (Math.abs(dx) >= .5 + extX(f) - m || Math.abs(dz) >= .5 + extZ(f) - m) continue;
    if (Math.abs(dx * f.ax.x + dz * f.ax.z) >= f.ha + .5 * (Math.abs(f.ax.x) + Math.abs(f.ax.z)) - m) continue;
    if (Math.abs(dx * f.az.x + dz * f.az.z) >= f.hb + .5 * (Math.abs(f.az.x) + Math.abs(f.az.z)) - m) continue;
    y = Math.max(y, floorY(a)) }
  if (y === -Infinity) { const a = ACT.findIndex(([i, j]) => f.c.x >= i && f.c.x < i + 1 && f.c.z >= j && f.c.z < j + 1); y = floorY(a < 0 ? 0 : a) }
  return y;
}
function placeShadow(f, floor) { return;   // настоящая тень от солнца заменила наклейку
  shadow.visible = true; shadow.rotation.y = Math.atan2(-f.ax.z, f.ax.x); shadow.scale.set(f.ha * 2, 1, f.hb * 2);
  shadow.position.set(f.c.x, floor + .004, f.c.z);
}

/* ---------- частицы ---------- */
const parts = []; const pGeo = new THREE.BoxGeometry(.045, .045, .045);
function burst(x, y, z, cols, n, up = 1) { const lb = Math.max(.02, lightAt(x, y + .1, z)); for (let k = 0; k < n; k++) { const m = new THREE.Mesh(pGeo, new THREE.MeshBasicMaterial({ color: cols[k % cols.length] })); m.material.color.multiplyScalar(lb);
  m.position.set(x + rnd(-.3, .3), y + rnd(-.05, .1), z + rnd(-.3, .3)); scene.add(m); parts.push({ m, v: new THREE.Vector3(rnd(-1.5, 1.5), rnd(1, 3.5) * up, rnd(-1.5, 1.5)), l: rnd(.4, .7) }) } }
function stepParts(dt) { for (let k = parts.length - 1; k >= 0; k--) { const p = parts[k]; p.v.y -= 12 * dt; p.m.position.addScaledVector(p.v, dt); p.l -= dt; if (p.l <= 0) { scene.remove(p.m); p.m.material.dispose(); parts.splice(k, 1) } } }
const CRUMB = { 'Т': ['#46823a', '#25562e', '#4d2b32', '#7a4836'], 'З': ['#ad7757', '#7a4841', '#4d2b32', '#341c27'], 'П': ['#8a5a44', '#5e3a33', '#3d2329', '#2a1820'], 'Г': ['#c06a4a', '#9a4a3a', '#6e3030', '#4a2026'], 'Б': ['#9aa3a8', '#6c757c', '#474e55', '#2c3136'], 'К': ['#a7b0b6', '#7d878e', '#565f66', '#363c42'], 'Р': ['#5fa04a', '#ad7757', '#7a4841', '#3d2329'], 'В': ['#6fb552', '#3f7a35', '#9a4a3a', '#4a2026'], 'Я': ['#5fa04a', '#4d2b32', '#7a4836', '#2a1820'] };

/* ---------- ввод ---------- */
const ray = new THREE.Raycaster();
const ndc = e => { const r = cv.getBoundingClientRect(); return new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1) };
function pick(e) {
  ray.setFromCamera(ndc(e), LC.k > .5 && LC.init ? LC.cam : cam);   // на лестнице смотрим через киношную камеру — и тапаем через неё
  const objs = [...chunks.filter(c => c && c.mesh.visible).map(c => c.mesh), ...trash.filter(t => t.g.visible).map(t => t.g), ...(shopG.visible ? [shopG] : []), KIT.g, KZ.g, PANG, ...((CH.held && CH.held.type === 'panel') || panLad() ? PGH.pool.filter(m => m.visible) : []), ...LGH.pool.filter(m => m.visible), CR.g];   // только видимые подсказки
  const h = ray.intersectObjects(objs, true)[0]; if (!h) return null;
  if (h.object.userData.chunk === undefined) return h;
  const p = h.point.clone().addScaledVector(h.face.normal, -.02), i = Math.floor(p.x), j = Math.floor(p.z), z = Math.floor(-p.y / BH), b = blocks.get(i + ',' + j + ',' + z);
  return b ? { point: h.point, object: { userData: { kind: 'b', i, j, z, k: b.k } } } : null;
}
const grabs = new Map();   // перетаскивание пальцем «за шкирку» пока выключено — вернём как особую механику
/* невидимый джойстик: коснулся где угодно и повёл палец — персонаж идёт в ту сторону; короткий тап — применить инструмент */
const joy = { x: 0, y: 0, id: null, ox: 0, oy: 0, t0: 0, moved: false }, keys = new Set();
const JOY_R = 42;                                              // на сколько пикселей отвести палец для полной скорости
cv.addEventListener('pointerdown', e => { if (joy.id !== null) return; try { cv.setPointerCapture(e.pointerId) } catch (_) { }
  Object.assign(joy, { id: e.pointerId, ox: e.clientX, oy: e.clientY, t0: performance.now(), moved: false, x: 0, y: 0 }) });
cv.addEventListener('pointermove', e => { if (joy.id !== e.pointerId) return;
  let x = e.clientX - joy.ox, y = e.clientY - joy.oy; const l = Math.hypot(x, y);
  if (!joy.moved && l < 10) return; joy.moved = true;
  if (l > JOY_R) { joy.ox = e.clientX - x / l * JOY_R; joy.oy = e.clientY - y / l * JOY_R; x = x / l * JOY_R; y = y / l * JOY_R }   // центр «едет» за пальцем
  joy.x = x / JOY_R; joy.y = y / JOY_R });
const joyEnd = (e, cancel) => { if (joy.id !== e.pointerId) return;
  const tapLike = !joy.moved && performance.now() - joy.t0 < 400; joy.id = null; joy.x = joy.y = 0;
  if (tapLike && !cancel) tap(e) };
cv.addEventListener('pointerup', e => joyEnd(e, false));
cv.addEventListener('pointercancel', e => joyEnd(e, true));
addEventListener('keydown', e => { keys.add(e.code); if (e.code === 'Space' || e.code === 'KeyE') { e.preventDefault(); if (!e.repeat) act() } if (/Arrow|Key[WASD]/.test(e.code)) e.preventDefault();
  const n = '123456789'.indexOf(e.key); if (n >= 0 && TOOLS[n]) setTool(TOOLS[n]) });
addEventListener('keyup', e => keys.delete(e.code));
const faceTo = (x, z) => { const v = new THREE.Vector3(x - CH.x, 0, z - CH.z); if (v.lengthSq() > 1e-4) CH.face.copy(v.normalize()) };
function tap(e) {
  if (CH.state === 'ladder') { ladPlaceTap(pick(e)); return }
  const h = pick(e);
  if (h && h.object.userData.ghost) { const [i, j, z] = h.object.userData.ghost; if (!panOk(i, j, z) && !panReach(i, j, z)) placePanel(i, j, z); return }   // тап по подсвеченному месту — повесить панель
  if (h && h.object.userData.rack) { useRack(h.point.z); return }
  if (h && h.object.userData.lghost) { const g = h.object.userData.lghost; if (CH.held && CH.held.type === 'ladder' && !segOk(colById(g[0]), g[1])) ladPlace(...g); return }   // лестница — на подсвеченное место   // лестница у панели — на подсвеченное место
  if (h && h.object.userData.t && h.object.userData.t.mounted && CH.held) { ladTap(h.object.userData.t); return }   // с лестницей или панелью в руках — по повешенной лестнице: залезть
  if (CH.held && (CH.held.type === 'panel' || CH.held.type === 'ladder')) { dropItem(); return }   // тап мимо подсказки — положить панель или лестницу на пол
  if (h && h.object.userData.panel) { const p = PANELS.get(h.object.userData.panel);           // тап по висящей панели: перчаткой — снять
    if (p && tool === 'glove' && !CH.held) { takePanel(p); return }
    if (p && CH.held && CH.held.type === 'panel') { toast('Тапни по подсвеченному месту', 0); return } }
  if (h && h.object.userData.kz) { kzTalk(); return }
  if (h && h.object.userData.table) { tableTap(); return }
  if (h && h.object.userData.t && h.object.userData.t.mounted) { ladTap(h.object.userData.t); return }
  if (h && h.object.userData.crane) { if (crNear()) enterWinch(); else toast('Подойди к лебёдке — она у стойки крана', 0); return }
  if (h && h.object.userData.merchant) { if (nearShop()) openShop(); else toast('Надо подойти к лавке поближе', 0); return }
  const t = h && h.object.userData.t;
  if (t && t.active && !t.held) {                              // тап по предмету рядом — применить инструмент именно к нему
    const p = itemPt(t);
    if (Math.hypot(p.x - CH.x, p.z - CH.z) < 1 && Math.abs(p.y - CH.y) < 1) {
      if (CH.held && CH.held.hook && t !== CH.held) { faceTo(p.x, p.z); crAttach(t); return }   // крюк в руках — зацепить
      if (tool === 'glove' && !CH.held) { faceTo(p.x, p.z); grabItem(t); return }
      if (tool === 'bar') { if (CH.held) { busy(); return } if (!TYPES[t.type].breaks) { shakeTool('bar'); return } faceTo(p.x, p.z); CH.swing = .3; breakTrash(t); return }
    }
  }
  const sp = !t && spotHit(h); if (sp && spotOpen(sp)) { useSpot(sp); return }   // тап по гнезду червей
  if (h && !t && tool === 'pick') {                            // тап по блоку, до которого достаём, — копаем его
    if (CH.held) { busy(); return }
    const { i, j, z } = h.object.userData, a = isAct(i, j);
    if (a >= 0 && diggable(a, z) && reach(a)) {
      if (a !== standCell()) { const [ci, cj] = ACT[a]; const v = new THREE.Vector3(ci + .5 - CH.x, 0, cj + .5 - CH.z); v.x = Math.abs(v.x) > Math.abs(v.z) ? Math.sign(v.x) : 0; v.z = v.x ? 0 : Math.sign(v.z); CH.face.copy(v) }
      digHit(a); return }
  }
  act();                                                       // иначе — инструмент в ту сторону, куда смотрит персонаж
}
function breakTrash(t) {
  const b = t.body, T0 = TYPES[t.type], q = b.quaternion, c = t.com;
  removeTrash(t);
  for (const [kind, o, ry = 0, push = [Math.sign(o[0]), 0, 0]] of T0.pieces) {   // части встают туда, где лежали в целом предмете, и разлетаются с лёгким толчком
    const p = b.pointToWorldFrame(new CANNON.Vec3(o[0] - c.x, o[1] - c.y, o[2] - c.z)), pq = q.mult(new CANNON.Quaternion().setFromEuler(0, ry, 0));
    const h = makeTrash(kind, p.x, p.y, p.z, 0, -1); h.g.quaternion.set(pq.x, pq.y, pq.z, pq.w); h.g.updateMatrixWorld(true);
    activate(h); const dir = q.vmult(new CANNON.Vec3(...push)), hv = TYPES[kind].heavy ? .5 : 1;
    h.body.velocity.set(dir.x * 1.1 * hv, 1.2 * hv + .2, dir.z * 1.1 * hv);
  }
  if (T0.drops) {                                              // контейнер: внутри что-то было — вываливается из середины
    const list = typeof T0.drops === 'function' ? T0.drops() : T0.drops;
    list.forEach((kind, k) => { const a = k / list.length * 6.28 + Math.random(), h = makeTrash(kind, b.position.x + Math.cos(a) * .12, b.position.y + .15 + k * .08, b.position.z + Math.sin(a) * .12, rnd(0, 6.28), -1);
      activate(h); h.body.velocity.set(Math.cos(a) * .9, 1.6, Math.sin(a) * .9); h.body.angularVelocity.set(rnd(-3, 3), rnd(-3, 3), rnd(-3, 3)) });
  }
  const p = b.position; burst(p.x, p.y + .1, p.z, T0.chips || ['#8a4b2a', '#a35a2c', '#5f7f9e', '#c9d3dc'], 22, .8);
  haptic('heavy'); toast(T0.brokeMsg || 'Сломал: ' + T0.name.toLowerCase(), 2);
}

/* ---------- тост и карта ---------- */
/* ---------- реплики Кирью: всё, что раньше было всплывашкой, теперь говорит он сам ----------
   чёрное квадратное окошко с пиксельным текстом над головой, текст печатается по буквам.
   очередь: реплика держится, пока не дочитана (минимум ~1 с, если ждут следующие); одинаковые склеиваются в «×2»;
   важные (p = 2: находки, покупки, сообщения) встают вперёд подсказок (p = 0); в очереди не больше 4 — лишние подсказки выкидываются */
{ const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@500&display=swap'; document.head.append(l)
  const st = document.createElement('style'); st.textContent = `
.say{position:absolute;left:0;top:0;z-index:4;max-width:min(240px,70vw);padding:7px 10px 8px;background:#0b0b0d;color:#f4f1e8;
  font:500 14px/1.25 "Pixelify Sans","Press Start 2P",ui-monospace,Menlo,Consolas,monospace;letter-spacing:.02em;
  box-shadow:0 0 0 2px #f4f1e8,0 0 0 4px #0b0b0d,0 6px 14px rgba(0,0,0,.45);pointer-events:none;transform-origin:50% 100%;white-space:pre-wrap;word-break:break-word}
.say::after{content:'';position:absolute;left:calc(50% + var(--tx,0px) - 6px);bottom:-10px;width:0;height:0;border:6px solid transparent;border-top:6px solid #f4f1e8;border-bottom:0}
.say::before{content:'';position:absolute;left:calc(50% + var(--tx,0px) - 3px);bottom:-5px;width:6px;height:5px;background:#0b0b0d;z-index:1}
.say .n{color:#f2c14e;margin-left:6px}.say .r{color:transparent}
.say.in{animation:sayin .16s steps(3) both}.say.out{animation:sayout .14s steps(2) both}
@keyframes sayin{from{transform:translateY(6px) scale(.6);opacity:0}}@keyframes sayout{to{transform:translateY(-4px) scale(.8);opacity:0}}
`; document.head.append(st) }
const SAY = { q: [], cur: null, el: null, pos: new THREE.Vector3() };
const TOASTS = [];                                             // последние подсказки (для тестов)
function toast(s, p = 1) {
  s = String(s); TOASTS.push(s); if (TOASTS.length > 30) TOASTS.shift();
  if (SAY.cur && SAY.cur.s === s) { SAY.cur.n++; SAY.cur.end = Math.max(SAY.cur.end, performance.now() + 900); sayText(); return }
  const same = SAY.q.find(m => m.s === s); if (same) { same.n++; same.p = Math.max(same.p, p); return }
  const m = { s, p, n: 1 }; let k = SAY.q.findIndex(o => o.p < p); if (k < 0) k = SAY.q.length; SAY.q.splice(k, 0, m);
  while (SAY.q.length > 4) { let w = 0; SAY.q.forEach((o, i) => { if (o.p <= SAY.q[w].p) w = i }); SAY.q.splice(w, 1) }   // лишняя — самая неважная из поздних
  if (!SAY.cur) sayNext();
}
function sayText() { const c = SAY.cur; if (!c) return; const [a, r, n] = SAY.el.children; a.textContent = c.s.slice(0, c.shown); r.textContent = c.s.slice(c.shown); n.textContent = c.n > 1 ? '×' + c.n : '' }   // ненапечатанный хвост прозрачный — окошко сразу своего размера и не растёт
function sayNext() {
  if (SAY.el) { const old = SAY.el; old.classList.remove('in'); old.classList.add('out'); setTimeout(() => old.remove(), 160); SAY.el = null }
  const m = SAY.q.shift(); SAY.cur = m || null; if (!m) return;
  const el = document.createElement('div'); el.className = 'say in'; el.style.visibility = 'hidden'; /* покажем, когда встанет над головой */ el.append(document.createElement('span'), document.createElement('span'), document.createElement('span')); el.children[1].className = 'r'; el.lastChild.className = 'n';
  document.body.append(el); SAY.el = el;
  m.t0 = performance.now(); m.shown = 0; m.read = 1100 + m.s.length * 55; m.end = m.t0 + Math.min(4200, m.read);
  sayText(); stepSay();
}
function stepSay() {
  const c = SAY.cur; if (!c) return; const now = performance.now();
  const n = Math.min(c.s.length, Math.floor((now - c.t0) / 22)); if (n !== c.shown) { c.shown = n; sayText() }   // печатаем по буквам
  const typed = c.t0 + c.s.length * 22, end = SAY.q.length ? Math.max(c.t0 + 1000, Math.min(c.end, typed + 700)) : c.end;
  if (now > end) return sayNext();
  const el = SAY.el; if (!el || !SAY.ready) return;            // до первого кадра модели и камеры ещё нет
  KIRYU.head.getWorldPosition(SAY.pos); SAY.pos.y += .55; SAY.pos.project(VCAM);
  const W = innerWidth, H = innerHeight, bw = el.offsetWidth, bh = el.offsetHeight;
  let x = (SAY.pos.x * .5 + .5) * W, y = (-SAY.pos.y * .5 + .5) * H;
  const cx = Math.max(bw / 2 + 8, Math.min(W - bw / 2 - 8, x)), cy = Math.max(bh + 70, Math.min(H - 20, y));
  el.style.setProperty('--tx', Math.max(-bw / 2 + 12, Math.min(bw / 2 - 12, x - cx)) + 'px');
  el.style.left = Math.round(cx - bw / 2) + 'px'; el.style.top = Math.round(cy - bh - 12) + 'px'; el.style.visibility = '';   // позиция — через left/top, чтобы анимация появления (transform) её не сбивала
}
const mapwrap = document.getElementById('mapwrap'), mapbtn = document.getElementById('mapbtn'), mapclose = document.getElementById('mapclose');
icon(XI, { k: '#10141f', x: '#e9f0ee' }, mapclose);
// окно карты — рулетка участков, собирается в конце файла (ей нужны оплата и сохранение)

/* ---------- предмет в руке: движение по сетке, без прохода сквозь блоки ---------- */
function stepHeld(g) {
  const t = g.t, b = t.body, cur3 = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
  const bq = new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w).slerp(g.q, .25);   // плавно доворачиваем
  b.quaternion.set(bq.x, bq.y, bq.z, bq.w); b.angularVelocity.set(0, 0, 0);
  // плавно идём к пальцу, но не быстрее 0.2 клетки за кадр
  const want = new THREE.Vector3(g.target.x - cur3.x, 0, g.target.z - cur3.z); if (want.length() > .2) want.setLength(.2);
  const nx = cur3.clone().add(want);
  // не даём выйти за края ямы — по реальному следу предмета
  let f = footprint(t, nx);
  if (f.c.x - extX(f) < PIT0) nx.x += PIT0 - (f.c.x - extX(f)); if (f.c.x + extX(f) > PIT1) nx.x -= f.c.x + extX(f) - PIT1;
  if (f.c.z - extZ(f) < PIT0) nx.z += PIT0 - (f.c.z - extZ(f)); if (f.c.z + extZ(f) > PIT1) nx.z -= f.c.z + extZ(f) - PIT1;
  f = footprint(t, nx);
  const lift = .03, need = obbFloor(f) + lift + (nx.y - worldBox(t, nx).min.y);
  if (need > cur3.y + .005) {
    // впереди выступ: сначала плавно поднимаемся на месте, и только потом едем дальше
    nx.x = cur3.x; nx.z = cur3.z; nx.y = cur3.y + Math.min(.04, need - cur3.y);
  } else nx.y = cur3.y + (need - cur3.y) * .25;                  // вниз — тоже плавно
  b.position.set(nx.x, nx.y, nx.z); b.velocity.set(0, 0, 0);
  const ff = footprint(t, nx); placeShadow(ff, obbFloor(ff));
}
/* страховка: если предмет всё же оказался внутри блока — аккуратно ставим его на пол без вращения */
function depenetrate(t) {
  // срабатывает, только если СЕРЕДИНА предмета оказалась внутри блока; край, свисающий со ступеньки, — это нормально
  const b = t.body; if (b.sleepState === CANNON.Body.SLEEPING) return;
  const c = new CANNON.Vec3(); for (const o of b.shapeOffsets) c.vadd(o, c); c.scale(1 / b.shapeOffsets.length, c);
  const w = b.pointToWorldFrame(c);
  const a = ACT.findIndex(([i, j]) => w.x >= i && w.x < i + 1 && w.z >= j && w.z < j + 1); if (a < 0) return;
  const f = floorY(a); if (w.y >= f - .03) return;
  b.updateAABB(); b.position.y += f + .01 - b.aabb.lowerBound.y; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
}

/* ---------- контур мусора: 1 пиксель тёмной обводки, чтобы предметы не сливались в куче ----------
   отдельный проход рисует каждый предмет своим «номером» в скрытую картинку, потом граница номеров
   закрашивается тёмным — у ближнего к камере предмета, поэтому в куче видно, кто сверху */
const idRT = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthTexture: new THREE.DepthTexture(1, 1) });
const ID_BLOCK = new THREE.MeshBasicMaterial({ color: 0x000000 });
const DECO_ID = new THREE.MeshBasicMaterial({ color: new THREE.Color(253 / 255, 0, 0) }), MERCH_ID = new THREE.MeshBasicMaterial({ color: new THREE.Color(254 / 255, 0, 0) }), KZ_ID = new THREE.MeshBasicMaterial({ color: new THREE.Color(251 / 255, 0, 0) });
const olMat = new THREE.ShaderMaterial({
  uniforms: { tId: { value: idRT.texture }, tD: { value: idRT.depthTexture }, px: { value: new THREE.Vector2(1, 1) } },
  transparent: true, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D tId, tD; uniform vec2 px; varying vec2 vUv;
    float idAt(vec2 u){ return floor(texture2D(tId, u).r * 255. + .5); }
    void main(){
      float me = idAt(vUv); if (me < .5) discard;
      float dm = texture2D(tD, vUv).r; bool e = false;
      for (int k = 0; k < 4; k++) {
        vec2 o = k == 0 ? vec2(px.x, 0.) : k == 1 ? vec2(-px.x, 0.) : k == 2 ? vec2(0., px.y) : vec2(0., -px.y);
        float n = idAt(vUv + o);
        if (n != me && (n < .5 || texture2D(tD, vUv + o).r > dm + 1e-5)) e = true;
      }
      if (!e) discard;
      gl_FragColor = vec4(.07, .05, .09, 1.);
    }` });
const olScene = new THREE.Scene(); { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), olMat); q.frustumCulled = false; olScene.add(q) }
function drawOutlines() {
  const saved = [];
  let lo = 1e9, hi = 0; for (const v of d) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
  const vis = [];
  for (const c of chunks) if (c) { saved.push([c.mesh, c.mesh.material]); c.mesh.material = ID_BLOCK; const z = c.mesh.userData.chunk; if (c.mesh.visible && (z < lo - 1 || z > hi + 1) && z > SHOP.z1 + 1) { c.mesh.visible = false; vis.push(c.mesh) } }
  shopG.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = o.userData.merchant ? MERCH_ID : DECO_ID } });
  houseG.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = DECO_ID } });
  KIT.g.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = DECO_ID } });
  KZ.g.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = o.userData.kz ? KZ_ID : DECO_ID } });   // Кудзуя-сан обведён, как Кирью
  saved.push([EXT.mesh, EXT.mesh.material]); EXT.mesh.material = ID_BLOCK;
  saved.push([BAG.flat, BAG.flat.material]); BAG.flat.material = BAG.idMat;
  for (const o of BAG.hl) { saved.push([o, o.material]); o.material = DECO_ID }
  BAG.hroll.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = DECO_ID } });
  BAG.bun.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = DECO_ID } });
  [...new Set([...BAG.items.map(it => it.t), ...(BAG.drag ? [BAG.drag.t] : [])])].forEach((t, k) => { if (!t.idMat) t.idMat = new THREE.MeshBasicMaterial(); t.idMat.color.setRGB((235 + k) / 255, 0, 0);   // вещи в мешке и в пальцах — свои номера
    t.g.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = t.idMat } }) });
  const uv = under.visible; under.visible = false;
  trash.forEach((t, k) => { if (!t.idMat) t.idMat = new THREE.MeshBasicMaterial();
    t.idMat.color.setRGB((k % 250 + 1) / 255, 0, 0);
    t.g.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = t.idMat } }) });
  { let k = trash.length; for (const p of PANELS.values()) { if (!p.idMat) p.idMat = new THREE.MeshBasicMaterial(); p.idMat.color.setRGB((k++ % 250 + 1) / 255, 0, 0);   // висящие панели — одним цветом, как вещи:
    p.g.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = p.idMat } }) } }                                                 // иначе обводка рисует каждую доску
  chG.traverse(o => { if (o.isMesh) { saved.push([o, o.material]); o.material = CH_ID } });
  const shV = shadow.visible; shadow.visible = false; for (const p of parts) p.m.visible = false;
  const dm = [DECO.moss, DECO.lich, WORM.mesh]; for (const m of dm) m.visible = false;   // мох, лишайник и черви обводки не получают
  renderer.setRenderTarget(idRT); renderer.clear(); renderer.render(scene, VCAM); renderer.setRenderTarget(null);
  for (let i = saved.length - 1; i >= 0; i--) saved[i][0].material = saved[i][1]; for (const m of vis) m.visible = true; under.visible = uv; shadow.visible = shV; for (const p of parts) p.m.visible = true; for (const m of dm) m.visible = true;
  renderer.autoClear = false; renderer.render(olScene, cam); renderer.autoClear = true;
}

/* ---------- персонаж (заглушка: Кирью Нагасаки в рабочей форме и каске) ----------
   ходит джойстиком; у обрыва останавливается и смотрит вниз, у стенки — смотрит вверх;
   если продолжать держать джойстик в ту сторону — прыгает вниз или залезает */
const CH = { held: null, x: PC + .5, z: PC + .5, y: 0, face: new THREE.Vector3(0, 0, 1), state: 'walk', t: 0, vy: 0, anim: null, walkT: 0, moving: false, land: 0, swing: 0, yaw: 0 };
const R = .22, SPEED = 1.5;
const G_UP = new THREE.Vector3(-1, 0, -1).normalize();          // «вверх по экрану» на полу
const cellAt = (x, z) => ACT.findIndex(([i, j]) => x >= i && x < i + 1 && z >= j && z < j + 1);
const charCell = () => cellAt(CH.x, CH.z);
const standCell = () => { const a = cellAt(CH.x, CH.z); return a >= 0 && Math.abs(CH.y - floorY(a)) < .3 ? a : -1 };   // клетка ямы, на полу которой стоим (а не высоко над ней — на лестнице дома, в доме)
CH.y = floorY(cellAt(CH.x, CH.z));
function reach(a) {                                            // можно ли копать блок клетки a, стоя там, где стоим
  const c = standCell(); if (c < 0) return false; if (a === c) return true;
  if (floorY(a) <= floorY(c) + .01) return false;              // соседняя клетка должна быть выше — это стенка перед нами
  const [i, j] = ACT[a], dx = Math.max(i - CH.x, 0, CH.x - (i + 1)), dz = Math.max(j - CH.z, 0, CH.z - (j + 1));
  return Math.hypot(dx, dz) < R + .5;                          // до стенки — до половины блока
}
const chG = new THREE.Group(), chBody = new THREE.Group(); chG.add(chBody); scene.add(chG);
const CH_ID = new THREE.MeshBasicMaterial({ color: new THREE.Color(252 / 255, 0, 0) });
const KIRYU = createKiryu(THREE);   // модель и позы — в kiryu.js
{ chBody.add(KIRYU.root); KIRYU.root.traverse(o => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0xf4f9e8) o.material.userData.glow = true });
  chG.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true }) }
const chP = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Cylinder(.22, .22, 1.45, 8), collisionFilterGroup: G_CHAR, collisionFilterMask: G_TRASH });
world.addBody(chP);


function digCell(a) {
  const [i, j] = ACT[a], z = d[a], b = blocks.get(i + ',' + j + ',' + z), k = b ? b.k : 'З';
  removeBlock(i, j, z); burst(i + .5, -z * BH, j + .5, CRUMB[k] || CRUMB[k[0]] || CRUMB['З'], 16);
  d[a]++; LOG.dug = (LOG.dug || 0) + 1; ensureBodies(); settle(); updateTrash(); haptic('light'); CH.swing = .3;
  if (z >= 1) SMS.unlock('stranger');                         // начали второй слой — СМС с неизвестного номера
  if (!SHOP.revealed && ACT.some(([ci, cj], q) => cj === PIT0 && ci >= SHOP.i0 && ci < SHOP.i1 && d[q] > SHOP.z0)) revealShop();
}
/* удар киркой: с киркой 2×2 (покупка навсегда, GAME.pk) вскрывает весь квадрат 2×2 ямы, в котором клетка, — только клетки на том же слое */
function digHit(a) {
  const z = d[a]; digCell(a); if (!GAME.pk) return;
  const [i, j] = ACT[a], qi = (i - PIT0) >> 1, qj = (j - PIT0) >> 1;
  ACT.forEach(([ci, cj], q) => { if (q !== a && (ci - PIT0) >> 1 === qi && (cj - PIT0) >> 1 === qj && d[q] === z && z < DIG) digCell(q) });
}
function busy() { shakeTool(tool); toast('Руки заняты — сначала поставь ' + (CH.held.type === 'lantern' ? 'фонарь' : 'предмет')) }
function act() {
  if (!tool) { haptic('warn'); return }
  if (CH.state === 'bag') return;
  if (CH.state === 'ladder') { ladPlaceTap(null); return }
  if (CH.state === 'winch') { leaveWinch(); return }
  if (CH.held && CH.held.hook) { const t = nearItem(x => !x.hook && !x.mounted); if (t) crAttach(t); else dropItem(); return }   // крюк: за ближнюю вещь или отпустить
  if (!CH.held && crNear()) { enterWinch(); return }
  if (CH.state === 'jump' || CH.state === 'fall') return;
  if (CH.held && CH.held.type === 'ladder') { const L = ladAhead(); if (L) { ladPlace(...L); return } if (tool === 'glove' && rackNear()) { useRack(); return } }   // на подсвеченное место
  if (CH.held && CH.held.type === 'panel') { const P = panelAhead(); if (P) { placePanel(...P); return } if (tool === 'glove' && rackNear()) { useRack(); return } }
  if (CH.held && CH.held.type === 'tin') { const s = spotAhead(); if (s && s.state) { useSpot(s); return } }   // пустую банку — к разрыхлённым червям
  if (tool === 'glove') {                                      // перчатка: поднять предмет перед собой или поставить тот, что в руках
    if (CH.held) { if (CH.held.type !== 'ladder' && CH.held.type !== 'panel' && !CH.drag && nearTable(.6)) putOnTable(); else dropItem(); return }
    const t = nearItem(t => !TYPES[t.type].heavy) || nearItem(t => true), lt = !t && ladderInReach(), pn = !t && !lt && panelInReach();
    if (t) grabItem(t); else if (rackNear()) useRack(); else if (lt) takeLadder(lt); else if (pn) takePanel(pn); else shakeTool('glove'); return }
  if (CH.held) { busy(); return }                              // руки заняты: ни копать, ни ломать
  if (tool === 'bar') {                                        // лом: ближайший ломаемый предмет перед персонажем
    const t = nearItem(t => TYPES[t.type].breaks); if (t) { CH.swing = .3; breakTrash(t) } else shakeTool('bar'); return }
  if (tool === 'trowel') { const s = spotAhead(); if (s && !s.state) loosen(s); else { shakeTool('trowel'); toast(s ? 'Уже разрыхлено — подставь консервную банку' : 'Лопатка рыхлит землю там, где на стенке черви') } return }
  const a = standCell(), nb = a < 0 ? -1 : cellAt(CH.x + CH.face.x * (R + .48), CH.z + CH.face.z * (R + .48));
  if (nb >= 0 && nb !== a && floorY(nb) > floorY(a) + .01) { if (diggable(nb, d[nb])) digHit(nb); else shakeTool('pick'); return }   // стенка перед нами
  if (a >= 0 && diggable(a, d[a])) { digHit(a); return }      // блок под ногами — после него падаем вниз
  shakeTool('pick');
}
function itemPt(t) {                                           // ближняя к персонажу точка предмета: у шины и скелета край намного ближе середины
  const b = t.body, L = t.local, v = b.pointToLocalFrame(new CANNON.Vec3(CH.x, CH.y + .4, CH.z));
  v.set(Math.min(L.max.x, Math.max(L.min.x, v.x)), Math.min(L.max.y, Math.max(L.min.y, v.y)), Math.min(L.max.z, Math.max(L.min.z, v.z)));
  return b.pointToWorldFrame(v);
}
function charHits(t) {                                         // предмет задевает Кирью?
  const p = itemPt(t); return Math.hypot(p.x - CH.x, p.z - CH.z) < .25 && p.y > CH.y - .05 && p.y < CH.y + 1.45;
}
function nearItem(ok) {                                        // ближайший найденный предмет перед персонажем, до которого достаём
  let best = null, bd = .95;
  for (const t of trash) { if (!t.active || !t.body || t.held || !ok(t)) continue; const p = itemPt(t), dx = p.x - CH.x, dz = p.z - CH.z, dist = Math.hypot(dx, dz);
    if (Math.abs(p.y - CH.y) < .9 && dist < bd && dx * CH.face.x + dz * CH.face.z > -.1) { bd = dist; best = t } }
  return best;
}
/* перчатка: предмет поднимается к груди и едет вместе с персонажем; повторное действие ставит его перед собой */
function grabItem(t) {
  if (CR.att && (t === CR.att.t || t.hook)) crDetach();          // взял груз или сам крюк — крюк отцепился
  if (TYPES[t.type].drag) { startDrag(t); return }               // не поднять — тащит волоком
  const hv = TYPES[t.type].heavy; if (hv) { shakeTool('glove'); haptic('warn'); toast(hv === true ? 'Слишком тяжёлая — даже не сдвинуть' : hv); return }
  const b = t.body; t.held = true; CH.held = t; t.hinted = false; CH.grip = null; CH.up = 0; CH.upW = 0; CH.upAsk = 0;
  { const L = t.local, a = (L.max.z - L.min.z) > (L.max.x - L.min.x) * 1.15 ? ZR : 0, b = a ? 0 : ZR, f = r => holdFreeAt(t, CH.x, CH.y, CH.z, CH.yaw, r) || upFreeAt(t, CH.x, CH.y, CH.z, CH.yaw, r);
    t.carryRot = f(a) || !f(b) ? a : b }   // длинную сторону — поперёк себя; поперёк здесь не помещается — вдоль. Дальше так и держит
  b.type = CANNON.Body.KINEMATIC; b.collisionResponse = false; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.updateMassProperties();   // в руках никого не расталкивает
  CH.swing = 0; haptic('medium'); toast('Взял: ' + TYPES[t.type].name.toLowerCase(), 0);
}
for (const k in TYPES) if (!CATS[TYPES[k].cat]) console.warn('У вещи без категории:', k);   // новая вещь — не забудь cat
const PRICE = { tin: 1, coffee: 2, beer: 1, glass: 1, milk: 1, pipeHalf: 4, wormTin: 5, tireQuarter: 1, skeleton: 1, skull: 1, skelChest: 1, skelLegs: 1, beam: 1, brick: 1, radiator: 4, slipper: 1, boot: 2, coal: 2, gold: 12, rug: 1, cushion: 1, basin: 3, ticket: 5, cleaver: 3, fishbone: 1, tv: 8, fridgeDoor: 5, fridge: 10, plankHalf: 1, chairArm: 2, chairBack: 2, potHalf: 1, seal: 15, trashBag: 2 };   // сколько монет даёт торговец за кусочек мусора
function heldFree(x, y, z, sell) {                             // можно ли держать предмет в этой точке
  const inPit = x > PIT0 + .12 && x < PIT1 - .12 && z > PIT0 + .12 && z < PIT1 - .12;
  const inSh = SHOP.revealed && inShopRoom(x, z, .08) && y > SHOP.floor + .06 && y < (z > PIT0 - 1 ? SHOP.door : SHOP.ceil) - .08 && !shopHit(x, z, y);   // в лавке: под подзором у входа, внутри — до потолка
  return ((inPit || inSh) && !solidAt(Math.floor(x), Math.floor(z), Math.floor(-y / BH)) && !panSolid(x, y, z, .06)) || outerHoldFree(x, y, z);
}
function poseFree(t, x, y, z, yaw, sell) {                    // весь предмет (его углы и середины сторон) не в стене и не за краем
  const c = Math.cos(yaw), s = Math.sin(yaw), L = t.local, m = .06;
  for (const lx of [L.min.x + m, 0, L.max.x - m]) for (const lz of [L.min.z + m, 0, L.max.z - m])
    if (!heldFree(x + lx * c + lz * s, y, z - lx * s + lz * c, sell)) return false;
  return true;
}
/* ---------- как Кирью держит вещь ----------
   вещь — жёстко перед ним: ближней гранью вплотную к животу (не сквозь него), повёрнута вместе с телом, не крутится.
   Длинное держит поперёк себя; если поперёк не влезает — вдоль. Руки берутся за бока вещи (широкую — обнимает за ближний край).
   Вещь упёрлась в стенку — дальше не идёт и Кирью: он останавливается, а не протаскивает её сквозь землю (лестницу в руках
   это не касается — с ней по-прежнему подходят к стенке вплотную и лезут) */
function holdBox(t, rot) {                                     // габариты вещи в системе Кирью (x — вбок, z — вперёд) при повороте rot
  const L = t.local, c = Math.cos(rot), s = Math.sin(rot); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const lx of [L.min.x, L.max.x]) for (const lz of [L.min.z, L.max.z]) { const x = lx * c + lz * s, z = -lx * s + lz * c;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z) }
  return { x0, x1, z0, z1 };
}
const HOLD_GAP = .05;                                          // зазор между животом и вещью
function holdAt(t, x, y, z, yaw, rot) {                         // где окажется центр вещи, если Кирью стоит в (x, y, z) и смотрит по yaw
  const hb = holdBox(t, rot), f = R + HOLD_GAP - hb.z0, up = t.local.max.y - t.local.min.y;
  return { x: x + Math.sin(yaw) * f, y: y + .95 + up * .3, z: z + Math.cos(yaw) * f, yaw: yaw + rot, hb, f };
}
function holdFreeAt(t, x, y, z, yaw, rot = t.carryRot || 0) { const p = holdAt(t, x, y, z, yaw, rot); return poseFree(t, p.x, p.y, p.z, p.yaw, !!PRICE[t.type]) }
const holdBlocks = t => !!t;                                   // упирается ли Кирью вещью в стенки (лестницей тоже — с ней, как со всем, поднимает над головой)
/* ---------- вещь над головой ----------
   упёрся вещью в стенку или в край участка — Кирью поднимает её над головой и идёт дальше вплотную (как без вещи);
   впереди снова свободно — опускает к животу. Над головой вещь может чуть свисать за край участка — там пусто */
const UP_LIFT = 1.75;                                          // низ вещи над головой — над каской с фонарём (её верх — около 1,72 от ног); выше руки не дотянутся
function upAt(t, x, y, z, yaw, rot) { const hh = (t.local.max.y - t.local.min.y) / 2, hb = holdBox(t, rot), f = .2 - (hb.z0 + hb.z1) / 2;   // над головой, а голова у Кирью вынесена вперёд
  return { x: x + Math.sin(yaw) * f, y: y + UP_LIFT + hh, z: z + Math.cos(yaw) * f, yaw: yaw + rot, hb, f, hh } }
function upPtFree(x, y0, y1, z) {                               // точка вещи над головой: не в земле, не в стеллаже, не сквозь пол и потолок дома
  const inD = INSIDE.some(r => inR(r, x, z, .05));
  if (inD && y1 > HF - .25 && y0 < HF + .05) return false;      // пол дома снизу
  if (y0 > HF - .2 && y1 > HF + 2.3) return false;              // потолок
  if (x > PIT0 - .45 && x < PIT1 + .45 && z > PIT0 - .45 && z < PIT1 + .45 && y1 < HF - .25)
    return !solidAt(Math.floor(x), Math.floor(z), Math.floor(-y0 / BH)) && !solidAt(Math.floor(x), Math.floor(z), Math.floor(-y1 / BH)) && !kitHit(x, z, y0) && !panSpan(x, y0, y1, z);
  return outerHoldFree(x, y0, z) && outerHoldFree(x, y1, z);
}
function upFreeAt(t, x, y, z, yaw, rot = t.carryRot || 0) {
  const p = upAt(t, x, y, z, yaw, rot), c = Math.cos(p.yaw), s = Math.sin(p.yaw), L = t.local, m = .06;
  for (const lx of [L.min.x + m, 0, L.max.x - m]) for (const lz of [L.min.z + m, 0, L.max.z - m])
    if (!upPtFree(p.x + lx * c + lz * s, p.y - p.hh, p.y + p.hh, p.z - lx * s + lz * c)) return false;
  return true;
}
const carryFreeAt = (t, x, y, z, yaw) => holdFreeAt(t, x, y, z, yaw) || upFreeAt(t, x, y, z, yaw);
/* можно ли шагнуть/повернуться в позу (x, z, yaw): перед собой свободно; или вещь уже целиком над головой и там свободно.
   Пока поднимает — стоит на месте (иначе вещь по пути вверх влезла бы в стенку). Застрял совсем — отпускаем, чтобы выбрался */
function carryMoveOk(t, x0, y0, z0, yaw0, x, y, z, yaw) {
  if (holdFreeAt(t, x, y, z, yaw)) return true;
  if ((CH.up || 0) >= .999 && upFreeAt(t, x, y, z, yaw)) return true;
  return !holdFreeAt(t, x0, y0, z0, yaw0) && !upFreeAt(t, x0, y0, z0, yaw0);
}
function carryPose(t, dt = 0) {
  if (CH.drag) return dragPose(t, dt);
  const b = t.body, sell = !!PRICE[t.type], yaw = CH.yaw;
  let rot = t.carryRot || 0, P = null;
  { const p = holdAt(t, CH.x, CH.y, CH.z, yaw, rot); if (poseFree(t, p.x, p.y, p.z, p.yaw, sell)) P = p }   // как взял — так и несёт: сам по себе не перехватывает (скелет не встаёт «за голову»)
  // перед собой не помещается — над голову (если там есть место); опускает, когда впереди свободно уже четверть секунды
  const upOk = holdBlocks(t) && CH.state === 'walk' && upFreeAt(t, CH.x, CH.y, CH.z, yaw, rot);
  CH.upAsk = Math.max(0, (CH.upAsk || 0) - dt);
  if ((!P || CH.upAsk > 0) && upOk) { CH.upW = 1; CH.upF = 0 } else if (P) { CH.upF = (CH.upF || 0) + dt; if (CH.upF > .25 || !upOk) CH.upW = 0 } else CH.upW = 0;
  if (CH.state !== 'walk') CH.upW = 0;
  CH.up = Math.max(0, Math.min(1, (CH.up || 0) + (CH.upW ? 1 : -1) * dt / .3));
  if (!P) {                                                    // застрял (взял вещь вплотную к стенке, спрыгнул): подтягиваем к себе / сдвигаем вдоль, как раньше
    const p = holdAt(t, CH.x, CH.y, CH.z, yaw, rot), fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (let k = 1; k >= 0 && !P; k -= .125) { const x = CH.x + fx * p.f * k, z = CH.z + fz * p.f * k; if (poseFree(t, x, p.y, z, p.yaw, sell)) P = { ...p, x, z } }
    if (!P) { const ax = Math.cos(p.yaw), az = -Math.sin(p.yaw);
      for (const sh of [.25, -.25, .5, -.5, .75, -.75]) if (poseFree(t, CH.x + ax * sh, p.y, CH.z + az * sh, p.yaw, sell)) { P = { ...p, x: CH.x + ax * sh, z: CH.z + az * sh }; break } }
    if (!P) P = { ...p, x: CH.x, z: CH.z };
  }
  t.carryRot = rot; CH.dropP = P;                            // куда ставить, если сейчас опустить
  if (CH.up > 0) {                                             // голова — препятствие: сначала поднимает перед лицом выше каски, потом переносит назад над головой
    const U = upAt(t, CH.x, CH.y, CH.z, yaw, rot), F = holdAt(t, CH.x, CH.y, CH.z, yaw, rot), u = CH.up, sm = k => k * k * (3 - 2 * k);
    const e0 = sm(Math.min(1, u / .3)), e1 = sm(Math.max(0, Math.min(1, (u - .25) / .4))), e2 = sm(Math.max(0, (u - .6) / .4));
    const out = .22 * e0 * (1 - e2);                               // три шага: отводит от лица (волосы торчат вперёд), поднимает выше каски, переносит над головой
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    P = { ...F, x: F.x + (U.x - F.x) * e2 + fx * out, y: F.y + (U.y - F.y) * e1, z: F.z + (U.z - F.z) * e2 + fz * out } }
  if (!sell && !t.hinted) { const p = holdAt(t, CH.x, CH.y, CH.z, yaw, rot);   // упёрся в окно лавки с тем, что не продаётся
    if (!poseFree(t, p.x, p.y, p.z, p.yaw, false) && poseFree(t, p.x, p.y, p.z, p.yaw, true)) { t.hinted = true; toast(t.type === 'pipe' ? 'Целиком не влезет — сначала разломай ломом' : TYPES[t.type].light ? 'Фонарь лучше оставить себе' : 'Это торговцу не нужно') } }
  b.position.set(P.x, P.y, P.z);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, P.yaw, 0));
  b.quaternion.set(q.x, q.y, q.z, q.w); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
  // за что берутся руки — в системе Кирью: бока вещи, а широкую — ближний край снизу; над головой — бока снизу
  const c = Math.cos(yaw), s = Math.sin(yaw), dx = P.x - CH.x, dz = P.z - CH.z, lx = dx * c - dz * s, lz = dx * s + dz * c, hb = P.hb;
  const ly = P.y - CH.y, hy = (t.local.max.y - t.local.min.y) / 2;
  if (hb.x1 - hb.x0 < .86) { const zg = Math.min(lz, .4); CH.grip = [[lx + hb.x0 - .015, ly - hy * (.15 + .85 * CH.up), zg], [lx + hb.x1 + .015, ly - hy * (.15 + .85 * CH.up), zg]] }
  else { const zg = lz + hb.z0 * (1 - CH.up) - .01; CH.grip = [[lx - .2, ly - hy * (.6 + .4 * CH.up), zg], [lx + .2, ly - hy * (.6 + .4 * CH.up), zg]] }
}
/* предмет провалился за карту: возвращаем его — он падает сверху ямы прямо на персонажа */
function lostItem(t) {
  const p = t.body.position, out = p.x < PIT0 - .2 || p.x > PIT1 + .2 || p.z < PIT0 - .2 || p.z > PIT1 + .2;
  if (inShopRoom(p.x, p.z) && p.y > SHOP.floor - .4) return false;   // в лавке на полу — на месте
  if (out) return p.y < -.5;                                    // за краем ямы — только если упала ниже верха стенок
  const a = cellAt(p.x, p.z); return a >= 0 ? p.y < floorY(a) - 1.2 : p.y < -(BOT + 1) * BH;   // в яме — только если провалилась сквозь пол своей клетки
}
function returnItem(t) {
  const b = t.body, now = performance.now(); t.retN = now - (t.retT || 0) < 8000 ? (t.retN || 0) + 1 : 1; t.retT = now;
  if (t.retN > 2) {                                              // опять провалилась — значит, под Кирью нечему её держать: роняем на середину ямы
    let a = 0; for (let k = 0; k < ACT.length; k++) if (Math.hypot(ACT[k][0] + .5 - PC, ACT[k][1] + .5 - PC) < Math.hypot(ACT[a][0] + .5 - PC, ACT[a][1] + .5 - PC)) a = k;
    b.position.set(ACT[a][0] + .5, floorY(a) + 1.2, ACT[a][1] + .5); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp(); t.falling = false; t.fallV = 0; return }
  b.position.set(CH.x, Math.min(1.5, CH.y + 9), CH.z);
  b.velocity.set(0, 0, 0); b.angularVelocity.set((Math.random() - .5) * 4, 0, (Math.random() - .5) * 4); b.wakeUp(); t.falling = false; t.fallV = 0;
  toast('Сверху что-то летит!');
}
function dropItem(here) {
  const t = CH.held; if (!t) return; const b = t.body;
  if (CH.drag && !here && Math.abs(t.drag.pose.p) > .22) { toast('Тут не отпустить — скатится. Дотащи до ровного', 0); haptic('warn'); return }
  if (CH.drag) { CH.drag = false; b.type = CANNON.Body.DYNAMIC; b.collisionResponse = true; b.updateMassProperties(); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp();
    t.held = false; CH.held = null; CH.grip = null; haptic('light'); sepCheck(t); wakeNear(t); return }        // ставим там, где держали (место уже проверено: не в стене и не за краем)
  if (!here && CH.up > 0 && CH.dropP) { b.position.set(CH.dropP.x, CH.dropP.y, CH.dropP.z); CH.up = 0; CH.upW = 0 }   // над головой — сначала опускает перед собой (или к ногам, если впереди стенка)
  b.type = CANNON.Body.DYNAMIC; b.collisionResponse = true; b.updateMassProperties(); b.velocity.set(CH.face.x * .4, 0, CH.face.z * .4); b.angularVelocity.set(0, 0, 0); b.wakeUp();
  t.held = false; CH.held = null; haptic('light');
  t.ghost = charHits(t); sepCheck(t); wakeNear(t);
}

/* ---------- волок: то, что не поднять (шина, холодильник), Кирью тащит по земле ----------
   вещь едет следом по тропе, которую Кирью прошёл сам (как змейка): ближний край — у рук, дальний — на тропе позади на длину вещи.
   Поэтому она заворачивает на площадках, ложится на пролёты лестницы к дому (и на крутой), проходит в дверь — там, где прошёл Кирью.
   Толкать можно только вдоль вещи: впереди обрыв или ступенька выше 0.45 — дальше не пускает. Ни прыгнуть, ни залезть, ни на лестницу.
   На склоне не отпустить — скатится */
const DRAG_SPEED = .35, DRAG_STEP = .46;
const dqy = a => new CANNON.Quaternion().setFromEuler(0, a, 0);
function dragSolid(x, y, z) {                                    // точка в стенке: блок ямы, стеллаж, стена дома
  if (y < -.1 && solidAt(Math.floor(x), Math.floor(z), Math.floor(-(y + .1) / BH))) return true;
  if (kitHit(x, z, y + .05) || crHit(x, z, y + .05)) return true;
  return y > HF - .5 && !INSIDE.some(r => inR(r, x, z, .05));
}
function dragCourse(t) {                                         // тянут за торец: курс — вдоль длинной стороны вещи, к ближнему к Кирью концу
  const b = t.body, L = t.local; let best = null;
  for (const [ax, ext] of [[new CANNON.Vec3(1, 0, 0), L.max.x - L.min.x], [new CANNON.Vec3(0, 1, 0), L.max.y - L.min.y], [new CANNON.Vec3(0, 0, 1), L.max.z - L.min.z]]) {
    const w = b.quaternion.vmult(ax), hl = Math.hypot(w.x, w.z); if (hl < .5) continue;   // эта ось смотрит вверх — не она
    const e = ext * hl; if (!best || e > best.e) best = { e, x: w.x / hl, z: w.z / hl } }
  if (!best) return Math.atan2(CH.x - b.position.x, CH.z - b.position.z);
  const s = (CH.x - b.position.x) * best.x + (CH.z - b.position.z) * best.z >= 0 ? 1 : -1; return Math.atan2(best.x * s, best.z * s);
}
function startDrag(t) {
  const b = t.body, a = dragCourse(t), rest = dqy(a).inverse().mult(b.quaternion), L = t.local;
  let u0 = Infinity, u1 = -Infinity, y0 = Infinity;              // габариты в курсе вещи: u — вдоль (к Кирью), y — низ
  for (const x of [L.min.x, L.max.x]) for (const y of [L.min.y, L.max.y]) for (const z of [L.min.z, L.max.z]) { const p = rest.vmult(new CANNON.Vec3(x, y, z)); u0 = Math.min(u0, p.z); u1 = Math.max(u1, p.z); y0 = Math.min(y0, p.y) }
  const ux = Math.sin(a), uz = Math.cos(a), len = u1 - u0, yb = b.position.y + y0, N = { x: b.position.x + ux * u1, z: b.position.z + uz * u1, y: yb };
  const trail = []; for (let k = 0; k <= 8; k++) { const s = len * k / 8; trail.push({ x: N.x - ux * (len - s), z: N.z - uz * (len - s), y: yb }) }   // тропа — пока сама вещь
  t.drag = { rest, u0, u1, len, bot: -y0, hN: Math.max(.25, Math.min(.55, Math.hypot(N.x - CH.x, N.z - CH.z))), trail, pose: null };
  t.held = true; CH.held = t; CH.drag = true; t.hinted = true; CH.grip = null; CH.up = 0; CH.upW = 0; CH.upAsk = 0;
  b.type = CANNON.Body.KINEMATIC; b.collisionResponse = true; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.updateMassProperties();   // толкает мелочь на пути
  t.drag.pose = dragSolve(t, CH.x, CH.z, CH.y) || { x: b.position.x, y: b.position.y, z: b.position.z, q: b.quaternion.clone(), N, trail, p: 0 };
  CH.swing = 0; haptic('medium'); toast('Тащу волоком: ' + TYPES[t.type].name.toLowerCase(), 0);
}
function dragSolve(t, kx, kz, ky) {                              // где будет вещь, если Кирью встанет в (kx, kz); null — так нельзя (dragSolve.why — почему)
  const D = t.drag, T0 = (D.pose && D.pose.trail) || D.trail, no = w => (dragSolve.why = w, null);
  if (ky === undefined) { const g = groundAt(kx, kz, CH.y); ky = g === null ? CH.y : g }
  const last = T0[T0.length - 1]; let dx = last.x - kx, dz = last.z - kz, l = Math.hypot(dx, dz); if (l < 1e-4) { dx = T0[T0.length - 1].x - T0[0].x; dz = T0[T0.length - 1].z - T0[0].z; l = Math.hypot(dx, dz) || 1 }
  const nx = kx + dx / l * D.hN, nz = kz + dz / l * D.hN, gn = groundAt(nx, nz, ky + .3), N = { x: nx, z: nz, y: gn === null ? ky : gn };   // сцепка: ближний край у рук
  let tr = T0.map(p => ({ ...p }));
  const prev = tr[tr.length - 2] || tr[0], ax = last.x - prev.x, az = last.z - prev.z, push = (N.x - last.x) * ax + (N.z - last.z) * az < -1e-6 && Math.hypot(ax, az) > 1e-6;
  if (push) {                                                    // толкает: вся вещь едет назад вдоль себя, дальний край — на новую землю
    const back = Math.hypot(N.x - last.x, N.z - last.z), f0 = tr[0], f1 = tr[1], fl = Math.hypot(f0.x - f1.x, f0.z - f1.z) || 1, ex = (f0.x - f1.x) / fl, ez = (f0.z - f1.z) / fl;
    const x = f0.x + ex * back, z = f0.z + ez * back, h = groundAt(x, z, f0.y + .3);
    if (h === null || Math.abs(h - f0.y) > DRAG_STEP || dragSolid(x, h + .1, z)) return no(1);   // впереди обрыв, ступенька или стенка
    tr.unshift({ x, z, y: h }); tr.pop() }
  if (Math.hypot(N.x - tr[tr.length - 1].x, N.z - tr[tr.length - 1].z) > .04 || !push) tr.push(N); else tr[tr.length - 1] = N;
  let acc = 0, k = tr.length - 1;                                // дальний край — на длину вещи позади по тропе
  for (; k > 0; k--) { const a = tr[k], b = tr[k - 1], sl = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); if (acc + sl >= D.len) { const w = (D.len - acc) / sl; tr = [{ x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, z: a.z + (b.z - a.z) * w }, ...tr.slice(k)]; break } acc += sl }
  if (k === 0) { const a = tr[0], b = tr[1] || N, sl = Math.hypot(a.x - b.x, a.z - b.z) || 1, rest = D.len - acc;   // тропа короче вещи — продолжаем по прямой
    tr[0] = { x: a.x + (a.x - b.x) / sl * rest, z: a.z + (a.z - b.z) / sl * rest, y: a.y } }
  const F = tr[0], hx = N.x - F.x, hz = N.z - F.z, hl = Math.hypot(hx, hz);
  if (hl < .05) return no(2);
  let lift = 0; for (let i = 1; i < tr.length - 1; i++) { const p = tr[i], w = ((p.x - F.x) * hx + (p.z - F.z) * hz) / (hl * hl), cy = F.y + (N.y - F.y) * w; lift = Math.max(lift, p.y - cy) }   // на перегибе — приподнять, чтобы не врезалась
  const a = Math.atan2(hx, hz), p = Math.atan2(N.y - F.y, hl), q = dqy(a).mult(new CANNON.Quaternion().setFromEuler(-p, 0, 0)).mult(D.rest);
  const w = -D.u0 / D.len, nrm = q.vmult(D.rest.inverse().vmult(new CANNON.Vec3(0, 1, 0)));
  const c = { x: F.x + hx * w + nrm.x * D.bot, y: F.y + (N.y - F.y) * w + lift + nrm.y * D.bot, z: F.z + hz * w + nrm.z * D.bot };
  return { x: c.x, y: c.y, z: c.z, q, N, trail: tr, p };
}
function dragPose(t, dt) {
  const b = t.body, P = t.drag.pose, k = 1 / Math.max(dt, 1e-3);
  b.velocity.set((P.x - b.position.x) * k, 0, (P.z - b.position.z) * k);   // скорость — чтобы мелочь на пути отталкивалась, а не протыкалась
  b.position.set(P.x, P.y, P.z); b.quaternion.copy(P.q); b.angularVelocity.set(0, 0, 0);
  { const fx = P.N.x - CH.x, fz = P.N.z - CH.z, l = Math.hypot(fx, fz); if (l > 1e-3) CH.face.set(fx / l, 0, fz / l) }   // смотрит на вещь
  // руки — за ближний край вещи, на высоте её верха (но не выше груди и не у самой земли)
  const c = Math.cos(CH.yaw), s = Math.sin(CH.yaw), n = itemPt(t), dx = n.x - CH.x, dz = n.z - CH.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
  let top = -Infinity; for (const sx of [t.local.min.x, t.local.max.x]) for (const sz of [t.local.min.z, t.local.max.z]) for (const sy of [t.local.min.y, t.local.max.y]) top = Math.max(top, P.q.vmult(new CANNON.Vec3(sx, sy, sz)).y);
  const gy = Math.max(.35, Math.min(.95, P.y + top - CH.y)), gz = Math.max(.25, Math.min(.55, lz)), gx = Math.max(-.15, Math.min(.15, lx));
  CH.grip = [[gx - .2, gy, gz], [gx + .2, gy, gz]];
}
/* ---------- дом на сваях над участком: постоянная часть мира, одинаковая для всех участков ----------
   схема из редактора: первый пролёт с правой стенки на площадку в дальнем углу, второй — вдоль задней правой стенки к дальнему углу,
   площадка вдоль задней левой стенки, крутой пролёт (два блока на клетку) — на балкон у левой лицевой стороны.
   пол дома — на 9 блоков выше стенок; проём только над верхней клеткой крутого пролёта (нижняя — под полом комнаты), вырез в ближнем к нам углу.
   стена с дверью стоит на блок глубже края проёма: крутой пролёт выходит на балкон, снаружи дома */
const LV = n => n * BH, HF = LV(9);
const inR = (r, x, z, m = 0) => x >= r[0] - m && x <= r[1] + m && z >= r[2] - m && z <= r[3] + m;   // r = [x0, x1, z0, z1]
/* где можно стоять: [x0, x1, z0, z1, высота(x, z)] — по точке, куда шагает край Кирью */
const SURF = [
  [-1.75, 2, -1.75, 5.75, () => 0], [2, 3, -1.75, 2, () => 0], [3, 5, 1, 2, () => 0], [3, 5.75, -1.75, -.05, () => 0],   // верх декоративных стенок и расширения за ними (кроме клеток под низкими пролётами)
  [5, 5.75, 1, 2, (x, z) => LV(2 - z)],                       // пролёт 1: клетка (5,1), вверх к дальней стенке
  [5, 5.75, .25, 1, () => LV(1)],                             // площадка (5,0)
  [1, 5, .25, 1, x => LV(6 - x)],                             // пролёт 2: вдоль дальней правой стенки, вверх к углу
  [.25, 1, .25, 3, () => LV(5)],                              // площадка вдоль дальней левой стенки
  [.25, 1, 3, 5, (x, z) => LV(5 + 2 * (z - 3))],              // крутой пролёт: по два блока на клетку, до пола дома
];
const WALL_Z = 4, DOOR_X = [1.6, 2.4];
const ROOM = [[.25, 5.75, .25, 3.75]];                          // комната: клетки z 0..3 целиком
const BALC = [[1, 3.85, 4.1, 5.75], [.25, 3.85, 5, 5.75]], DOOR = [1.65, 2.35, 3.7, 4.15];   // балкон снаружи стены с дверью
const INSIDE = [...ROOM, ...BALC, DOOR];
for (const r of INSIDE) SURF.push([...r, () => HF]);
const STEP_UP = .45;
{ // земля для предметов там, где можно ходить снаружи ямы: верх декоративных стенок и расширение за ними, по краю мира — бортик.
  // раньше этих тел не было: поставленная туда вещь проваливалась сквозь картинку и бесконечно «летела сверху»
  for (const [x0, x1, z0, z1] of [[-1.75, PIT0 - .45, -1.75, 6], [PIT0 - .45, 3, -1.75, PIT0 - 1], [3, 6, -1.75, -.05]]) wall(x0, x1, -.5, 0, z0, z1);
  wall(-1.9, -1.75, 0, .45, -1.9, 6); wall(-1.9, 6, 0, .45, -1.9, -1.75); wall(-1.75, PIT0 - .45, 0, .45, 6, 6.15); wall(6, 6.15, 0, .45, -1.75, -.05);
}                                           // на сколько можно шагнуть вверх-вниз (крутой пролёт круче обычного)
function outerSurfaces(x, z) { const s = []; for (const r of SURF) if (inR(r, x, z)) s.push(r[4](x, z)); return s }
function groundAt(x, z, yRef) {                                // на какой высоте стоять в точке; null — там пусто или не залезть
  const s = outerSurfaces(x, z), a = cellAt(x, z); if (a >= 0) s.push(floorY(a), ...panSurf(x, z));   // в яме — дно и навесные панели
  if (SHOP.revealed && inShopRoom(x, z) && yRef > SHOP.floor - 1 && yRef < SHOP.floor + 1.2) s.push(SHOP.floor);   // пол лавки
  if (!s.length) return null;
  let best = -Infinity; for (const h of s) if (h <= yRef + STEP_UP && h > best) best = h;
  if (best > -Infinity) return best;
  const lo = Math.min(...s); return lo - yRef < BH + .1 ? lo : null;
}
const underHouse = () => CH.y > .3 && CH.y < HF - .3 && cellAt(CH.x, CH.z) < 0;   // под полом дома
function outerHoldFree(x, y, z) {                              // держать предмет снаружи ямы: над лестницей, балконом, стенками, в доме
  const s = outerSurfaces(x, z); if (!s.length || kitHit(x, z, y) || crHit(x, z, y)) return false;
  if (y > HF - .2 && !INSIDE.some(r => inR(r, x, z, .05))) return false;   // сквозь стены дома
  return s.some(h => y > h + .15);
}
/* доски тёмного дуба: широкие, с тёмными стыками и прожилками (своя текстура, не из Майнкрафта) */
function plankTex(seed, base, dark, light) {
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(seed);
  for (let b = 0; b < 4; b++) { const sh = (rnd() - .5) * 18, col = n => `rgb(${n[0] + sh | 0},${n[1] + sh * .7 | 0},${n[2] + sh * .45 | 0})`;
    x.fillStyle = col(base); x.fillRect(0, b * 8, 32, 8);
    for (let k = 0; k < 5; k++) { x.fillStyle = col(rnd() < .5 ? dark : light); x.fillRect(rnd() * 32 | 0, b * 8 + 1 + (rnd() * 6 | 0), 5 + (rnd() * 12 | 0), 1) }
    x.fillStyle = `rgb(${dark[0] - 14},${dark[1] - 10},${dark[2] - 6})`; x.fillRect(0, b * 8 + 7, 32, 1);
    const j = (b * 13 + 5) % 32; x.fillRect(j, b * 8, 1, 7) }
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const WOOD = new THREE.MeshLambertMaterial({ map: plankTex(7, [74, 50, 28], [52, 34, 18], [92, 64, 38]) });
const WOOD_D = new THREE.MeshLambertMaterial({ map: plankTex(19, [54, 36, 20], [38, 25, 13], [68, 46, 26]) });
const houseG = new THREE.Group(); scene.add(houseG);
const TX = .5;                                                 // текстура: 1 клетка = 2 повтора по 32 пикселя
function hbox(x0, x1, y0, y1, z0, z1, mat = WOOD, rot = null, body = true, parent = houseG) {   // доска/брус; текстура тянется по размеру
  const w = x1 - x0, h = y1 - y0, dd = z1 - z0, g = new THREE.BoxGeometry(w, h, dd), uv = g.attributes.uv;
  const fs = [[dd, h], [dd, h], [w, dd], [w, dd], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * fs[f][0] / TX, uv.getY(i) * fs[f][1] / TX) }
  const m = new THREE.Mesh(g, mat); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); if (rot) m.rotation.set(...rot); parent.add(m);
  if (body) { const b = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G_BLOCK, collisionFilterMask: G_TRASH });
    b.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, dd / 2))); b.position.set(m.position.x, m.position.y, m.position.z);
    if (rot) b.quaternion.setFromEuler(...rot); world.addBody(b) }
  return m;
}
function wall(x0, x1, y0, y1, z0, z1) { const b = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G_BLOCK, collisionFilterMask: G_TRASH });   // невидимый бортик для предметов
  b.addShape(new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2))); b.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); world.addBody(b) }
function rail(x0, x1, z0, z1, y, alongX) {                     // перила: брус сверху и балясины
  hbox(x0, x1, y + .86, y + .96, z0, z1, WOOD);
  if (alongX) for (let x = x0 + .12; x < x1 - .05; x += .38) hbox(x - .03, x + .03, y, y + .86, z0 + .01, z1 - .01, WOOD_D, null, false);
  else for (let z = z0 + .12; z < z1 - .05; z += .38) hbox(x0 + .01, x1 - .01, y, y + .86, z - .03, z + .03, WOOD_D, null, false);
  wall(x0, x1, y, y + .96, z0, z1);
}
/* пролёт ступенек-дощечек на двух тетивах вдоль x или z, под ними невидимый скат для предметов.
   a0..a1 — откуда докуда по оси (снизу вверх), w0..w1 — ширина поперёк, y0 — высота внизу, rise — подъём, n — ступенек */
function flight(axis, a0, a1, w0, w1, y0, rise, n) {
  const run = a1 - a0, len = Math.abs(run), Ls = Math.hypot(len, rise), ang = Math.atan2(rise, len), ca = (a0 + a1) / 2, cy = y0 + rise / 2, d = len / n;
  const B = (u0, u1, yy0, yy1, v0, v1, mat, rot, body) => axis === 'x' ? hbox(u0, u1, yy0, yy1, v0, v1, mat, rot, body) : hbox(v0, v1, yy0, yy1, u0, u1, mat, rot, body);
  const rot = axis === 'x' ? [0, 0, run > 0 ? ang : -ang] : [run > 0 ? -ang : ang, 0, 0];
  for (let k = 0; k < n; k++) { const t = (k + .5) / n, a = a0 + run * t; B(a - d / 2 - .015, a + d / 2 + .015, y0 + t * rise - .05, y0 + t * rise, w0, w1, WOOD, null, false) }
  for (const v of [w0 + .02, w1 - .02]) B(ca - Ls / 2, ca + Ls / 2, cy - .14, cy - .02, v - .025, v + .025, WOOD_D, rot, false);
  B(ca - Ls / 2, ca + Ls / 2, cy - .1, cy - .02, w0, w1, WOOD, rot, true).visible = false;
}
{ /* лестница и площадки (сваи и балки пока убраны — расставим потом) */
  flight('z', 2, 1, 5, 6, 0, LV(1), 4);                        // пролёт 1: клетка (5,1), снизу у ямы вверх к дальней стенке
  hbox(5, 6, LV(1) - .08, LV(1), 0, 1);                        // площадка (5,0)
  flight('x', 5, 1, 0, 1, LV(1), LV(4), 16);                   // пролёт 2: вдоль дальней правой стенки, с 1 до 5 блоков
  hbox(0, 1, LV(5) - .08, LV(5), 0, 3);                        // площадка вдоль дальней левой стенки
  flight('z', 3, 5, 0, 1, LV(5), LV(4), 16);                   // крутой пролёт: две клетки, по два блока на клетку — до пола дома
  wall(1, 1.05, LV(5), LV(5) + .5, 1, 3);                      // бортик площадки над пустотой: предметы не падают вниз
}
{ /* дом */
  const top = HF + 2.3, wt = .14;
  // пол: всё, кроме проёма над верхней клеткой крутого пролёта (x 0..1, z 4..5) и выреза в ближнем углу (x 4..6, z 4..6)
  hbox(0, 6, HF - .16, HF, 0, 4); hbox(1, 4, HF - .16, HF, 4, 5); hbox(0, 4, HF - .16, HF, 5, 6);
  // дальняя стена вдоль x (z = 0) с окном и полками
  const wz = (x0, x1, y0, y1) => hbox(x0, x1, y0, y1, 0, wt);
  wz(0, 2.6, HF, top); wz(2.6, 4, HF, HF + .9); wz(2.6, 4, HF + 1.7, top); wz(4, 6, HF, top);
  hbox(2.6, 4, HF + .86, HF + .94, .08, .2, WOOD_D, null, false); hbox(2.6, 4, HF + 1.66, HF + 1.74, .08, .2, WOOD_D, null, false); hbox(3.27, 3.33, HF + .9, HF + 1.7, .08, .2, WOOD_D, null, false);
  for (const y of [HF + .8, HF + 1.5]) hbox(4.3, 5.6, y - .05, y, wt, .5, WOOD_D);   // полки
  hbox(0, wt, HF - .16, top, 0, WALL_Z);                       // дальняя стена вдоль z (x = 0) — до стены с дверью
  // стена с дверью (z = 4) во всю ширину комнаты: за ней комната, перед ней балкон и выход с крутого пролёта
  const [d0, d1] = DOOR_X;
  hbox(wt, d0, HF, top, WALL_Z - wt, WALL_Z); const w0 = 2.85, w1 = 3.65;                                  // окно справа от двери, как в дальней стене
  hbox(d1, w0, HF, top, WALL_Z - wt, WALL_Z); hbox(w0, w1, HF, HF + .9, WALL_Z - wt, WALL_Z); hbox(w0, w1, HF + 1.7, top, WALL_Z - wt, WALL_Z); hbox(w1, 4, HF, top, WALL_Z - wt, WALL_Z);
  hbox(w0, w1, HF + .86, HF + .94, WALL_Z - wt - .06, WALL_Z + .06, WOOD_D, null, false); hbox(w0, w1, HF + 1.66, HF + 1.74, WALL_Z - wt - .06, WALL_Z + .06, WOOD_D, null, false);
  hbox((w0 + w1) / 2 - .03, (w0 + w1) / 2 + .03, HF + .9, HF + 1.7, WALL_Z - wt - .02, WALL_Z + .02, WOOD_D, null, false);
  for (const x of [w0 - .06, w1]) hbox(x, x + .06, HF + .86, HF + 1.74, WALL_Z - wt - .03, WALL_Z + .03, WOOD_D, null, false); hbox(d0, d1, HF + 2, top, WALL_Z - wt, WALL_Z);
  for (const x of [d0 - .06, d1]) hbox(x, x + .06, HF, HF + 2.02, WALL_Z - wt - .03, WALL_Z + .03, WOOD_D, null, false);   // коробка
  hbox(d0 - .06, d1 + .06, HF + 1.96, HF + 2.06, WALL_Z - wt - .03, WALL_Z + .03, WOOD_D, null, false);
  for (const [x, z] of [[0, 0], [6 - wt, 0], [0, WALL_Z - wt], [4 - wt, WALL_Z - wt]]) hbox(x - .02, x + .16, HF - .16, top + .05, z - .02, z + .16, WOOD_D, null, false);   // угловые столбы стен
  // перила — только у балкона; по открытым краям комнаты — невидимые бортики, чтобы предметы не падали вниз
  rail(0, 4, 5.92, 6, HF, true); rail(3.92, 4, WALL_Z, 5.92, HF, false); rail(0, .08, 5, 5.92, HF, false);
  for (const [x0, x1, z0, z1] of [[5.95, 6, wt, 4], [4, 6, 3.95, 4]]) wall(x0, x1, HF, HF + .96, z0, z1);
}
/* ---------- тени на досках ----------
   дом сам теней не отбрасывает и солнечных теней не принимает (иначе он затенял бы весь участок).
   Кирью и предметы, пока они на лестнице, площадке или в доме, отбрасывают тень только на доски: их отдельно рисуем
   глубиной с солнца в карту, и материал досок по ней темнеет. На землю внизу такая тень не попадает.
   Вторая карта — глубина ближайшей доски дома, которая лежит уже ниже предмета (доски выше предмета отбрасываются):
   если между предметом и доской есть другая доска (полка, площадка), тень сквозь неё не проходит.
   Для этой карты все доски дома слиты в один меш — один вызов отрисовки за кадр */
const KL = 5, KH = 6, RTO = { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter };
const KS = { rt: new THREE.WebGLRenderTarget(1024, 1024, RTO), hrt: new THREE.WebGLRenderTarget(1024, 1024, RTO),
  cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2), mat: new THREE.Matrix4(), on: new Set() };
{ // камера с солнца стоит неподвижно и охватывает весь дом с лестницами
  const C = new THREE.Vector3(3, (HF + 2.4) / 2, 3), c = KS.cam; c.position.copy(C).addScaledVector(SUN_DIR, 40); c.lookAt(C); c.updateMatrixWorld();
  const v = new THREE.Vector3(), mn = new THREE.Vector3(1e9, 1e9, 1e9), mx = new THREE.Vector3(-1e9, -1e9, -1e9);
  for (const x of [0, 6]) for (const y of [-.2, HF + 2.6]) for (const z of [0, 6]) { v.set(x, y, z).applyMatrix4(c.matrixWorldInverse); mn.min(v); mx.max(v) }
  c.left = mn.x - .3; c.right = mx.x + .3; c.bottom = mn.y - .3; c.top = mx.y + .3; c.near = -mx.z - .5; c.far = -mn.z + .5; c.updateProjectionMatrix();
  KS.mat.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
}
const KS_DEPTH = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
const KS_U = { kMap: { value: KS.rt.texture }, hMap: { value: KS.hrt.texture }, kMat: { value: KS.mat }, kOn: { value: 0 },
  kDark: { value: (AMB + FILL * FILL_DIR.y) / (AMB + SUN * SUN_DIR.y + FILL * FILL_DIR.y) } };   // насколько темнее в тени, как у солнечной
for (const m of [WOOD, WOOD_D]) m.onBeforeCompile = sh => {
  Object.assign(sh.uniforms, KS_U);
  sh.vertexShader = 'uniform mat4 kMat;\nvarying vec4 vKS;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvKS = kMat * modelMatrix * vec4(transformed, 1.0);');
  sh.fragmentShader = 'uniform sampler2D kMap;\nuniform sampler2D hMap;\nuniform float kOn;\nuniform float kDark;\nvarying vec4 vKS;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
    if (kOn > .5) { vec3 kc = vKS.xyz / vKS.w * .5 + .5;
      if (kc.x > 0. && kc.x < 1. && kc.y > 0. && kc.y < 1. && kc.z < 1.) { float kd = unpackRGBAToDepth(texture2D(kMap, kc.xy));
        if (kc.z - .003 > kd && unpackRGBAToDepth(texture2D(hMap, kc.xy)) > kc.z - .003) gl_FragColor.rgb *= kDark; } }`);
};
{ // доски дома одним мешем: видна только камере с солнца, рисует глубину досок, которые дальше ближайшего предмета
  houseG.updateMatrixWorld(true); const pos = [];
  houseG.traverse(o => { if (!o.isMesh || !o.visible) return; const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrixWorld); pos.push(...g.attributes.position.array) });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({ uniforms: { kMap: KS_U.kMap },
    vertexShader: 'void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `#include <packing>
      uniform sampler2D kMap;
      void main() { float kd = unpackRGBAToDepth(texture2D(kMap, gl_FragCoord.xy / 1024.)); if (gl_FragCoord.z <= kd + .002) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }` });
  const hm = new THREE.Mesh(geo, mat); hm.frustumCulled = false; hm.layers.set(KH); scene.add(hm);
}
function ksMark(g, on) { g.traverse(o => { if (o.isMesh) { o.castShadow = !on; if (on) o.layers.enable(KL); else o.layers.disable(KL) } }) }   // обычная тень или тень на доски
const HOUSE = { under: false, on: false };
const _cc = new THREE.Color();

/* ---------- сохранение вещей в доме ----------
   запоминаем только то, что лежит в доме (комната, дверной проём, балкон); всё остальное при перезапуске обнуляется как обычно.
   в Телеграме — облачное хранилище бота (своё у каждого игрока, видно с любого устройства), в браузере — localStorage.
   формат с номером версии: {v:1, n: число кусков}, куски house_0..: «тип,x,y,z,qx,qy,qz,qw;…» (у значения предел 4096 символов) */
const SAVE_V = 1, SAVE = { loaded: false, sig: '', t: 0, busy: false };
const cloud = tg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9') ? tg.CloudStorage : null;
const stGet = (keys, cb) => { if (cloud) { try { cloud.getItems(keys, (e, v) => cb(e ? null : v || {})) } catch (_) { cb(null) } return }
  const v = {}; try { for (const k of keys) v[k] = localStorage.getItem('tl_' + k) || '' } catch (_) { return cb(null) } cb(v) };
const stSet = (key, val, cb) => { if (cloud) { try { cloud.setItem(key, val, e => cb && cb(!e)) } catch (_) { cb && cb(false) } return }
  try { localStorage.setItem('tl_' + key, val); cb && cb(true) } catch (_) { cb && cb(false) } };
const inHouse = p => p.y > HF - .4 && p.y < HF + 2.4 && INSIDE.some(r => inR(r, p.x, p.z, .1));
function houseItems() { return trash.filter(t => t.active && t.body && !t.held && TYPES[t.type] && inHouse(t.body.position)) }
const r3 = v => Math.round(v * 1000) / 1000;
const houseRecs = (items = houseItems()) => items.map(t => { const p = t.g.position, q = t.g.quaternion; return [t.type, r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)].join(',') });
function saveHouse(force) {
  if (!SAVE.loaded || SAVE.busy) return;
  const items = houseItems(); if (!force && items.some(t => t.body.sleepState !== CANNON.Body.SLEEPING)) return;   // ждём, пока всё уляжется
  const recs = houseRecs(items);
  const sig = recs.map(r => r.split(',').slice(0, 4).map((v, i) => i ? Math.round(+v * 20) : v).join()).sort().join(';');   // сдвиг меньше 5 см не считаем
  if (sig === SAVE.sig) return;
  const parts = []; let cur = '';
  for (const r of recs) { if (cur.length + r.length + 1 > 4000) { parts.push(cur); cur = '' } cur += (cur ? ';' : '') + r }
  if (cur) parts.push(cur);
  SAVE.busy = true; let left = parts.length + 1, ok = true;
  const done = good => { ok = ok && good; if (--left) return; SAVE.busy = false; if (ok) SAVE.sig = sig };
  parts.forEach((p, i) => stSet('house_' + i, p, done));
  stSet('house', JSON.stringify({ v: SAVE_V, n: parts.length }), done);
}
/* загрузка дома. хранилище не ответило — дом не сохраняем до перезапуска (иначе пустой дом затёр бы настоящий);
   игра восстановилась из копии — берём дом оттуда же */
function placeHouse(strs) {
  for (const s of strs) for (const r of (s || '').split(';')) {
    const [type, ...n] = r.split(','), a = n.map(Number); if (!TYPES[type] || a.length !== 7 || a.some(isNaN)) continue;
    const t = makeTrash(type, a[0], a[1], a[2], 0, -1); t.g.quaternion.set(a[3], a[4], a[5], a[6]).normalize(); t.g.updateMatrixWorld(true); activate(t);
  }
  SAVE.loaded = true; SAVE.sig = ''; SAVE.t = performance.now();
}
const stGetTry = (keys, cb, k = 0) => stGet(keys, v => v || k >= 2 ? cb(v) : setTimeout(() => stGetTry(keys, cb, k + 1), 800));
function loadHouse() {
  if (GAME.test) return;                                       // проба участка: дом пустой и не сохраняется
  if (GAME.houseBak != null) { placeHouse([GAME.houseBak]); saveHouse(true); return }
  stGetTry(['house'], v => {
    if (!v) { LOG.add('load', 'дом: хранилище не ответило — дом не сохраняется до перезапуска'); return }
    let head = null; try { head = v.house ? JSON.parse(v.house) : null } catch (_) { }
    if (v.house && !head) { LOG.add('load', 'дом: сохранение не читается — не трогаем'); return }
    if (!head || head.v !== SAVE_V || !head.n) { SAVE.loaded = true; return }   // сохранения нет (или чужой версии) — начинаем с пустого дома
    stGetTry([...Array(head.n).keys()].map(i => 'house_' + i), w => {
      if (!w) { LOG.add('load', 'дом: вещи не загрузились — дом не сохраняется до перезапуска'); return }
      placeHouse([...Array(head.n).keys()].map(i => w['house_' + i]));
    });
  });
}
setTimeout(loadHouse, 0);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveHouse(true) });   // свернули или закрыли — сохраняем сразу
function saveTick() { const now = performance.now(); if (now - SAVE.t < 2000) return; SAVE.t = now; saveHouse(false) }
function stepHouse() {
  HOUSE.under = underHouse(); saveTick();
  const h = groundAt(CH.x, CH.z, CH.y), on = CH.state === 'walk' && h !== null && h > .05;
  if (on !== HOUSE.on) { HOUSE.on = on; ksMark(chG, on) }
  // предметы над досками (лежат в доме, на площадке, в руках у Кирью наверху)
  const now = new Set();
  for (const t of trash) { if (!t.g || !t.body || !t.active && !t.held) continue; const p = t.body.position, gh = groundAt(p.x, p.z, p.y);
    if (t === CH.held ? on : (p.y > .1 && gh !== null && gh > .05)) now.add(t) }
  for (const t of KS.on) if (!now.has(t)) ksMark(t.g, false);
  for (const t of now) if (!KS.on.has(t)) ksMark(t.g, true);
  KS.on = now;
  KS_U.kOn.value = on || now.size ? 1 : 0; if (!KS_U.kOn.value) return;
  const prt = renderer.getRenderTarget(), pa = renderer.getClearAlpha(); renderer.getClearColor(_cc);
  const om = scene.overrideMaterial, sm = renderer.shadowMap.needsUpdate;
  scene.overrideMaterial = KS_DEPTH; renderer.shadowMap.needsUpdate = false;
  renderer.setClearColor(0xffffff, 1);
  KS.cam.layers.set(KL); renderer.setRenderTarget(KS.rt); renderer.clear(); renderer.render(scene, KS.cam);   // Кирью и предметы
  scene.overrideMaterial = null;
  KS.cam.layers.set(KH); renderer.setRenderTarget(KS.hrt); renderer.clear(); renderer.render(scene, KS.cam);   // доски под ними
  renderer.setRenderTarget(prt); renderer.setClearColor(_cc, pa); scene.overrideMaterial = om; renderer.shadowMap.needsUpdate = sm;
}
/* ---------- телефон: Кирью поворачивается к нам, потом камера пролетает от вида сверху к его лицу ----------
   когда камера подлетела, справа выезжает экран телефона. Закрыть: тап мимо телефона или по телефону в сумке.
   поворот к зрителю нужен, чтобы камера не влетала в стенки: со стороны зрителя всегда пусто (иначе Кирью не был бы виден) */
const PHT = window.__PHT = { ang: 1.05, el: .25, vh: 1.3, sh: .32, fov: 34, fy: 0 };   // ракурс крупного плана: угол от лица вбок, снизу, высота кадра, сдвиг вбок, угол обзора
const PH = { on: false, k: 0, turn: false, cam: new THREE.PerspectiveCamera(30, 1, .03, 300) };
let VCAM = cam;
const PH_FACE = new THREE.Vector3(VIEW.x, 0, VIEW.z).normalize(), PH_YAW = Math.atan2(PH_FACE.x, PH_FACE.z);
const phTap = document.createElement('div');                   // прозрачный слой поверх игры: тап закрывает телефон
phTap.style.cssText = 'position:fixed;inset:0;z-index:40;display:none';
phTap.addEventListener('click', e => { e.stopPropagation(); closePhone() });
document.body.appendChild(phTap);
{ const st = document.createElement('style'); st.textContent = 'body.phon .coins,body.phon .depth,body.phon .mapbtn,body.phon .supbtn,body.phon .pouch{opacity:0;pointer-events:none;transition:opacity .2s}'; document.head.appendChild(st) }
const PH_WALL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGwAAADqCAIAAADI7TdfAAAbl0lEQVR4Xu09CXAcx3Eze0dRFD+ZD8AXJEAQDwkCOJAECPARSElUZEu2ZFmSzdiWHJuO4nJSiSNFlpNYju04jmVJVa5KKoqiSFYkSv4kxeVKZFqkwB8ESPGFQDwkgAMBguAD8FUkkrep2d7rm5t9bnbvW1DbdYXqm+3p6e7tme7pnT3QiZPnUUoJIaqqEkJ83IUdFN98ybtOEF2PUkXzSHYrfNyRHYKEMMvBhPZxd3ZQNNsxM2p/fdyNHRTNfKo2qeHj447tAOsgVdUIZeDjbuzAPBHcUAvtPu7GDgrajtJY/48PvmP3W9oUTEp3RXPDSDQuMzzc8lY0dYpr52muG3z2OD2oGu3gQMdPTC2GoKzdDT1Apwrfsfut5TX3po9/quRMkg94or4mphxfXnNPynlqe4E0yszz7zn8psxYiqfi8o7db3lHnnDLm4SQnsNvJMxb6KScYlXV6w5QhYBMx8cppT2H35hTdm9Cm9BJOSW4T4TFC/bOPi5vB9ixmMem7Y3Mk4XY7SBmZaNvVmRmnphkbEp5TB9x8rAqTtRviaqiD/s4rGlSdojtnaNVbbaP9nGoJ0jaQd87J7nvcbd33N74m6yMm/w+T9CXTs4tJawgBpVE1cdd2AGisx5z7fHuQ7+Olm+l6KOFXln+I5cejJi4Ftt96DeEEM2OUvQyPK8bGrZ3xnqiDZ5ffj8hZO6iz0nSy/AciTTbdjE3gv11TP7JuQtgfwLpno+7sAN7ZBq1Kz4n1HfPfjv3DNkOZ8l29Dkhyy19XMtPnNkB6ol6XB6J+Nadv8y6/OwZi1B31MTKaO0zmTrrqroHZOqmaaWhU6Yt8uNJknGV7Z212KLvE30cgoQjO8TO4kTnFFtTfRxii6QdgtH9srN45DR+Xd/0+t55JMZl78isPzIV9zHcnmbLjtdH4v4sozLnzKhMMja52CddZ/kAe+7sIh45jV8jnX7Ljtds4jXNmVHh9JBnw/bX6les8w+Fot306axFTzgh5uOO7cCfxYF4B+dyPnb40f0bGra/5k53fe+c0VgWPVMqWd9t2L7BpA4qUUtu2L5Bcqyj+18jhMweBxUtu1zFdFyYzv47QKRz36vzKtfpZUGH70XR3Jkh//xNkmeP9AdV2h2A91ic4e9ue9V1X6djeZaeeeKIO/uSpnO9ru3APDGZmmjm+7677VWvyZx470wpfXfbKy5ils1+XCa2mtJs3vpfa1Z9yV0MTYc8Os9psxb752ITnoW1Pzesv8cCazac0/Fxp3aAV3X990tdvl8K54f048ZabSr2rqmPwxInaQd8adw/Iyt7LtZ4njj2bp//jqTr90PZI1PcKnoW37z1ZaNsm7b8HKoQ2Zd/+uylLs6G+mdq+bPFsXqi/8696/OrUE/U47KPQ8ri1A6xvbPn9lKu6qPu9nabtvxc2Ne+0/CS/N6UzsircVqD/JjTb9ry0m31X+F/lIkZ0d87J7l39s/ipOCckP+7OCn4HSB97+w0Hvn0fByXfY+FUvpOw4sJY58MTZrqu0ea/1M+nqZYhhl5y6Jn1JJdXz+2fGJ7Z3j4DOmLjzuyg/8eC9YB3J8V9vfOKXhPU9874/EJOEiI+0cfhzzE3g763tl1PdLmt+5am/4D97/p4O8dnnqKEz0vC8/84Oysjm/czGxhbOdpjPiR5hcIIWBHp31HHv2sucvTdOa1ten50uqvfRx+aJVVaPFsJ49v3Py8abt87ba0ev118269ab124+bnoR3WxNg7IYBv3Pz82jXrje2QQo6gdk3PdMm8ds3XIODQ2fkrPub1weTPuGKy7f9GufvfatffY4me+Iv9nhrE6My0/37TcxkbKx16sens9D2WNNF/8MFpjbMOY8ZMtfnxdDPirP3Yuv6qLrwnphcfMoujOcLtDbwR84rq4euYMVNQtg8+OAWN1sTM9BnWhc4pWBXRjacqVMkkfunyoNEcRkBryhOPGTMlk7rQ2fkrFapo55nYPE0J/vtNz91525/Z8LwsZz7XAHYfe1NuavWysg/NK1ilqmpAYZUI9lJa+nGYksJ8TDmAHceNzc2AXopCWGy/FokoNBN4ZiyIN+nipZOZ0AsqEApVrqmRDOAZ8EEEcPZM6KWNwUzJ/DHN+PlLA+mexQKE2xsuXx5Mt15BFsUiEbYmsqyMphXPFqRbRzqvcLXKsng1SAMQy1KLD1/sF+ZX5iGvqH7C2Gmp1Yu3VVChNMLOv7O5HFSUVOFDF0+YZsXZArbup1rHmK2usbms2ZWQlODDmvkyvPYlhHOaVBPHTU+JjoKtaGHhGpWoAT3fJkniIKvXLIiAm59J42dq8zFZfcFubDozu7K5HPVHt/jZC2z586wFednyiuonT5ilzz+3+qLd9OQG80Qt19FzRkf42Qt9HrcgD+H2hjPnj0Ni507fuL7X1Aglmim1ddc1Lm/Bl6o/Cx9CGI5/AaAFASnhEn8VcYGVwMEKwu0Np88fd60vbytFq3bE7OoOP3uhT34WP9z0BiH6X95YRgsCPNz0BtoF8ZeqP8u382DVbgTNjr3oU+50Z91TsldJGBytAAyKlsKvgjNiO9jO9XCmdjx1rjfZPRsUIBSirYNu8ZRoZWUdvl3eyxxBMrqzvmxuc/7oAj99vld+Lpuugy4ArMl7KL8yOPVWqBu40B3mMV1QvDbJ3PDUOWdG9CDkFdXnTMxzbYdYXFa4GO0I96BRXADmJ45019YBRU+2SXRfqT3K0/fR0vj1ALDpcK67Zsdk1gLomxIT8kmfkA8al1HTDDFJSMYOikK0/Cgal53i/UNdjqKKKQhJ38NNb9hEBpsMMRk4ORx2qnuMHuKLlmc6xk8MdydvQSMYtxxCLE45gBYDwz3u7BAN0tx+WR5PuTIAThOUlADYUV53PbkBu8WeP8AaCf4ogZ8YSpkbOnI0mwwxeegf6pLRXaChlQvuVFUSfe7MSmySePjM0XTM5exCXlH97EkFUGqUtIOqsnoiKytG1IhWX6TyeHa1TR9ouY4DOwQorols/rLXq7T3WqTw9KmRXXBqh2uqyp6xBLWfolSJ6gjPrqrpAHh4AOdBHNmEhRG0vSN87pRC/rzW9QH5U+ZHa4P6vJSxCbcmsuf30bVADr8+DAcADsFig5zuvK30hIYyH9Zsr70GJInPm1p0fTgjaFEwZb687rytguxZF7yIQVQXeKFmxxGU64C9UGB0grlTCrWT727swKo41+BMonZC2gVemFMsSMZPEPkHWJkEfgIV5hRrZxhVF7qD3YIKUVSq6ueYVOoOn8/kiJMMZkdAUToG2zJpHXvIK6ovnFoMx2i0XJo9vE9S94ASrSeCDwZZvu0e10zJ3tzQ+DBBr0WP0nsBMINJRkfTvni2E3IdOOeZStwjwQcsWJhTnA4dNXtF43Ka8MKp+qKZATBmC3lF9TCLi3NLo2er9diaKn3p8op7YVnV9s7wEkFa8I7BtnQH8byi+qKckvbBI/zdKsktTateASqsiVyMTjk+P6dEJhkyDfQygEtecW5JRCVM/mjMTbkuLH5wtqJ15fews51anNKqOunF0U2sXolCV3LktmDBopySdMtvyp+uqLhXJSR6PpFF08zgrQPv8/5VnFvKj9t2slU+wQQLlk5bAK+sZEZ+fiy6qvI+IW/ic6gs4kfk7AgWLMktxbwv8zJrz51VolJyLaLNc8/gJbkLgoqC0dZq+pdNL9PXvizKD/tllb3arO+dPYUvml6msuKKKuQu2O4F+WN7Z/jRY9g/ehBfOH0h/9zDU3Kyh/fsuTN7t48dsPNxF3bQz+KkZO+c8j1pknv5zMkD7wDF1kEfh9jgxA7amhjh1kHP44f6DkKCWTmzQl+7sy1z/HNn9sg1+gzae/j+/gPGonTlzIqsyxwMaO/2wZo4Snu3z5v4wf6DQqoIX/OK6kPMjtmUX7kaiYxS2AsxCqVexm1qEFmXn9nuo4g6WtEmtlfx/X0HrOoR4faGpt79WZb/hgANUPp/19TRCvUsnrAUll35g6MVGqDkaoR8cE0dF/QonhBGKTSL8iuXmQ+SGwL0BoV4Fl+WV2l1SiCvqH51fii78jNPvMx8UAlQEogwO3oTt4Gsy0wfqFt3NaJeVcm4IL2qEi/jm4+9Z8wT1xRUZV1m+qUV665EbTc+SL2PN3TtA6+szw9dVT0hM72v9gvjgspVVb0aIVdVNpd93Kkd2JqIcS3AxWgfh1xFxg4sT/RyXB4Rsul5opfjsvdlC/pzWXLO2szrIMyX8UHt/fuI6ln8t617ICh/rnSJ1+QMjg5Qj8+X195n5hPOtt5XsiTrOTbaTRmt0NEBCjHam7hwFAKs6SmZ9b3zaC5Gewrf0NJsLIKF2xs2tDR7R87Y3lnh9s7ewW3gBlYA5eZU9nB9TfRsjLYB78isjFa8NX8FedZXVJsefl1fUY15eNbnNVsTb4jGFm/i+LoTANjUUzKPgL3zX1TVXOXe7/hGqOZqRPXOXA5QQv/hkw9d0eqJ47V6oo+7sEPQOzEulrtmL866k8HfO6dg76x4J8Z5PE+wyQHi9s4jbh6NC3pC5lg90VPxjq87Pb27EZKb79TUytSZM08ThNpXgKuDeQr/aXMjX7/5+2W1WAfzjpysinP5mnpjUK/leArnLQi1nB807oL6jafkVECmS1fUm27Q7egd3HTj7EE5lXE30jGj6GiFXPhQ9RpuakQPyqmc+yAydgy96UZ6Y5B6DX+ytpavPuQV1T+1us6DctIXHvyTD6+QqROVD6+o2sdz+Hd37gSX/H5dnTflpK8/9NUPr5APr6hR+Xwc/MmBHYLjbqSjAmRUgAxfjEydqPi4CzsEhy8xHxwVJKOCxMfd2SE49kY6pPlgMEAf38LeMgZ4ek0JtgcDqo8HA5Z2oH/45vo//Z+Y7UzhuU+WysQc5CNJL8OTpzGVU2ash/877gV1Hn52e0nysZQWFMB/1ZWFVz67ABT7xtsJTE8IefbWkpTEK5mxEP71j0od0Scvp2Mjuobn7yrV7jmFwCeDr/9d4vuUWnj5Xt1F5OX88pvvZ86IhJAXP8NElPHNRxKtMOmDDZ9bIJnffCW6SmTUiAAv3F2q2RH8EWwah9//i5b02UgSYNWykfPTr8SEzIIRAX735bIr19QPP2LzevIEBfDP/8oyAmQeXr+fuSTKhvi9r4r3mD58zxdt5Dt74dKk8WPTqgAOYTrWI+vqYPR/26Bv/gRIuYQuGCqBAIXP0MVLiGPL1JvHWV0yEgt8kKEpZ+wOQwQCOsITowUJIfxwPA12F+Qx6mUUw9hl6KKlyjaGousfeIgQcmr4wtSbx7v2uCS7W8FX71+Gl174lf6QwAZQjDTJYwXBgMJqn9MmTbCTzhYGhy646D44dCHnEwluG/t50iiAnDaAYvCI1RAyoxsBewnd6TfWfcVeuHTAybPnc+Vu20P31aAAP//N7tc3biKEfH7trQmlshnCeEleHlNgP2/MfwaHLggt6fg6fcpESbaUuaP+AQsSQl7fuClhd6shBocuwCVeU2ML8JexhkYTb8QZU9kAJ8+eTyilIwIZhhvefsfIk/1yFH406OlkiyMSy3DmaUBBRYkh8PXk2fN4yaoFxTMwjDcifJ2Zc7Oi0IEziU2JNDbEA2fOA0Obz8CZ8+wn6zkaYLjht83sB1o1wKnU09nY09n4jz/7AYpq5MzLI4xulNlUQhuZDZcU2hE+c+L0OUGOE6fPzcqN09xIoygUaQRi5GbkA5c6wmf4EWfl3vzwp+94+XcbsREZgifesf6H/Hr05LeefPJbT9rcFewOA6HwKE9H+IyV8DyxzRB4if71175us0gfPzk8K/fmhKu4CzDl/OJbb9uzgrn8vUe/h2RGPtgiI3xb16ni/Kku5OdB6RsctjJ23+Bw3vRPyNwKnsaGIU9mylnGgoQQHMIoId8iI3zpvByj8G1dp/lG4auJQeZMn6RQenxgOPrPZeFfHrOPzSUjsdDLhsDmko0RwQcJIT98/PsgGEqIDI8PDLuTWRB+YWEOL+TCwhzBPkeOnYrXQvs2Z+YkqtDegSGjinApyY8pZ+DJX/r6/Z+yd8b2bf/7wF1LUZjWY4OI9w4MoRYoM0/Aq2AjD88QccEI48eO4rnFpThzZ012Onlt6HtPDMHV3hNDNpyFS5DEPPLgXYSQRx6865EH73rnRX0F7Nj2NuSMOGhZ0TTEkQ/PkCfgRQUalNBUCyuZTdVhNg33n23pGEja4eL8NX/WZGAISLj/LHxFRBju/Y6T2v+hYNDSMQD/pIe14CyPJowCH5TcyBlbgLlCY8QomFOtUS9ODA3Nnz2lvGQG8uvuP+uYdyJZ8mdPwbF4YhyL/ds8hfZ0Nv7kuz8qL5nR09kIZG9ufK+ns7Fzx+8xYbzvziXd/WeRIUqOLcgfW4A5VXRiHDR5TdkQT/7ln8PNP9Z7umD2FKfBXqYX0iQkPtZzwijA0LnLtVXzhPaPrjqVVAoSSmgK9Ht/pRsR4GBrf3npDGbT8OmLlz4C3AhIJg8uugDcc/ti01He+sNe+dGPhU8X5CVwEaQxIvYg7p1x71U4l6WgikIPHek3rruEkK7euC2HFSX07eo9A9yMvQTmh470CzRcCSIOt4ppQneQv3Du1IQxE2i6es8gsVUvHAKQ4LHw6cI5sZS9qmwWWh1xXO+NlwQwUgLM124JIp09p/hB97X0hRbORFZIDMBXFXlIOBaCFaUpCKPb0wCxMj8/xzQmdIZPQ3vVotlWQQNpALGhFDgIg+Kq3xk+bWRi5Yl337747tsXJwxoAkOUOWFHSYLOMNveiMT7Dx9XKC3Oj8vaTWMv0lgRA6uEnyXlsxVKO7tPCXw6u9nGwNKKkDNK8OdpTIeQZALyCB+Nodb23uFevIh+0dF9Spa9hRTACvnYMyyelysQQ0tcSZEvL2q4Iwl5NaEjDCHz6ejW5TESa8msls3iHV9SmQd48bwc3g3auwbhKyI2TgI0wAr5WDHk+QjEn1pThemhKWgEOgcbwd47FAY1ZYQ36tXeNSgIz9Po0bk6NEdR6HsHe21CWGlhLlxFBL62dw0ae8nTGLvzLfZuCFdxdGFQXirIDapDc4DGVGYZ3c1V3nMgDHe47eig5o8xaDs6aOUF/KXSwmnQ3YqYUjsa6I7QdnQwrsXO3aPeIAHVoblGmflBZTRFEGSmD959f03V3NaOgdL508zjuQQYu8swTNhr7aqQxOAMNm7Vfw8QQGb0JIEfgj3Nbe08uaBoutWtkAHo3tp5EoiRIbaYgjAo9tqzvydKL+OHQBMHyLl5X7eM/LzwRuD1wqu88Ert0vyy4mnaP8MQP62dA6btfGPzvm78inwAad7X7YgzEmvrF1l7S0jehGtvCZmKCqysPryCgqiml6xogvxTNAHKiqfb+3xLG6sX8Bxa2k4s5HpZMU/IGW64/egCmNJPmDDGnYIJJSQkRqPniTKJkpGmTCtP8O1lpbF6mnBJ6N7SPmDVMn7CGJYeOgQjQ6rEycMPZ0qc0AiWvf7lR0+AtIeO9C8qiavZYIvxkiMw8tnVfLR2qVjd4mH18kpHQwC8u2O/TK8k1TGCnmwfPsIqYHwCiS3GS8Zc9PCRfkpJY/MxuIQIfEXOgDQ2H+Nz+wTbOgexJcYK5LH6CJqayiz0NTLkW/Rku2LhTCHVxBbjJWNSCjRYRhPOMgj0cCcPHzlhldyuXuEgpPDqrl4RAp6mMjc2H7NJp1FmU8EEhoePnIhrsckADrb2C1eNLTxgri4k7QIQQiZMvKli4UzTodkQlj6U2C9tJEwoFchjJRgPIs2///TvZNYRezjQ0lfBFQSTgVXLKpLpTgjZ2sj+940AB1r6Lpy7vKJuPrbLyGxDs2NXByFkeS1jyGZh8p9Q2UyeycGWPiue9pduqa2UzI1t4JbaSuPoobKZq5bP59tlZBZo+O4A0ZYUwf6WPuQUWjTLiqv9JZlygynNPz37a77danQr2N/Sh4Jt39VpSsYriLknUOp5IqPQymqI2CRNpsRV5eYFcBuGwqWVyypdr4ZsvSP0x8/+GjgwVnJVQiDjhSeEGGXe39InKDjh5rG3rCyG7vp0Xlw+CzwTEfi6/9Bx49SwIjadwjYMhUsSYcPayPgsJkpjJbzVOoPthIiCGc0itNht+xi7itlJLvMCCAy3bG+7ZUUxIaSuOql48rePPgAD4V5xeQ1bXl0Iv3oVk8cRONj2vXfoOM6RbTva2UMFrsXR9DE+ivjnZ3/Fe+KPn/2lC8f8zqMPEhpj5UjCrTvaXKvD8sS9B3qtVly8tPdAr1br11sg5+JbeDAy5PkIqWXd0sq6pWyTx89V4aujtTLWNyqhDBACDzPotu1tQC9jFj2wKJRUh/IUSvYeCBvXC7wECBJz0V2nwb57D8SIsVHoju3fefTzelTVVI874254JiXbEmVVu7Qi4QrIL4WAo2oos5VZuPZoFKuummM6Jfcc6DVesqnQAPGeA7HHh6Zs9cYoCNsJ043UT579haRPxcikY/StqxcAsX3xychwz4Feu20fADOKAW5ds8BeH9NeAtQsqUDneuKxqEuCAwqOadNocFieVc2SCmHQLVtb+ZbmffojJkTsd4dGqK5iz/gSR30jTfO+HquOeImnadjSKtDXLK6wWemeePQLP3nmFwKBu4WyZnHcpOYXouZ9PcsWzwHBELltzQJeVBtNTaaz4KhN+8I2c2HZkrn8VSRu2hfGSzwNP0eWLq5curgycfA11svcVtB4UVESXlQXmmKXpn1hy+nMTCANQLx7b4/Q69133wce8XMkgQGfeuY14TwBhOcnHlvnLE5HB9q9F5986ZIYRZUEo1mWLZmrF2VNhdu9t9tKaNNLtUvn8vS793aj6yCypKpC1gfd+p2R/ze//hkU7Pbbynbv7QZRbRR0dLdMDjRBQNu9p6duab5VcLt84RLQ2ES/uqX5eO76jtvLFEqXhPTd8VPPbLBxR1j7nnjsjxO5rANNl4QqUVTQy15B6agORrAgr6vJt+FECNm1p9uehk8XqkIVVaFYLDYPvvyLkK6TROuOVKG79nSjUlbC8zRAbGxBJmAEk+m8q7kr4S1m9cia/IRkd9yxyPSoh30a8e2/+aLkCuUQEsu8q7nLqBe0oFl4+8Alk8CyvKYgoXBghZ1NUucLQpWcDzrJ+OT98amnX01IHKoUc0YA1GJnUzfobqoXmkWwz86mbss10X5RuPOOCoXSlcsKEq4doQqTfPDbj30pJevdT59+FfhIppChCia2wszUhcjKZQXvvHOIVwf0QhobHXc2se7sv6RZlX22Nx5bsazAUVGIh/JF5a77OgCsd8kVvkDflbX6U29EjHbASzYANEGboVfWet6CXAFRzoakorz84KGDRrtIdjeFBHvn7Y3HEq6PRigvl0gGE0YlGYJoLvn441+Wotd4lpeLiyMhbNq50BTg/wFS0vaQblDsVAAAAABJRU5ErkJggg==';
/* ---------- телефон: отдельная среда со своими приложениями (как телефон в GTA) ----------
   Экран — во всю высоту окна справа, без рамок и строки состояния. Всё внутри — в единицах em от ширины экрана,
   поэтому при любом размере окна раскладка одна и та же. Приложения регистрируются через PHONE.register и живут
   в своих окнах со стопкой страниц: «назад» снимает страницу, с первой страницы — на главный экран, с главного — закрыть телефон.
   Для будущих приложений есть готовые куски: страница со списком, переписка с кнопками ответа, страница сайта. */
{ const st = document.createElement('style'); st.textContent = `
#po{position:fixed;z-index:41;top:0;bottom:0;right:0;width:var(--pw,50vw);font-size:var(--pf,15px);overflow:hidden;
  transform:translateX(104%);transition:transform .42s cubic-bezier(.2,.9,.3,1);background:#0d1220;color:#eef1f6;
  box-shadow:-10px 0 28px rgba(0,0,0,.45);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  -webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#po.on{transform:none}
#po *{box-sizing:border-box}
#po canvas{position:static;left:auto;top:auto;transform:none;display:block;flex:none}
#po .po-home{position:absolute;inset:0;background:#141a2a var(--wall) center top/cover no-repeat;image-rendering:pixelated;transition:transform .3s,opacity .3s}
#po .po-home::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,11,20,.5),rgba(8,11,20,0) 24%,rgba(8,11,20,0) 75%,rgba(8,11,20,.4));pointer-events:none}
#po.inapp .po-home{transform:scale(.94);opacity:.4}
#po .po-grid{position:relative;z-index:1;display:grid;grid-template-columns:repeat(4,1fr);gap:1.4em .4em;padding:3.2em 1.2em 0;image-rendering:auto}
#po .po-ic{display:flex;flex-direction:column;align-items:center;gap:.4em;min-width:0;background:none;border:0;padding:0;margin:0;color:#fff;cursor:pointer;font:inherit}
#po .po-ic canvas,#po .po-ic .po-gl{width:3.9em;height:3.9em;border-radius:23%;image-rendering:pixelated;box-shadow:0 .15em .4em rgba(0,0,0,.45);transition:transform .12s}
#po .po-ic:active canvas{transform:scale(.9)}
#po .po-ic b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;width:100%;font-size:.72em;font-weight:500;line-height:1.2;text-align:center;
  text-shadow:0 1px 2px rgba(0,0,0,.9);word-break:break-word}
#po .po-app{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;background:var(--bg,#10151f);color:var(--fg,#eef1f6);
  transform:scale(.2);opacity:0;transition:transform .32s cubic-bezier(.2,.9,.3,1),opacity .2s}
#po .po-app.on{transform:none;opacity:1}
#po .po-page{position:absolute;inset:0;display:flex;flex-direction:column;background:inherit;transition:transform .28s cubic-bezier(.2,.9,.3,1)}
#po .po-page.in{transform:translateX(100%)}
#po .po-page.under{transform:translateX(-25%)}
#po .po-top{flex:none;display:flex;align-items:center;gap:.3em;height:3.4em;padding:0 .6em;border-bottom:1px solid rgba(255,255,255,.08);background:var(--bar,rgba(255,255,255,.03))}
#po .po-back{flex:none;width:2.4em;height:2.4em;border:0;border-radius:50%;background:none;color:var(--acc,#ff5a7a);font:400 1.6em/1 inherit;cursor:pointer;padding:0 0 .12em}
#po .po-back:active{background:rgba(255,255,255,.08)}
#po .po-title{flex:1;min-width:0;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#po .po-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
#po .po-pad{padding:1em}
#po .po-btn{display:block;width:100%;border:0;border-radius:.8em;padding:.85em 1em;background:var(--acc,#ff5a7a);color:#fff;font:600 1em inherit;cursor:pointer}
#po .po-btn.ghost{background:rgba(255,255,255,.08);color:inherit}
#po .po-btn:active{filter:brightness(.9)}
#po .po-row{display:flex;align-items:center;gap:.8em;width:100%;padding:.75em 1em;border:0;border-bottom:1px solid rgba(255,255,255,.06);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
#po .po-row:active{background:rgba(255,255,255,.05)}
#po .po-row i{flex:none;width:2.6em;height:2.6em;border-radius:50%;background:#2a3346 center/cover;font-style:normal;display:grid;place-items:center;font-weight:700}
#po .po-row span{flex:1;min-width:0}
#po .po-row small{display:block;opacity:.6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#po .po-chat{display:flex;flex-direction:column;gap:.4em;padding:1em .8em}
#po .po-msg{max-width:80%;padding:.55em .8em;border-radius:1.1em;line-height:1.3;white-space:pre-wrap;word-break:break-word;animation:po-pop .18s ease-out}
#po .po-msg.them{align-self:flex-start;background:#262e3e;border-bottom-left-radius:.3em}
#po .po-msg.me{align-self:flex-end;background:var(--acc,#ff5a7a);color:#fff;border-bottom-right-radius:.3em}
#po .po-msg.sys{align-self:center;background:none;opacity:.55;font-size:.8em}
#po .po-dots{display:inline-flex;gap:.25em}#po .po-dots i{width:.45em;height:.45em;border-radius:50%;background:currentColor;opacity:.5;animation:po-dot 1s infinite}
#po .po-dots i:nth-child(2){animation-delay:.15s}#po .po-dots i:nth-child(3){animation-delay:.3s}
#po .po-ans{flex:none;display:flex;flex-direction:column;gap:.4em;padding:.6em .8em .9em;border-top:1px solid rgba(255,255,255,.08)}
#po .po-ans:empty{display:none}
#po .po-ans button{border:1px solid var(--acc,#ff5a7a);border-radius:1.2em;padding:.6em .9em;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
#po .po-ans button:active{background:var(--acc,#ff5a7a);color:#fff}
#po .po-url{flex:1;min-width:0;padding:.45em .8em;border-radius:.7em;background:rgba(255,255,255,.08);font-size:.85em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.85}
@keyframes po-pop{from{transform:scale(.85);opacity:0}}
@keyframes po-dot{50%{opacity:1;transform:translateY(-.15em)}}
`; document.head.appendChild(st) }

const PHONE = window.__PHONE = (() => {
  const root = document.createElement('div'); root.id = 'po';
  root.style.setProperty('--wall', `url(${PH_WALL})`);
  root.innerHTML = '<div class="po-home"><div class="po-grid"></div></div>';
  document.body.appendChild(root);
  const grid = root.querySelector('.po-grid');
  ['click', 'pointerdown', 'touchstart', 'wheel', 'keydown', 'keyup'].forEach(t => root.addEventListener(t, e => e.stopPropagation(), { passive: true }));
  const apps = new Map(); let cur = null;            // cur = {app, el, pages:[{page, el}]}
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e };

  function layout() {                                // ширина экрана: как у телефона во всю высоту окна, но не больше 60% окна
    const vw = innerWidth, vh = innerHeight, pw = Math.round(Math.max(Math.min(vh * .4625, vw * .6), Math.min(vw, 240)));
    root.style.setProperty('--pw', pw + 'px'); root.style.setProperty('--pf', (pw / 23).toFixed(2) + 'px');
    return pw;
  }
  addEventListener('resize', layout); layout();

  function register(app) {                           // app: {id, name, icon: (ctx2d, size) => void, theme:{bg,fg,acc,bar}, start(ctx)}
    apps.set(app.id, app);
    const b = h('button', 'po-ic'); b.setAttribute('aria-label', app.name);
    const c = document.createElement('canvas'); c.width = c.height = 16; app.icon(c.getContext('2d'), 16);
    b.append(c, h('b', '', app.name)); b.onclick = () => { haptic('light'); open(app.id, b) };
    grid.appendChild(b); return app;
  }
  function open(id, from) {
    const app = apps.get(id); if (!app) return; if (cur) closeApp(true);
    const el = h('div', 'po-app'); const t = app.theme || {};
    for (const k in t) el.style.setProperty('--' + k, t[k]);
    if (from) { const r = from.getBoundingClientRect(), R = root.getBoundingClientRect(); el.style.transformOrigin = `${r.left + r.width / 2 - R.left}px ${r.top + r.height / 3 - R.top}px` }
    root.appendChild(el); cur = { app, el, pages: [] }; root.classList.add('inapp');
    const ctx = { app, os: PHONE, ui: UI, push, pop: back, home, el };
    app.start(ctx);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  }
  function push(page) {                              // page: {title, render(body, page), onBack?() => true чтобы не уходить, top?(bar) — своя шапка, replace — заменить текущую}
    if (!cur) return;
    const el = h('div', 'po-page'), top = h('div', 'po-top'), body = h('div', 'po-body');
    const bk = h('button', 'po-back', '‹'); bk.setAttribute('aria-label', 'Назад'); bk.onclick = () => { haptic('light'); back() };
    top.append(bk); if (page.top) page.top(top); else top.append(h('div', 'po-title', page.title || cur.app.name));
    el.append(top, body); page.el = el; page.body = body;
    const prev = cur.pages[cur.pages.length - 1];
    if (prev) { el.classList.add('in'); requestAnimationFrame(() => requestAnimationFrame(() => { el.classList.remove('in'); prev.el.classList.add('under') })) }
    cur.el.appendChild(el); cur.pages.push(page); page.render && page.render(body, page);
    if (page.replace && prev) { cur.pages.splice(cur.pages.length - 2, 1); prev.gone = true; setTimeout(() => prev.el.remove(), 300) }   // страница вместо предыдущей: «назад» на неё не вернёт
    return page;
  }
  function back() {                                  // назад: страница → главный экран → закрыть телефон
    if (!cur) { closePhone(); return }
    const p = cur.pages[cur.pages.length - 1];
    if (p && p.onBack && p.onBack()) return;
    if (cur.pages.length > 1) {
      cur.pages.pop(); const q = cur.pages[cur.pages.length - 1];
      p.el.classList.add('in'); q.el.classList.remove('under'); setTimeout(() => p.el.remove(), 300); p.gone = true; return;
    }
    closeApp();
  }
  function closeApp(now) {
    if (!cur) return; const { el, pages } = cur; pages.forEach(p => p.gone = true); cur = null; root.classList.remove('inapp');
    if (now) { el.remove(); return }
    el.classList.remove('on'); setTimeout(() => el.remove(), 330);
  }
  function home() { closeApp() }
  function reset() { closeApp(true) }                // телефон закрыли — в следующий раз откроется главный экран

  /* готовые куски для приложений */
  const UI = {
    h,
    btn(text, on, ghost) { const b = h('button', 'po-btn' + (ghost ? ' ghost' : ''), text); b.onclick = () => { haptic('light'); on && on() }; return b },
    row({ title, sub, avatar, on }) {                // строка списка: аватар, заголовок, подпись
      const b = h('button', 'po-row'), i = h('i'); if (avatar && /^(data:|https?:|blob:)/.test(avatar)) i.style.backgroundImage = `url(${avatar})`; else i.textContent = avatar || (title || '?')[0];
      const s = h('span'); s.append(h('div', '', title)); if (sub) s.append(h('small', '', sub));
      b.append(i, s); b.onclick = () => { haptic('light'); on && on() }; return b;
    },
    /* переписка: chat.say('them'|'me'|'sys', текст), await chat.typing(мс), const n = await chat.ask(['вариант 1', 'вариант 2']) → номер выбранного */
    chat(page) {
      const log = h('div', 'po-chat'), ans = h('div', 'po-ans'); page.body.append(log); page.el.append(ans);
      const down = () => page.body.scrollTop = page.body.scrollHeight;
      const wait = ms => new Promise(r => setTimeout(r, ms));
      return {
        say(who, text) { const m = h('div', 'po-msg ' + who, text); log.append(m); down(); if (who === 'them') haptic('light'); return m },
        async typing(ms = 900) { if (page.gone) return; const m = h('div', 'po-msg them'); m.innerHTML = '<span class="po-dots"><i></i><i></i><i></i></span>'; log.append(m); down(); await wait(ms); m.remove() },
        ask(opts) {
          ans.textContent = '';
          return new Promise(res => opts.forEach((o, n) => { const b = h('button', '', o); b.onclick = () => { haptic('light'); ans.textContent = ''; this.say('me', o); res(n) }; ans.append(b) }));
        },
        clear() { log.textContent = ''; ans.textContent = '' },
      };
    },
    /* страница сайта: шапка с адресом вместо заголовка */
    site(url, render) { return push({ top: bar => bar.append(h('div', 'po-url', url)), render }) },
  };

  return { root, layout, register, open, push, back, home, reset, apps, ui: UI, get app() { return cur && cur.app.id } };
})();
/* клавиатура при открытом телефоне: игра её не получает; Esc — «назад» */
addEventListener('keydown', e => {
  if (!PH.on) return;
  if (e.code === 'Escape') { e.preventDefault(); PHONE.back() }
  if (!PHONE.root.contains(e.target)) e.stopImmediatePropagation();
}, true);
addEventListener('keyup', e => { if (PH.on && !PHONE.root.contains(e.target)) e.stopImmediatePropagation() }, true);

/* ---------- Кудзуя-сан: просьбы-задания по СМС ----------
   сосед Кирью стоит у своего стола на левой стенке участка и по одной присылает просьбы: что найти в земле и положить ему на стол.
   положил то, что нужно, — он забирает вещь, платит монетами и через пару секунд пишет следующую просьбу.
   прогресс — в сохранении игры (GAME.q): i — номер просьбы, s — уже прислана, a — выбранные ответы, seen — до какой просьбы переписка уже прочитана, nw — непрочитано */
const QUESTS = [
  { type: 'coffee', what: 'банка кофе', acc: 'банку кофе', pay: 5, got: 'О-о, кофе! Аригато, Кирью-кун!',
    say: ['Кирью-кун, здравствуй! Это Кудзуя, твой сосед.', 'Старик у большого стола слева от твоей ямы — это я. Помаши мне.', 'Раз уж ты копаешь — найди мне банку кофе. Положи её на мой стол, я заплачу.'],
    ask: [{ t: 'Хорошо, Кудзуя-сан!' }, { t: 'А откуда у вас мой номер?', re: ['Ты сам мне его дал. Лет двадцать назад. Ты тогда был вот такой.', 'Кофе, Кирью-кун. Кофе.'] }] },
  { type: 'tin', what: 'консервная банка', acc: 'пустую консервную банку', pay: 3, got: 'Отличная банка. Спасибо!',
    say: ['Спасибо за кофе! Теперь хоть глаза открываются.', 'Теперь нужна пустая консервная банка. Посажу в неё дайкон.'],
    ask: [{ t: 'Будет сделано' }, { t: 'Дайкон? В банке?', re: ['Маленький дайкон. Не задавай лишних вопросов, Кирью-кун.'] }] },
  { type: 'wormTin', what: 'банка с червями', acc: 'банку с червями', pay: 7, got: 'Какие жирные! Рыба будет счастлива.',
    say: ['Дайкон уже проклюнулся.', 'В субботу иду на рыбалку. Набери мне банку червей: лопаткой разрыхли гнездо на стенке ямы и подставь пустую банку.'],
    ask: [{ t: 'Черви так черви' }, { t: 'А сами никак?', re: ['У меня спина, Кирью-кун. Ты видел, как я стою?'] }] },
  { type: 'glass', what: 'зелёная бутылка', acc: 'зелёную бутылку', pay: 4, got: 'Какой цвет! Будет мне фонарик в сад.',
    say: ['Рыбы я не поймал, но черви были прекрасные.', 'Найди зелёную бутылку. Сделаю из неё фонарик для сада.'],
    ask: [{ t: 'Поищу' }] },
  { type: 'skull', what: 'череп Егора Филатова', acc: 'череп Егора Филатова', pay: 12, got: 'Он самый... Поставлю рядом с пластинками.',
    say: ['Говорят, у тебя в земле лежит Егор Филатов.', 'Я его очень уважаю. Принеси череп — поставлю на полку рядом с его пластинками.'],
    ask: [{ t: 'Это вообще законно?', re: ['Он бы не возражал.'] }, { t: 'Принесу' }] },
  { type: null, say: ['Спасибо тебе за всё, Кирью-кун. Пока мне больше ничего не нужно.', 'Будет дело — напишу.'], idle: 'Отдыхай, Кирью-кун. Будет дело — напишу.' },
];
const Q = (() => { const q = GAME.q; if (!q || typeof q.i !== 'number') return { i: 0, s: 0, a: [], seen: -1, nw: false };
  return { i: Math.max(0, Math.min(QUESTS.length - 1, q.i | 0)), s: q.s ? 1 : 0, a: Array.isArray(q.a) ? q.a.slice(0, QUESTS.length) : [], seen: typeof q.seen === 'number' ? q.seen : -1, nw: !!q.nw } })();
const cap = s => s[0].toUpperCase() + s.slice(1);

/* ---------- приложение «Сообщения»: СМС от Кудзуя-сан и с неизвестного номера ----------
   Неизвестный номер — сюжетная переписка по сценарию из редактора диалогов (DT_SCRIPTS): появляется, когда Кирью начинает
   копать второй слой (телефон дважды вибрирует). Пока сценарий отрабатывается, она каждый запуск начинается заново */
{ const st = document.createElement('style'); st.textContent = `
#po .po-row i{image-rendering:pixelated}
#po .dt-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6em;padding:2em;text-align:center;opacity:.75}
#po .dt-empty .big{font-size:2.6em;opacity:.9}
#po .dt-new{display:inline-block;vertical-align:middle;width:.55em;height:.55em;border-radius:50%;background:var(--acc);margin-left:.4em}
#po .po-row.dt-fresh small{color:var(--acc);opacity:1;font-weight:600}
#po .po-ic{position:relative}
#po .po-ic sup{position:absolute;top:-.3em;right:.9em;min-width:1.4em;padding:0 .35em;border-radius:1em;background:#ff3b5c;color:#fff;font:700 .7em/1.4em inherit;box-shadow:0 0 0 .15em rgba(0,0,0,.35)}
.tool .ph-dot{position:absolute;top:2px;right:2px;width:11px;height:11px;border-radius:50%;background:#ff3b5c;box-shadow:0 0 0 2px #2a1a10;animation:ph-dot 1s ease-in-out infinite;pointer-events:none}
@keyframes ph-dot{50%{transform:scale(1.25)}}
`; document.head.appendChild(st) }
const DT_PEOPLE = { stranger: { id: 'stranger', name: 'Розовые', hair: 'long', bg: ['#ffc2dc', '#a8406f'] } };
/* сценарии переписки — их собирает редактор диалогов («Скопировать для игры»).
   узел: {say:[реплики собеседника], ask:[{t:текст ответа, to:следующий узел}]}; без ask или с пустым to — пока конец */
const DT_SCRIPTS = {
  stranger: { start: 'n1', nodes: {
    n1: { say: ['Кирью, значит...'], ask: [
      { t: 'Кто это?', to: '' },
      { t: 'а?', to: '' },
      { t: 'Имя не имеет значения, у меня есть своя земля', to: '' } ] },
  } },
};

/* пиксельный портрет-силуэт: фон-градиент с дизерингом, волосы, голова и плечи, подсветка контура */
function dtPortrait(g) {
  const W = 32, H = 48, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; const t = tmp.getContext('2d', { willReadFrequently: true });
  const lab = new Uint8Array(W * H);
  const layer = (val, draw, maxY = H) => { t.clearRect(0, 0, W, H); t.fillStyle = '#000'; t.beginPath(); draw(t); t.fill(); const d = t.getImageData(0, 0, W, H).data; for (let i = 0; i < W * maxY; i++) if (d[i * 4 + 3] > 110) lab[i] = val };
  const el = (q, cx, cy, rx, ry) => { q.moveTo(cx + rx, cy); q.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2) };
  const back = { long: q => { el(q, 16, 19, 7.3, 7.7); q.rect(8.7, 19, 14.6, 16); el(q, 16, 35, 7.3, 2.6) }, bob: q => { el(q, 16, 19, 7.6, 7.6); q.rect(8.4, 19, 15.2, 7.5) },
    pony: q => { el(q, 16, 19, 6.5, 7.3); el(q, 23.4, 24.5, 2.5, 6.8) }, bun: q => { el(q, 16, 19, 6.3, 7.1); el(q, 16, 10.6, 3.4, 3.2) } }[g.hair];
  layer(1, back);
  layer(2, q => { el(q, 16, 52, 15, 15); q.rect(13.8, 24, 4.4, 8); el(q, 16, 20.5, 5.3, 6.6) });
  layer(1, q => el(q, g.hair === 'bob' ? 15 : 16.5, 15.6, 5.9, 3.8), 17);
  const hex = s => [1, 3, 5].map(k => parseInt(s.slice(k, k + 2), 16)), c1 = hex(g.bg[0]), c2 = hex(g.bg[1]);
  const BY = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], img = x.createImageData(W, H);
  const nb = (i, j) => i < 0 || j < 0 || i >= W || j >= H ? 0 : lab[j * W + i];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, v = lab[k]; let col;
    if (!v) { const q = Math.round(Math.min(1, Math.max(0, j / H + (BY[j % 4][i % 4] / 16 - .5) / 8)) * 7) / 7; col = c1.map((a, n) => a + (c2[n] - a) * q) }
    else {
      col = v === 1 ? [18, 12, 26] : [52, 40, 70];
      if (!nb(i + 1, j - 1) || !nb(i + 1, j) || v === 2 && nb(i + 1, j) === 1) col = col.map((a, n) => a + (c1[n] - a) * (v === 1 ? .45 : .6));
    }
    img.data.set([col[0], col[1], col[2], 255], k * 4);
  }
  x.putImageData(img, 0, 0); return c;
}

/* аватар Кудзуя-сан: лысина, седые виски, огромные круглые очки, клетчатый воротник */
function kzAvatar() {
  const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'), R = (col, a, b, w, h) => { x.fillStyle = col; x.fillRect(a, b, w, h) };
  R('#e7c07a', 0, 0, 16, 16); R('#d4a861', 0, 10, 16, 6);
  R('#a8352d', 2, 13, 12, 3); R('#4c1614', 4, 13, 1, 3); R('#4c1614', 11, 13, 1, 3); R('#cfa870', 7, 13, 2, 3);
  R('#dcab84', 4, 3, 8, 10); R('#dcab84', 5, 2, 6, 1); R('#f0c7a2', 6, 3, 3, 1);
  R('#dedbd4', 3, 5, 1, 4); R('#dedbd4', 12, 5, 1, 4);
  for (const ox of [3, 8]) { R('#231a15', ox, 6, 5, 1); R('#231a15', ox, 9, 5, 1); R('#231a15', ox, 7, 1, 2); R('#231a15', ox + 4, 7, 1, 2); R('#c6dde4', ox + 1, 7, 3, 2); R('#1c120c', ox + 2, 7, 1, 2) }
  R('#dedbd4', 6, 11, 4, 1); R('#9c5c4a', 7, 12, 2, 1);
  return c.toDataURL();
}
/* аватар налоговой: серый герб-щит с золотой каймой */
function taxAvatar() {
  const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'), R = (col, a, b, w, h) => { x.fillStyle = col; x.fillRect(a, b, w, h) };
  R('#2c3e57', 0, 0, 16, 16); R('#d9b24a', 4, 2, 8, 9); R('#d9b24a', 5, 11, 6, 1); R('#d9b24a', 6, 12, 4, 1); R('#d9b24a', 7, 13, 2, 1);
  R('#8a93a3', 5, 3, 6, 8); R('#8a93a3', 6, 11, 4, 1); R('#5c6577', 7, 4, 2, 6); R('#5c6577', 6, 6, 4, 1);
  return c.toDataURL();
}
const SMS = PHONE.register({
  id: 'sms', name: 'Сообщения',
  theme: { bg: '#0f1519', acc: '#2fbd63', bar: 'rgba(47,189,99,.07)' },
  icon(x) {                                          // белое облачко сообщения на зелёном
    for (let y = 0; y < 16; y++) for (let i = 0; i < 16; i++) { const t = (i + y) / 30; x.fillStyle = `rgb(${70 - t * 30 | 0},${215 - t * 60 | 0},${110 - t * 40 | 0})`; x.fillRect(i, y, 1, 1) }
    const H = ["................", "................", "................", "....WWWWWWWW....", "..WWWWWWWWWWWW..", ".WWWWWWWWWWWWWW.", ".WWWWWWWWWWWWWW.", ".WWWWWWWWWWWWWW.", ".WWWWWWWWWWWWWW.", "..WWWWWWWWWWWW..", "...WWWWWWWWWW...", "...WWW..........", "..WW............", "................", "................", "................"];
    H.forEach((r, y) => [...r].forEach((ch, i) => { if (ch === 'W') { x.fillStyle = '#f4fff7'; x.fillRect(i, y, 1, 1) } }));
  },
  m: {},                                             // переписки с неизвестных номеров: {c:[номера ответов], nw}
  unread() { return (Q.nw ? 1 : 0) + (GAME.tx && GAME.tx.nw ? 1 : 0) + Object.values(this.m).filter(m => m.nw).length },
  badge() {                                          // счётчик на значке приложения и точка на кнопке телефона
    const n = this.unread(), ic = PHONE.root.querySelector('.po-ic'); if (!ic) return;
    let s = ic.querySelector('sup'); if (n && !s) { s = document.createElement('sup'); ic.append(s) } if (s) { if (n) s.textContent = n; else s.remove() }
    const tb = toolBtns[TOOLS.indexOf('phone')]; if (!tb) return;
    let dot = tb.querySelector('.ph-dot');
    if (n && !dot) { if (getComputedStyle(tb).position === 'static') tb.style.position = 'relative'; dot = document.createElement('span'); dot.className = 'ph-dot'; tb.append(dot) }
    if (!n && dot) dot.remove();
  },
  buzz() {                                           // телефон дважды вибрирует
    const one = () => { try { if (tg && tg.HapticFeedback) { tg.HapticFeedback.notificationOccurred('success'); setTimeout(() => tg.HapticFeedback.impactOccurred('heavy'), 140) } else if (navigator.vibrate) navigator.vibrate([180, 90, 180]) } catch (_) { }
      if (iconFx.phone) iconFx.phone.shake = 1 };
    one(); setTimeout(one, 900);
  },
  refresh() { if (this.page && this.page.refresh && !this.page.gone) this.page.refresh() },
  unlock(id) {                                       // новый собеседник с неизвестного номера
    if (this.m[id]) return;
    this.m[id] = { c: [], nw: true }; this.badge(); this.buzz(); this.refresh();
    toast('СМС от ' + (DT_PEOPLE[id] ? DT_PEOPLE[id].name : 'незнакомки') + '…', 2);
  },
  start(ctx) { this.main(ctx) },

  main(ctx) {
    const app = this, u = ctx.ui;
    app.page = ctx.push({ title: this.name, render(body, page) {
      const show = () => {
        body.textContent = '';
        const rows = [];
        if (Q.s || Q.i > 0) rows.push({ title: 'Кудзуя-сан', sub: Q.nw ? 'Новое сообщение' : app.kzLast(), avatar: kzAvatar(), nw: Q.nw, on: () => app.kzChat(ctx, page) });
        const tx = GAME.tx; if (tx && tx.L && tx.L.length) rows.push({ title: 'Налоговая служба', sub: tx.nw ? 'Новое сообщение' : tx.L[tx.L.length - 1][1], avatar: taxAvatar(), nw: tx.nw, on: () => app.taxChat(ctx, page) });
        for (const id of Object.keys(app.m)) { const g = DT_PEOPLE[id]; if (!g) continue; const m = app.m[id];
          rows.push({ title: g.name, sub: m.nw ? 'Новое сообщение' : app.lastLine(id) || '…', avatar: dtPortrait(g).toDataURL(), nw: m.nw, on: () => app.chat(ctx, g, page) }) }
        if (!rows.length) { const e = u.h('div', 'dt-empty'); e.append(u.h('div', 'big', '💬'), u.h('div', '', 'Сообщений пока нет.')); body.append(e); return }
        for (const r of rows) { const b = u.row(r); if (r.nw) { b.classList.add('dt-fresh'); b.querySelector('span div').append(u.h('b', 'dt-new')) } body.append(b) }
      };
      page.refresh = () => { app.badge(); show() };
      page.badge = () => app.badge();
      show();
    } });
  },

  /* переписка с Кудзуя-сан собирается из прогресса просьб: прочитанное — сразу, новое — с «печатает…» */
  kzLast() {
    const last = Q.s ? Q.i : Q.i - 1, q = QUESTS[last]; if (!q) return '';
    const a = q.ask && q.ask[Q.a[last]]; if (a) return a.re ? a.re[a.re.length - 1] : 'Вы: ' + a.t;
    return q.say[q.say.length - 1];
  },
  kzChat(ctx, parent) {
    const app = this; Q.nw = false; app.badge();
    const page = ctx.push({ title: 'Кудзуя-сан', render() { }, onBack() { parent.refresh && parent.refresh(); return false } });
    const chat = ctx.ui.chat(page);
    (async () => {
      const last = Q.s ? Q.i : Q.i - 1;
      for (let i = 0; i <= last && !page.gone; i++) {
        const q = QUESTS[i], live = i > Q.seen && i === last;   // пропущенные старые просьбы — сразу, печатается только последняя
        for (const t of q.say) { if (live) await chat.typing(Math.min(1700, 450 + t.length * 24)); if (page.gone) return; chat.say('them', t) }
        if (i > Q.seen) Q.seen = i;
        if (!q.ask) continue;
        let n = Q.a[i], now = false;
        if (n == null || !q.ask[n]) { if (i !== last) continue; n = await chat.ask(q.ask.map(a => a.t)); if (page.gone) return; Q.a[i] = n; now = true }
        else chat.say('me', q.ask[n].t);
        for (const t of q.ask[n].re || []) { if (now) await chat.typing(Math.min(1700, 450 + t.length * 24)); if (page.gone) return; chat.say('them', t) }
      }
    })();
  },

  /* письма налоговой (src/19_shop.js кладёт их в GAME.tx.L): только читать */
  taxChat(ctx, parent) {
    const tx = GAME.tx; tx.nw = false; this.badge();
    const page = ctx.push({ title: 'Налоговая служба', render() { }, onBack() { parent.refresh && parent.refresh(); return false } });
    const chat = ctx.ui.chat(page); for (const [, t] of tx.L) chat.say('them', t);
  },
  /* последняя реплика в переписке с неизвестным номером — для подписи в списке */
  lastLine(id) {
    const S = DT_SCRIPTS[id], m = this.m[id]; if (!S || !m) return '';
    let n = S.nodes[S.start], last = '';
    for (let k = 0; n; k++) {
      if (n.say && n.say.length) last = n.say[n.say.length - 1];
      const a = (n.ask || []).filter(a => a && a.t)[m.c[k]]; if (!a) break;
      last = 'Вы: ' + a.t; n = S.nodes[a.to];
    }
    return last;
  },
  /* переписка по сценарию: уже выбранные ответы проигрываются сразу, новые реплики — с «печатает…» */
  chat(ctx, g, parent) {
    const app = this, m = app.m[g.id], S = DT_SCRIPTS[g.id]; if (!m || !S) return;
    m.nw = false; app.badge();
    const page = ctx.push({ title: g.name, render() { }, onBack() { parent.refresh && parent.refresh(); return false } });
    const chat = ctx.ui.chat(page);
    (async () => {
      let id = S.start, k = 0;
      while (!page.gone) {
        const n = S.nodes[id]; if (!n) break;
        const live = k >= m.c.length;
        for (const t of n.say || []) { if (live) await chat.typing(Math.min(1800, 500 + t.length * 28)); if (page.gone) return; chat.say('them', t) }
        const ask = (n.ask || []).filter(a => a && a.t);
        if (!ask.length) break;                          // конец написанного сценария
        let i = k < m.c.length ? m.c[k] : -1;
        if (i >= 0 && ask[i]) chat.say('me', ask[i].t);
        else { m.c.length = k; i = await chat.ask(ask.map(a => a.t)); m.c.push(i) }
        id = ask[i].to; k++;
        if (!id || !S.nodes[id]) break;
      }
    })();
  },
});
SMS.badge();

function openPhone() {
  if (PH.on) return closePhone();
  if (CH.state !== 'walk' || CH.held) { shakeTool('phone'); toast(CH.held ? 'Руки заняты' : 'Не сейчас'); return }
  PH.on = true; PH.turn = true; PHONE.layout(); haptic('medium'); document.body.classList.add('phon'); phTap.style.display = 'block';
}
function closePhone() { if (!PH.on) return; PH.on = false; PH.turn = false; PHONE.root.classList.remove('on'); setTimeout(() => { if (!PH.on) PHONE.reset() }, 450); phTap.style.display = 'none'; document.body.classList.remove('phon'); haptic('light') }
/* ракурс крупного плана всегда один и тот же (слева спереди, чуть снизу). Всё, что оказалось между камерой и Кирью
   (стенки ямы, блоки, невидимые стены), просто срезается ближней плоскостью камеры — видно только Кирью и то, что за ним */
const phDir = (ang, el, fw, sd) => fw.clone().multiplyScalar(Math.cos(ang)).addScaledVector(sd, -Math.sin(ang)).multiplyScalar(Math.cos(el)).addScaledVector(_UP, -Math.sin(el)).normalize();
const PH_CLIP = .5;                                           // насколько перед точкой у лица начинается видимое
const ease3 = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const _hp = new THREE.Vector3(), _UP = new THREE.Vector3(0, 1, 0);
function stepPhone(dt) {
  if (PH.on && PH.turn) {                                      // сначала разворот к зрителю, камера ждёт
    CH.face.copy(PH_FACE);
    let dy = PH_YAW - CH.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    if (Math.abs(dy) < .06) PH.turn = false;
  }
  PH.k = Math.max(0, Math.min(1, PH.k + (PH.on && !PH.turn ? dt / .85 : PH.on ? 0 : -dt / .5)));
  if (PH.on && PH.k > .8 && !PHONE.root.classList.contains('on')) PHONE.root.classList.add('on');   // камера почти у лица — выезжает экран
  if (PH.k <= 0) { VCAM = cam; return }
  const e = ease3(PH.k), yaw = CH.yaw;
  KIRYU.head.localToWorld(_hp.set(0, .1, .1));
  const fw = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), sd = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const d1 = phDir(PHT.ang, PHT.el, fw, sd);
  const d0 = VIEW.clone(), dir = d0.lerp(d1, e).normalize();
  const t0 = cam.position.clone().addScaledVector(VIEW, -60);
  const right = new THREE.Vector3().crossVectors(_UP, d1).normalize();
  const asp = W / H, fr = Math.min(.8, PHONE.root.offsetWidth / Math.max(1, innerWidth));   // доля окна под экран телефона
  const vhT = Math.max(PHT.vh, .45 / (asp * (1 - fr))), shT = vhT * asp * fr / 2;   // лицо — посередине свободной слева части
  const t1 = _hp.clone().addScaledVector(right, shT).add(new THREE.Vector3(0, -PHT.fy * 10, 0));
  const tgt = t0.lerp(t1, e);
  const h0 = cam.top - cam.bottom, h1 = vhT, vh = h0 * Math.pow(h1 / h0, e), fov = 2 + (PHT.fov - 2) * e;
  const dist = vh / 2 / Math.tan(fov * Math.PI / 360), c = PH.cam;
  c.fov = fov; c.aspect = W / H; c.near = Math.max(.03, dist - (40 + (PH_CLIP - 40) * e)); c.far = dist + 120; c.updateProjectionMatrix();
  c.position.copy(tgt).addScaledVector(dir, dist); c.lookAt(tgt); c.updateMatrixWorld();
  VCAM = c;
}
function stepChar(dt) {
  let ix = joy.x, iy = joy.y;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1; if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
  const dir = SCR_R.clone().multiplyScalar(ix).addScaledVector(G_UP, -iy); dir.y = 0;
  if (PH.on) dir.set(0, 0, 0);                                // телефон открыт — стоит на месте
  const m = Math.min(1, dir.length()); if (m > 0) dir.normalize(); CH.spd = m;
  if (CH.state === 'bag') { stepBag(dt, ix, iy); chP.position.set(CH.x, CH.y + .72, CH.z); chP.velocity.set(0, 0, 0); return }   // мешок: подходит, расстилает, сидит над ним
  if (CH.state === 'winch') { stepWinch(dt, ix, iy); chP.position.set(CH.x, CH.y + .72, CH.z); chP.velocity.set(0, 0, 0); return }
  if (CH.state === 'ladder') { stepLadder(dt, PH.on ? 0 : iy, PH.on ? 0 : ix); chP.position.set(CH.x, CH.y + .72, CH.z); chP.velocity.set(0, 0, 0); return }
  const fl0 = groundAt(CH.x, CH.z, CH.y), fl = fl0 === null ? CH.y : fl0;   // яма, верх стенок, лестница, дом
  const p0x = CH.x, p0z = CH.z, p0y = CH.y;
  CH.moving = false;
  if (CH.state === 'jump') {
    const A = CH.anim; A.t += dt / A.dur; const k = Math.min(1, A.t);
    if (A.kind === 'climb') {                                  // сначала подтягиваемся на месте, потом шагаем на край
      const k1 = Math.min(1, k / .65), k2 = Math.max(0, (k - .65) / .35);
      CH.y = A.y0 + (A.y1 + .02 - A.y0) * Math.sin(k1 * Math.PI / 2); CH.x = A.x0 + (A.x1 - A.x0) * k2; CH.z = A.z0 + (A.z1 - A.z0) * k2;
    } else { CH.x = A.x0 + (A.x1 - A.x0) * k; CH.z = A.z0 + (A.z1 - A.z0) * k; CH.y = A.y0 + (A.y1 - A.y0) * k * k + .16 * Math.sin(Math.PI * k) }
    if (k >= 1) { CH.y = A.y1; CH.state = 'walk'; CH.land = .14; haptic(A.kind === 'down' ? 'medium' : 'light') }
  } else if (CH.y > fl + .005 && !(CH.state !== 'fall' && CH.y - fl < STEP_UP)) {   // по лестнице вниз идём, а не падаем                               // под ногами выкопали блок — падаем
    if (CH.drag) dropItem(true);                                // пол ушёл из-под ног — волок отпускает
    CH.state = 'fall'; CH.vy -= 22 * dt; CH.y = Math.max(fl, CH.y + CH.vy * dt);
    if (CH.y <= fl) { if (CH.vy < -4) haptic('medium'); CH.vy = 0; CH.land = .16; CH.state = 'walk' }
  } else {
    CH.y = fl; CH.vy = 0; if (CH.state === 'fall') CH.state = 'walk';
    if (m < .15) { if (CH.state !== 'walk') CH.state = 'walk'; CH.t = 0 }
    else {
      if (!CH.drag) CH.face.copy(dir);                          // волок: стоит лицом к вещи и тянет её за собой, пятясь или боком
      const step = SPEED * m * dt * (CH.drag ? DRAG_SPEED * (Math.abs(CH.held.drag.pose.p) > .2 ? .8 : 1) : CH.held ? (TYPES[CH.held.type].mass > 1 ? .65 : .85) : 1); let blocked = null, push = null;
      for (const ax of ['x', 'z']) {                           // по осям отдельно — вдоль стенки можно скользить
        const dv = dir[ax] * step; if (Math.abs(dv) < 1e-6) continue;
        const nx = ax === 'x' ? CH.x + dv : CH.x, nz = ax === 'z' ? CH.z + dv : CH.z, px = ax === 'x' ? nx + Math.sign(dv) * R : nx, pz = ax === 'z' ? nz + Math.sign(dv) * R : nz;
        const h = groundAt(px, pz, fl);
        if (h === null || kitHit(px, pz, fl) || crHit(px, pz, fl) || (shopHit(px, pz, fl) && !shopHit(CH.x, CH.z, fl))) { if (Math.abs(dir[ax]) > .55) push = new THREE.Vector3(ax === 'x' ? Math.sign(dv) : 0, 0, ax === 'z' ? Math.sign(dv) : 0); continue }   // край мира, высокая стенка, стеллаж, ящик   // застрял в добре лавки — выпускаем
        if (!crRopeOk(nx, h, nz)) { if (!CR.ropeT) { CR.ropeT = 1; toast('Верёвки не хватает — опусти крюк ещё (у лебёдки)', 0) } continue } CR.ropeT = 0;
        if (ladWall(CH.x, CH.z, px, pz, fl)) { if (Math.abs(dir[ax]) > .55) push = new THREE.Vector3(ax === 'x' ? Math.sign(dv) : 0, 0, ax === 'z' ? Math.sign(dv) : 0); continue }
        const cl = panCeil(px, pz, h);                         // под низкую панель не пролезть — это как стенка высотой до её верха (можно залезть)
        if (cl - h < PAN_MIN && Math.abs(h - fl) < STEP_UP) { if (Math.abs(dir[ax]) > .55) blocked = { h: cl + PAN.T, ad: new THREE.Vector3(ax === 'x' ? Math.sign(dv) : 0, 0, ax === 'z' ? Math.sign(dv) : 0) }; continue }
        if (Math.abs(h - fl) < STEP_UP) {
          const HT = CH.held; if (CH.drag) { const P = dragSolve(HT, nx, nz); if (!P) continue; HT.drag.pose = P }   // волок: вещь едет следом по земле, где может
          else if (holdBlocks(HT)) { if (!holdFreeAt(HT, nx, h, nz, CH.yaw)) CH.upAsk = .3;   // впереди вещь не пройдёт — поднять над головой
            if (!carryMoveOk(HT, CH.x, fl, CH.z, CH.yaw, nx, h, nz, CH.yaw)) {   // вещь в руках упёрлась — стоим; но если впереди лестница, это всё равно «упёрся в неё» — полезет
              if (Math.abs(dir[ax]) > .55) push = new THREE.Vector3(ax === 'x' ? Math.sign(dv) : 0, 0, ax === 'z' ? Math.sign(dv) : 0); continue } }
          CH.x = nx; CH.z = nz; CH.moving = true }
        else if (Math.abs(dir[ax]) > .55) blocked = { h, ad: new THREE.Vector3(ax === 'x' ? Math.sign(dv) : 0, 0, ax === 'z' ? Math.sign(dv) : 0) };
      }
      if (CH.drag) { blocked = null; push = null }                // с волоком не прыгают, не залезают и не лезут на лестницу
      const pad = blocked ? blocked.ad : push, lc = pad && ladFrom(pad);                  // упёрлись в лестницу (снизу) или в край над ней (сверху) — лезем
      if (lc) { CH.lt = (CH.lt || 0) + dt; if (CH.lt > .2 && !CH.lmsg) { CH.lmsg = true; if (tryLadder(lc.C, lc.from)) return } } else { CH.lt = 0; CH.lmsg = false }
      const kind = !lc && blocked && fl < .05 && blocked.h < .05 ? (blocked.h < fl ? 'edge' : blocked.h - fl < BH + .05 ? 'wall' : null) : null;   // прыгать и залезать — только в яме и на верх стенок
      if (kind) {
        if (CH.state !== kind) { CH.state = kind; CH.t = 0 }
        CH.t += dt; CH.face.copy(blocked.ad);
        if (CH.t > (kind === 'edge' ? .55 : .6)) {              // всё ещё держим джойстик к краю — прыгаем
          const ad = blocked.ad, x1 = CH.x + ad.x * (2 * R + .2), z1 = CH.z + ad.z * (2 * R + .2);
          if (shopHit(x1, z1, blocked.h) || shopHit(x1 + ad.x * R, z1 + ad.z * R, blocked.h)) { CH.state = 'walk'; CH.t = 0 } else {
          CH.anim = { kind: kind === 'edge' ? 'down' : 'climb', t: 0, dur: kind === 'edge' ? .35 + .07 * Math.min(4, (fl - blocked.h) / BH) : .62, x0: CH.x, z0: CH.z, y0: CH.y, x1, z1, y1: blocked.h };
          CH.state = 'jump'; }   // в бочки и кувшины лавки не прыгает
        }
      } else if (CH.state !== 'walk') { CH.state = 'walk'; CH.t = 0 }
    }
  }
  chP.position.set(CH.x, CH.y + .72, CH.z);                    // толкаем мусор телом
  chP.velocity.set((CH.x - p0x) / Math.max(dt, 1e-3), (CH.y - p0y) / Math.max(dt, 1e-3), (CH.z - p0z) / Math.max(dt, 1e-3));
}
const lerp = (a, b, k) => a + (b - a) * k;
function drawChar(dt, now) {
  chG.position.set(CH.x, CH.state === 'ladder' ? CH.yd : CH.y, CH.z);
  let dy = Math.atan2(CH.face.x, CH.face.z) - CH.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); let st = dy * Math.min(1, dt * 10);
  const HT = CH.held;                                           // с вещью в руках не разворачивается сквозь стенку: поворачивает, насколько пускает
  if (HT && CH.drag) { }                                     // волок: вещь — прицеп, повороту Кирью не мешает
  else if (holdBlocks(HT) && CH.state === 'walk' && Math.abs(st) > 1e-4) { let ok = false;
    if (!holdFreeAt(HT, CH.x, CH.y, CH.z, CH.yaw + st)) CH.upAsk = .3;
    for (const f of [1, .5, .25, .1]) if (carryMoveOk(HT, CH.x, CH.y, CH.z, CH.yaw, CH.x, CH.y, CH.z, CH.yaw + st * f)) { st *= f; ok = true; break }
    if (!ok) st = 0 }
  CH.yaw += st; chG.rotation.y = CH.yaw; if (CH.held) carryPose(CH.held, dt);   // вещь — за телом в этом же кадре, руки — на неё
  CH.swing = Math.max(0, CH.swing - dt); CH.land = Math.max(0, CH.land - dt);
  KIRYU.update(dt, { state: CH.state === 'bag' || CH.state === 'winch' ? 'walk' : CH.state, moving: CH.moving, bag: bagPoseNow(), bagBack: BAG.back ? bagFill() / 6 : null, speed: CH.spd || 0, anim: CH.anim, swing: CH.swing, land: CH.land, carry: !!CH.held || CH.state === 'winch', grip: CH.state === 'winch' ? CR.grip : CH.held && CH.grip && CH.state !== 'ladder' && CH.state !== 'jump' && CH.state !== 'fall' ? CH.grip : null, lad: CH.state === 'ladder' ? CH.lad.pose : null, sideLad: CH.state === 'ladder' && CH.lad.carry === 'ladder', duck: panDuck(dt), phone: PH.k > 0 ? Math.min(1, PH.k * 1.7) ** 2 * (3 - 2 * Math.min(1, PH.k * 1.7)) : 0 });
  panSideShow();
}

/* ---------- 3D-иконки инструментов: маленькие лоуполи-модели, рисуются отдельной камерой в пиксельный холст ----------
   трясётся и подпрыгивает сама модель, а не рамка (потом так же будет звонить телефон) */
const ICO = 20;
const icR = new THREE.WebGLRenderer({ antialias: false, alpha: true }); icR.setPixelRatio(1); icR.setSize(ICO, ICO, false);
const icScene = new THREE.Scene();
icScene.add(new THREE.AmbientLight(0xffffff, .55 * Math.PI));
{ const l = new THREE.DirectionalLight(0xffffff, .8 * Math.PI); l.position.set(.6, 1, .9); icScene.add(l) }
const icCam = new THREE.OrthographicCamera(-.62, .62, .62, -.62, .1, 10); icCam.position.set(0, 0, 5); icCam.lookAt(0, 0, 0);
const IB = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function icPart(g, geo, c, x, y, z, rz = 0, rx = 0, ry = 0) { const m = new THREE.Mesh(geo, M(c)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m }
const ICON3D = {
  phone() { const g = new THREE.Group();
    icPart(g, IB(.52, .92, .09), 0x1d2128, 0, 0, 0);
    icPart(g, IB(.44, .74, .02), 0x2c5a6a, 0, .02, .05);                 // экран
    icPart(g, IB(.3, .12, .021), 0x5fb3c4, -.03, .22, .052);              // блик на экране
    icPart(g, IB(.12, .03, .02), 0x0d0f12, 0, .4, .05);                   // динамик
    g.rotation.set(-.2, .45, .1); return g },
  pick() { const g = new THREE.Group();
    icPart(g, IB(.09, 1.05, .09), 0xa8683c, 0, -.08, 0);                  // рукоять
    icPart(g, IB(.11, .1, .11), 0x6b3f28, 0, -.56, 0);
    const h = new THREE.Group(); h.position.set(0, .38, 0); g.add(h);
    icPart(h, IB(.5, .12, .12), 0xc9d3dc, -.22, -.02, 0, .25);            // клюв влево
    icPart(h, IB(.4, .12, .12), 0xc9d3dc, .19, -.02, 0, -.3);            // и вправо
    icPart(h, IB(.16, .16, .15), 0x7d8c9c, 0, 0, 0);
    g.rotation.set(.15, .5, -.55); return g },
  bar() { const g = new THREE.Group();
    icPart(g, IB(.09, 1.0, .09), 0xc8423a, 0, -.05, 0);
    icPart(g, IB(.09, .26, .09), 0xc8423a, .1, .5, 0, -.9);               // загиб
    icPart(g, IB(.09, .14, .09), 0x7a2420, .23, .48, 0, -2.2);            // раздвоенный носик
    icPart(g, IB(.12, .1, .1), 0x7a2420, -.02, -.55, 0, .4);
    g.rotation.set(.2, .5, -.6); return g },
  glove() { const g = new THREE.Group();
    icPart(g, IB(.46, .42, .2), 0xf0c232, 0, -.02, 0);                    // ладонь
    for (let k = 0; k < 4; k++) icPart(g, IB(.1, .3, .17), 0xf0c232, -.17 + k * .113, .32 - (k === 0 || k === 3 ? .04 : 0), 0);
    icPart(g, IB(.12, .26, .16), 0xe0b02a, .3, .02, 0, -.7);             // большой палец
    icPart(g, IB(.5, .16, .23), 0xc89a1c, 0, -.3, 0);                     // раструб
    g.rotation.set(-.25, .4, .15); return g },
  trowel() { const g = new THREE.Group();
    icPart(g, IB(.14, .42, .14), 0x9a6234, 0, -.32, 0);                   // деревянная ручка
    icPart(g, IB(.16, .07, .16), 0x6b3f22, 0, -.55, 0);
    icPart(g, IB(.1, .12, .1), 0x8e989f, 0, -.07, 0);                     // втулка
    icPart(g, IB(.05, .13, .05), 0x8e989f, 0, .04, .03, 0, -.4);          // изогнутая шейка
    const s = new THREE.Group(); s.position.set(0, .3, .06); s.rotation.x = .25; g.add(s);   // совок сужается к острию
    icPart(s, IB(.36, .22, .035), 0xc9d3dc, 0, -.05, 0);
    icPart(s, IB(.26, .14, .035), 0xc9d3dc, 0, .12, 0);
    icPart(s, IB(.13, .1, .035), 0xc9d3dc, 0, .24, 0);
    icPart(s, IB(.04, .32, .05), 0x8e989f, 0, .02, .015);               // ребро жёсткости
    for (const x of [-.18, .18]) icPart(s, IB(.035, .22, .07), 0xa9b4bd, x, -.05, .025, x > 0 ? .12 : -.12);   // загнутые бортики
    g.rotation.set(.35, .55, -.6); return g },
  bag() { const g = new THREE.Group();                                   // кожаный узел-фуросики, уголки торчат сверху
    icPart(g, IB(.7, .5, .42), 0x8c5a30, 0, -.12, 0); icPart(g, IB(.58, .62, .38), 0x8c5a30, 0, -.14, .01); icPart(g, IB(.5, .42, .5), 0x8c5a30, 0, -.1, -.01);
    icPart(g, IB(.32, .22, .02), 0xa9733e, -.1, -.02, .26); icPart(g, IB(.04, .4, .36), 0x6b4122, .34, -.14, 0);
    for (const s of [-1, 1]) icPart(g, IB(.14, .26, .1), 0x6b4122, s * .11, .26, .02, s * .5); icPart(g, IB(.18, .13, .13), 0x5a361c, 0, .2, .02);
    for (let k = 0; k < 5; k++) icPart(g, IB(.05, .02, .02), 0xe9c88c, -.24 + k * .12, -.33, .23);
    g.rotation.set(.25, .5, 0); return g },
};
const icObj = {};
for (const t of TOOLS) if (t) { icObj[t] = ICON3D[t](); icObj[t].userData.base = icObj[t].rotation.clone(); }
const icCtx = toolBtns.map((b, k) => { if (!TOOLS[k]) return null; const c = document.createElement('canvas'); c.width = c.height = ICO; b.appendChild(c); return c.getContext('2d') });
let icTime = 0;
function drawIcons(dt) {
  icTime += dt;
  TOOLS.forEach((t, k) => { if (!t) return;
    const o = icObj[t], fx = iconFx[t], sel = t === tool, base = o.userData.base;
    const still = !sel && fx.shake <= 0 && fx.lift < .001 && fx.drawn;   // неподвижную иконку не перерисовываем
    fx.shake = Math.max(0, fx.shake - dt); fx.lift += ((sel ? 1 : 0) - fx.lift) * Math.min(1, dt * 10); if (still) return; fx.drawn = true;
    o.position.set(0, fx.lift * .08 + (sel ? Math.sin(icTime * 3) * .03 : 0), 0);
    o.rotation.set(base.x, base.y + (sel ? Math.sin(icTime * 1.6) * .35 : 0), base.z + (fx.shake > 0 ? Math.sin(icTime * 70) * .35 * fx.shake / .4 : 0));
    icScene.add(o); icR.render(icScene, icCam); icScene.remove(o);
    const x = icCtx[k]; x.clearRect(0, 0, ICO, ICO); x.drawImage(icR.domElement, 0, 0) });
}

/* ---------- лавка подземного торговца: выемка во всю правую стенку, 2 блока в глубину ----------
   базарная лавка: настил из досок, крестовины из жердей, драпировка с кистями, ковёр, корзина, бочки, мешки со специями,
   кувшины, свёрнутые ковры, медный чайник и фонарь на цепи. Всё неподвижное — один меш (одна команда видеокарте);
   свет считается по деталям, торговец — отдельная живая моделька (merchant.js) */
const shopG = new THREE.Group(); scene.add(shopG);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function rodBetween(g, a, b, r, mat, seg = 6) {                // жердь между двумя точками
  const v = new THREE.Vector3().subVectors(b, a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, v.length(), seg), mat);
  m.position.copy(a).addScaledVector(v, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); g.add(m); return m }
const WARM = new THREE.Color(1, .9, .76);                       // тёплый свет фонаря
/* все детали группы → один меш; у каждой детали свой номер — по нему считается свет */
function mergeStatic(g) {
  g.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert();
  const pos = [], nrm = [], col = [], pid = [], centers = [], list = [];
  g.traverse(o => { if (o.isMesh && !o.material.userData.glow) list.push(o) });
  for (const o of list) {
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(inv.clone().multiply(o.matrixWorld));
    const p = geo.attributes.position.array, n = geo.attributes.normal.array, vc = geo.attributes.color && geo.attributes.color.array;
    const ms = Array.isArray(o.material) ? o.material : [o.material], grp = geo.groups.length ? geo.groups : [{ start: 0, count: p.length / 3, materialIndex: 0 }];
    geo.computeBoundingBox(); const id = centers.length; centers.push(geo.boundingBox.getCenter(new THREE.Vector3()));
    for (const gr of grp) { const c = (Array.isArray(o.material) ? ms[gr.materialIndex || 0] : ms[0]).color;
      for (let v = gr.start; v < gr.start + gr.count; v++) { pos.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]); nrm.push(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]);
        const k = vc ? [vc[v * 3], vc[v * 3 + 1], vc[v * 3 + 2]] : [1, 1, 1]; col.push(c.r * k[0] * WARM.r, c.g * k[1] * WARM.g, c.b * k[2] * WARM.b); pid.push(id) } }
    o.parent.remove(o) }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.userData = { deco: true, base: Float32Array.from(col), pid: Uint16Array.from(pid), centers }; g.add(mesh); return mesh;
}
let STALL = null;
function shadeStall() {                                        // свет по деталям лавки: ближе к фонарю — ярче
  const u = STALL.userData, col = STALL.geometry.attributes.color, a = col.array;
  const br = u.centers.map(c => Math.min(1.7, .45 + 2.5 * lightAt(c.x, c.y, c.z)));   // в шатре не бывает совсем темно
  for (let v = 0; v < u.pid.length; v++) { const b = br[u.pid[v]]; a[v * 3] = u.base[v * 3] * b; a[v * 3 + 1] = u.base[v * 3 + 1] * b; a[v * 3 + 2] = u.base[v * 3 + 2] * b }
  col.needsUpdate = true;
}
function buildStall() {
  const F0 = SHOP.floor, F = F0 + .06, C = SHOP.ceil, CD = SHOP.door + .34, X0 = SHOP.i0, X1 = SHOP.i1, ZB = 0, ZF = PIT0;   // CD — верх драпировки у входа: её низ — на 2.5 блока
  const g = new THREE.Group(); shopG.add(g);
  const pp = (geo, c, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, typeof c === 'number' ? M(c) : c); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m };
  const Bx = (w, h, d) => new THREE.BoxGeometry(w, h, d), Cy = (r0, r1, h, s = 8, open = false) => new THREE.CylinderGeometry(r0, r1, h, s, 1, open);
  const LA = (pts, s = 10) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), s);
  const pole = (a, b, r, c) => rodBetween(g, a, b, r, M(c), 6);
  // настил из досок
  const wood = [0x8a5a34, 0x7a4e2c, 0x95653b, 0x6e4426];
  for (let k = 0; k < 13; k++) pp(Bx(X1 - X0 - .03, .06, .142), wood[k % 4], (X0 + X1) / 2, F0 + .03 + ((k * 7) % 3 - 1) * .004, ZB + .08 + k * .146);
  pp(Bx(X1 - X0, .085, .035), 0x5a3a20, (X0 + X1) / 2, F0 + .02, ZF - .02);
  // крестовины по краям, балки, верёвочные узлы
  for (const x of [X0 + .1, X1 - .1]) {
    pole(V3(x, F, ZB + .25), V3(x, C - .05, ZF - .12), .036, 0x6a4628); pole(V3(x, F, ZF - .12), V3(x, C - .05, ZB + .25), .036, 0x5e3e22);
    pp(new THREE.TorusGeometry(.05, .02, 4, 8), 0xc9a86a, x, (F + C - .05) / 2, (ZB + ZF + .13) / 2, 0, Math.PI / 2, 0) }
  pole(V3(X0, CD - .05, ZF - .12), V3(X1, CD - .05, ZF - .12), .044, 0x5e3e22);   // перекладина над входом
  pp(Bx(X1 - X0, C - CD + .06, .03), 0x5a1820, (X0 + X1) / 2, (C + CD) / 2, ZF - .1);   // полог над перекладиной до потолка
  pole(V3(X0, C - .08, ZB + .25), V3(X1, C - .08, ZB + .25), .036, 0x5e3e22);
  // драпировка спереди: фестоны трёх цветов, золотая кайма, кисти. Над торговцем проём, края подвязаны —
  // камера смотрит сверху наискосок, и сплошной подзор закрыл бы ему голову
  const cloth = [0x8e2430, 0x4e2a5e, 0xb07a1e], gold = 0xd2a03a, GAP0 = MERCH.x + .1, GAP1 = MERCH.x + 1;
  pp(Bx(X1 - X0, .05, .035), gold, (X0 + X1) / 2, CD - .05, ZF - .085);
  let ci = 0;
  for (const [a, b, n] of [[X0, GAP0, 4], [GAP1, X1, 3]]) { const pw = (b - a) / n;
    for (let k = 0; k < n; k++, ci++) { const x0 = a + k * pw, cc = cloth[ci % 3];
      for (let q = 0; q < 3; q++) { const w = pw / 3, hh = q === 1 ? .25 : .18; pp(Bx(w + .003, hh, .022), cc, x0 + w * (q + .5), CD - .07 - hh / 2, ZF - .075 + (q === 1 ? .006 : 0)) }
      pp(Bx(pw / 3, .028, .026), gold, x0 + pw / 2, CD - .306, ZF - .066);
      if (k) { pp(Cy(.024, 0, .075, 5), gold, x0, CD - .3, ZF - .068); pp(Bx(.022, .022, .022), 0xf0c860, x0, CD - .255, ZF - .068) } }
    const tx = a === X0 ? b : a, sx = a === X0 ? -1 : 1, tc = cloth[(ci + 1) % 3];      // подвязанный хвост у проёма
    pp(Bx(.11, .2, .03), tc, tx + sx * .055, CD - .17, ZF - .07); pp(Bx(.07, .2, .03), tc, tx + sx * .05, CD - .3, ZF - .07, 0, 0, sx * .12);
    pp(Bx(.09, .025, .04), gold, tx + sx * .05, CD - .27, ZF - .068); pp(Cy(.026, 0, .08, 5), gold, tx + sx * .07, CD - .32, ZF - .062) }
  // ковёр на задней стене — рельефное полотно со складками и узором
  { const cols = 14, rows = 18, x0 = 3.95, x1 = X1 - .12, y0 = F + .12, y1 = C - .16, w = (x1 - x0) / cols, h = (y1 - y0) / rows;
    const pal = { k: 0x3a1418, r: 0x8e2a26, R: 0xa83a2c, o: 0xd98a3a, b: 0x33507a, y: 0xe2c26a };
    const pat = (c, r) => { if (c === 0 || c === cols - 1 || r === 0 || r === rows - 1) return 'k'; if (c === 1 || c === cols - 2 || r === 1 || r === rows - 2) return 'y';
      const cy = (r - 2) % 7, dd = Math.abs(cy - 3) + Math.abs(c - (cols - 1) / 2) * .9; return dd < 1.4 ? 'y' : dd < 2.6 ? 'b' : dd < 3.4 ? 'o' : cy === 6 ? 'R' : 'r' };
    const pos = [], colA = [], zf = x => ZB + .035 + .018 * Math.sin((x - x0) * 15);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const xa = x0 + c * w, xb = xa + w, ya = y1 - r * h, yb = ya - h, cc = new THREE.Color(pal[pat(c, r)]);
      const q = [[xa, ya, zf(xa)], [xa, yb, zf(xa)], [xb, yb, zf(xb)], [xa, ya, zf(xa)], [xb, yb, zf(xb)], [xb, ya, zf(xb)]];
      for (const v of q) { pos.push(...v); colA.push(cc.r, cc.g, cc.b) } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3)); geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true })));
    pole(V3(x0 - .06, y1 + .03, ZB + .06), V3(x1 + .06, y1 + .03, ZB + .06), .022, 0x4a3018);
    for (let c = 0; c <= cols; c += 2) pp(Bx(.012, .05, .012), 0xe2c26a, x0 + c * w, y0 - .025, zf(x0 + c * w));   // бахрома
  }
  // ковёр продажи на полу: что на него положат — торговец посмотрит (без надписей — восточный узор, кайма, бахрома)
  { const cols = 15, rows = 18, x0 = SALE.x0, x1 = SALE.x1, z0 = SALE.z0, z1 = SALE.z1, w = (x1 - x0) / cols, h = (z1 - z0) / rows, y = F0 + .066;   // поверх настила
    const pal = { k: 0x2a1416, r: 0x7e2226, R: 0x9a3226, o: 0xc8782e, b: 0x2c466e, y: 0xd8b860, g: 0x3c5a3a };
    const pat = (c, r) => { const e = Math.min(c, r, cols - 1 - c, rows - 1 - r); if (e === 0) return 'k'; if (e === 1) return 'y'; if (e === 2) return (c + r) % 2 ? 'b' : 'R';
      const dx = Math.abs(c - (cols - 1) / 2), dz = Math.abs(r - (rows - 1) / 2), dd = dx * 1.1 + dz; return dd < 1.6 ? 'y' : dd < 3 ? 'b' : dd < 4.2 ? 'o' : (c + r) % 4 === 0 ? 'g' : 'r' };
    const pos = [], colA = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const xa = x0 + c * w, xb = xa + w, za = z0 + r * h, zb = za + h, cc = new THREE.Color(pal[pat(c, r)]);
      for (const v of [[xa, y, za], [xa, y, zb], [xb, y, zb], [xa, y, za], [xb, y, zb], [xb, y, za]]) { pos.push(...v); colA.push(cc.r, cc.g, cc.b) } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3)); geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide })));
    for (let c = 0; c <= cols; c += 1) for (const zz of [z0 - .03, z1 + .03]) pp(Bx(.012, .006, .05), 0xe2c26a, x0 + c * w, F0 + .068, zz);   // бахрома по коротким краям
  }
  // слева: бочка, кувшины, мешки со специями
  { const barrel = (x, z, s) => { pp(LA([[0, 0], [.17 * s, 0], [.19 * s, .06 * s], [.205 * s, .2 * s], [.19 * s, .34 * s], [.17 * s, .4 * s], [0, .4 * s]], 12), 0x7a4a26, x, F, z);
      for (const y of [.09, .31]) pp(new THREE.TorusGeometry(.197 * s, .013, 4, 14), 0x3a3634, x, F + y * s, z, Math.PI / 2, 0, 0);
      pp(Cy(.16 * s, .16 * s, .02, 12), 0x5a3418, x, F + .405 * s, z) };
    barrel(2.42, .45, 1); barrel(2.85, .3, .85);
    const amph = (x, z, c, s) => { pp(LA([[0, 0], [.06 * s, 0], [.11 * s, .05 * s], [.14 * s, .16 * s], [.14 * s, .28 * s], [.1 * s, .4 * s], [.05 * s, .46 * s], [.05 * s, .52 * s], [.068 * s, .545 * s], [0, .545 * s]], 10), c, x, F, z);
      for (const sx of [-1, 1]) pp(new THREE.TorusGeometry(.05 * s, .012, 4, 8, Math.PI), c, x + sx * .075 * s, F + .44 * s, z, 0, 0, sx * Math.PI / 2) };
    amph(2.32, .95, 0xa65a36, 1); amph(2.62, 1.0, 0xcfae80, .7); amph(3.12, .45, 0x8a4a2e, .8);
    const sack = (x, z, spice) => { pp(LA([[0, 0], [.13, 0], [.16, .08], [.165, .18], [.14, .26], [.11, .29], [0, .29]], 10), 0xa88a5a, x, F, z);
      pp(new THREE.TorusGeometry(.115, .024, 4, 12), 0x8a6e44, x, F + .29, z, Math.PI / 2, 0, 0); pp(new THREE.ConeGeometry(.105, .08, 10), spice, x, F + .33, z) };
    sack(2.28, 1.62, 0xc2452d); sack(2.62, 1.72, 0xe0a526); sack(2.84, 1.44, 0x6f8a3a);
  }
  // справа у стены: свёрнутые ковры и ящики
  { const roll = (x, z, c, tilt) => { pp(Cy(.085, .085, 1.05, 10), c, x, F + .5, z, 0, 0, tilt);
      for (const t of [-.38, 0, .38]) pp(Cy(.088, .088, .05, 10), 0xd2a03a, x - Math.sin(tilt) * t * -1, F + .5 + t * Math.cos(tilt), z, 0, 0, tilt) };
    roll(5.78, .16, 0x7a2a3a, -.12); roll(5.9, .13, 0x2e4a6e, -.05); roll(5.8, .44, 0x8a6a2a, -.2);   // у правого края, за ковром продажи
    const crate = (x, y, z, s) => { pp(Bx(.36 * s, .32 * s, .36 * s), 0x8a7458, x, y + .16 * s, z);
      for (const yy of [.05, .27]) pp(Bx(.37 * s, .045 * s, .37 * s), 0x5e4c36, x, y + yy * s, z);
      pp(Bx(.4 * s, .045 * s, .02), 0x6e5a40, x, y + .16 * s, z + .185 * s, 0, 0, .7) };
    crate(3.95, F, .3, 1); crate(3.97, F + .32, .28, .8); crate(3.6, F, .22, .9);   // за торговцем, левее ковра
  }
  // медный поднос с чайником и пиалами под фонарём, по правую руку торговца
  { const tx = MERCH.x - .67, tz = ZF - .25;
    pp(Cy(.15, .15, .018, 14), 0xb8862e, tx, F + .009, tz);
    pp(LA([[0, 0], [.06, 0], [.075, .04], [.07, .08], [.045, .1], [.025, .11], [.03, .125], [0, .135]], 10), 0xd9a441, tx, F + .018, tz);
    pole(V3(tx + .06, F + .07, tz), V3(tx + .13, F + .12, tz + .02), .009, 0xd9a441);
    pp(new THREE.TorusGeometry(.04, .009, 4, 8, Math.PI), 0xd9a441, tx - .07, F + .08, tz, 0, 0, Math.PI / 2);
    for (const [dx, dz] of [[.08, .07], [-.03, .1]]) pp(Cy(.025, .02, .035, 8), 0x2f8a8a, tx + dx, F + .036, tz + dz);
  }
  // гирлянда сушёного перца
  { const x = 2.75; pole(V3(x, CD - .1, ZF - .14), V3(x, CD - .62, ZF - .14), .006, 0x3a2618);
    for (let k = 0; k < 7; k++) pp(new THREE.ConeGeometry(.024, .085, 5), k % 3 === 2 ? 0x8a3a18 : 0xb8261c, x + (k % 2 ? .022 : -.022), CD - .17 - k * .065, ZF - .14, Math.PI, 0, (k % 2 ? -1 : 1) * .5) }
  // фонарь на цепи — главный свет лавки
  SHOP.lamp = V3(MERCH.x - .3, SHOP.door - .3, ZF - .16);    // левее торговца, чтобы не закрывать его; на цепи с потолка
  SHOP.lamps = [SHOP.lamp, V3(4.95, SHOP.door - .35, .95), V3(2.55, SHOP.door - .45, .55)];   // ещё два: над ковром продажи и над добром слева — в лавке светло
  for (const L of SHOP.lamps) { const brass = 0xb8862e, nk = Math.round((C - .07 - (L.y + .19)) / .05);
    for (let k = 0; k <= nk; k++) pp(new THREE.TorusGeometry(.02, .006, 4, 6), 0x3a3634, L.x, C - .07 - k * .05, L.z, 0, k % 2 ? Math.PI / 2 : 0, 0);
    pp(Cy(.07, .09, .025, 8), brass, L.x, L.y - .11, L.z); pp(new THREE.ConeGeometry(.095, .08, 8), brass, L.x, L.y + .12, L.z);
    pp(new THREE.TorusGeometry(.03, .008, 4, 8), brass, L.x, L.y + .17, L.z);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; pp(Bx(.012, .2, .012), brass, L.x + Math.cos(a) * .072, L.y, L.z + Math.sin(a) * .072) }
    const glass = new THREE.MeshBasicMaterial({ color: 0xffd27a }); glass.userData.glow = true;
    pp(Cy(.06, .06, .19, 8), glass, L.x, L.y, L.z) }
  STALL = mergeStatic(g);
  // торговец
  const MER = createMerchant(THREE); MER.root.position.set(MERCH.x, F, MERCH.z); MER.root.rotation.y = MERCH.ry; shopG.add(MER.root);
  MER.root.traverse(o => { if (o.isMesh) { o.userData.merchant = true; o.castShadow = o.receiveShadow = false; if (!o.material.userData.warm) { o.material.color.multiply(WARM); o.material.userData.warm = true } } });
  shopG.userData.mer = MER;
}
buildStall();
const merBase = new Map();
function revealShop() { SHOP.revealed = true; lightDirty = true; setTimeout(() => toast('…лавка? Под землёй?!', 2), 500) }
const SHOP_SOLID = [[2.0, 3.28, 0, 1.95, 1.6], [3.42, 4.12, 1.02, 1.8, 1.3], [3.4, 4.18, 0, .52, 1.2], [5.64, 6.05, 0, .62, 1.3]];   // где внутри стоит добро: бочки, мешки, поднос, торговец, ящики, ковры — не пройти
const inShopRoom = (x, z, m = 0) => x > SHOP.i0 + m && x < SHOP.i1 - m && z > .05 + m && z < PIT0;
const shopHit = (x, z, y) => SHOP.revealed && inShopRoom(x, z) && SHOP_SOLID.some(([x0, x1, z0, z1, h]) => x > x0 && x < x1 && z > z0 && z < z1 && y < SHOP.floor + h);
const inSale = p => p.x > SALE.x0 - .05 && p.x < SALE.x1 + .05 && p.z > SALE.z0 - .05 && p.z < SALE.z1 + .05 && p.y > SHOP.floor - .2 && p.y < SHOP.floor + 1.4;
function nearShop() { return SHOP.revealed && CH.x > SHOP.i0 - .2 && CH.x < SHOP.i1 + .2 && CH.z < PIT0 + 1.3 && Math.abs(CH.y - SHOP.floor) < 1 }

/* ---------- лишайник, мох и гнёзда червей на стенках ----------
   украшения сидят на гранях блоков: на стенках, смотрящих в яму, и на внешнем срезе участка.
   Склеены в три меша: светящийся лишайник (тускло светится сам и чуть-чуть подсвечивает стенку вокруг), мох (его красит свет
   клетки перед гранью) и черви (шевелятся в шейдере). Выкопали блок — его украшения гаснут флажком в вершинах, без пересборки */
const LICH_L = 7;                                               // свет лишайника — приглушённый (фонарь — 15)
const MOSS = [0x1e3218, 0x29421f, 0x355427, 0x446834].map(c => new THREE.Color(c));
const LICH = [0x2a3f49, 0x36505c, 0x46636f].map(c => new THREE.Color(c)), LDOT = new THREE.Color(0x76a0b2);   // приглушённый серо-голубой
// всего два вида пятен светящегося лишайника — одни и те же везде, меняется только место на грани
const LICH_KINDS = [0, 1].map(v => { const R = k => hr(v + 11, 3, 5, 4000 + k), boxes = [], dots = [];
  if (!v) for (let k = 0; k < 14; k++) { const ang = R(k) * 6.2832, rr = Math.sqrt(R(20 + k));          // «розетка» — округлое пятно, как мох
    boxes.push([Math.cos(ang) * .15 * rr, Math.sin(ang) * .11 * rr, .04 + R(40 + k) * .045, .035 + R(60 + k) * .035, .008 + .016 * (1.1 - rr), Math.min(2, (R(80 + k) * 1.4 + (1 - rr) * 1.8) | 0)]) }
  else for (let k = 0; k < 14; k++) { const t = k / 13;                                                    // «корка» — расползается по грани вширь
    boxes.push([(t - .5) * .36 + (R(20 + k) - .5) * .03, (R(30 + k) - .5) * .07 + Math.sin(t * Math.PI) * .03, .04 + R(40 + k) * .035, .03 + R(60 + k) * .03, .008 + .014 * Math.sin(t * Math.PI), Math.min(2, (R(80 + k) * 1.3 + Math.sin(t * Math.PI) * 1.5) | 0)]) }
  for (let k = 0; k < 5; k++) dots.push(v ? [(k - 2) * .07 + (R(200 + k) - .5) * .03, (R(220 + k) - .5) * .05] : [Math.cos(k * 1.26 + .3) * .09 * (k % 2 ? 1 : .55), Math.sin(k * 1.26 + .3) * .07 * (k % 2 ? 1 : .55)]);   // светлые точки
  return { boxes, dots, hu: v ? .22 : .2, hv: v ? .08 : .15 } });
const SOIL = [0x24150c, 0x332012, 0x45291a, 0x5a3a24].map(c => new THREE.Color(c)), HOLE = new THREE.Color(0x0b0604);
function faceFrame(i, j, z, f) {                                // грань +x (f=0) или +z (f=4): центр, нормаль, оси в плоскости (u × v = n) и клетка перед ней
  const y = -(z + .5) * BH, V = (a, b, c) => new THREE.Vector3(a, b, c);
  return f === 0 ? { i, j, z, f, c: V(i + 1, y, j + .5), n: V(1, 0, 0), u: V(0, 0, -1), v: V(0, 1, 0), fi: i + 1, fj: j, fz: z }
                 : { i, j, z, f, c: V(i + .5, y, j + 1), n: V(0, 0, 1), u: V(1, 0, 0), v: V(0, 1, 0), fi: i, fj: j + 1, fz: z };
}
const onFace = (F, a, b, t) => F.c.clone().addScaledVector(F.u, a).addScaledVector(F.v, b).addScaledVector(F.n, t);
// гнёзда червей — на ближних к яме гранях декоративных стенок, каждые 2 слоя, по очереди слева и справа
const SPOTS = (CUSTOM ? (CUSTOM.worms || []).filter(([i, j, z]) => (i === 1) !== (j === 1) && z < DIG).map(([i, j, z]) => i === 1 ? ['L', j, z] : ['R', i, z])   // в конструкторе — где поставили
  : [['L', 3, 1], ['R', 4, 2], ['L', 2, 4], ['R', 3, 6], ['L', 4, 8], ['R', 5, 10], ['L', 3, 12], ['R', 2, 14], ['L', 5, 16], ['R', 4, 18]])
  .map(([s, k, z]) => { const i = s === 'L' ? 1 : k, j = s === 'L' ? k : 1; return { i, j, z, F: faceFrame(i, j, z, s === 'L' ? 0 : 4), state: 0, v0: 0, vn: 0, br: -1 } });
if (GAME.w) SPOTS.forEach((s, k) => s.state = GAME.w[k] | 0);   // черви из сохранения
const DECO = { items: [], byKey: new Map(), moss: null, lich: null, mossBase: null };
{ const bm = geoB({ al: [1] }), bl = geoB({ al: [1], gw: [0], ph: [0] }), HV = BH / 2, cl = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const moss = F => {                                           // пятно мха: комочки, погуще к середине, и пара свисающих нитей
    const R = k => hr(F.i * 7 + F.f, F.j, F.z, 100 + k), v0 = bm.pos.length / 3;
    const ca = (R(1) - .5) * .5, cb = (R(2) - .5) * (BH - .36), ra = .14 + R(3) * .14, rb = .1 + R(4) * .1;
    for (let k = 0, n = 10 + (R(5) * 8 | 0); k < n; k++) {
      const ang = R(10 + k) * 6.2832, rr = Math.sqrt(R(40 + k)), w = .045 + R(70 + k) * .05, h = .035 + R(100 + k) * .04, t = .01 + R(130 + k) * .028 * (1.2 - rr);
      const a = cl(ca + Math.cos(ang) * ra * rr, -.5 + w / 2, .5 - w / 2), b = cl(cb + Math.sin(ang) * rb * rr, -HV + h / 2, HV - h / 2);
      bBox(bm, F, onFace(F, a, b, t / 2 + .002), w / 2, h / 2, t / 2, MOSS[Math.min(3, (R(160 + k) * 2.2 + (1 - rr) * 1.8) | 0)]) }
    for (let k = 0, m = 1 + (R(200) * 3 | 0); k < m; k++) {
      const len = .05 + R(220 + k) * .13, b = Math.max(-HV + len / 2 + .01, cb - rb * .5 - len / 2);
      bBox(bm, F, onFace(F, cl(ca + (R(210 + k) - .5) * ra * 1.6, -.48, .48), b, .008), .009, len / 2, .006, MOSS[k % 2]) }
    return [v0, bm.pos.length / 3 - v0];
  };
  const lichen = (F, upper) => {                                // пятно светящегося лишайника одного из двух видов; над червями — сверху справа
    const R = k => hr(F.i * 7 + F.f, F.j, F.z, 900 + k), v0 = bl.pos.length / 3, K = LICH_KINDS[upper || R(1) < .5 ? 0 : 1];
    const ca = upper ? .26 : (R(2) - .5) * 2 * (.48 - K.hu), cb = upper ? .22 : (R(3) - .5) * 2 * (HV - .02 - K.hv);
    for (const [a, b, w, h, t, c] of K.boxes) bBox(bl, F, onFace(F, ca + a, cb + b, t / 2 + .002), w / 2, h / 2, t / 2, LICH[c]);
    K.dots.forEach(([a, b], k) => bBox(bl, F, onFace(F, ca + a, cb + b, .026), .011, .011, .006, LDOT, { gw: [1], ph: [R(10 + k)] }));
    return [v0, bl.pos.length / 3 - v0];
  };
  const add = (F, kind, [v0, vn]) => { if (!vn) return; const it = { kind, F, i: F.i, j: F.j, z: F.z, f: F.f, v0, vn, alive: true, br: -1, inner: F.f === 0 ? F.i === 1 : F.j === 1 };
    DECO.items.push(it); const key = F.i + ',' + F.j + ',' + F.z; if (!DECO.byKey.has(key)) DECO.byKey.set(key, []); DECO.byKey.get(key).push(it) };
  const spotK = new Set(SPOTS.map(s => s.i + ',' + s.j + ',' + s.z + ',' + s.F.f)), faces = [];
  for (let z = 0; z < DIG; z++) { for (let j = PIT0; j < PIT1; j++) faces.push([1, j, z, 0]); for (let i = PIT0; i < PIT1; i++) faces.push([i, 1, z, 4]) }    // стенки ямы
  for (let z = 0; z <= BOT; z++) { for (let j = 0; j < N; j++) faces.push([N - 1, j, z, 0]); for (let i = 0; i < N; i++) faces.push([i, N - 1, z, 4]) }   // внешний срез
  for (const [i, j, z, f] of faces) { if (!hasB(i, j, z)) continue; const F = faceFrame(i, j, z, f);
    if (spotK.has(i + ',' + j + ',' + z + ',' + f)) { add(F, 'lich', lichen(F, true)); continue }      // над червями — лишайник, чтобы их было видно в темноте
    if (hr(i * 7 + f, j, z, 1) < (z < 3 ? .34 : .24)) add(F, 'moss', moss(F));
    else if (z >= 2 && hr(i * 7 + f, j, z, 2) < (z < 5 ? .07 : .11)) add(F, 'lich', lichen(F, false)) }
  DECO.moss = new THREE.Mesh(bGeo(bm), decoMat('moss')); DECO.lich = new THREE.Mesh(bGeo(bl), decoMat('lich')); DECO.mossBase = Float32Array.from(bm.col);
  for (const m of [DECO.moss, DECO.lich]) { m.frustumCulled = false; m.matrixAutoUpdate = false; scene.add(m) } }
function decoGone(i, j, z) {                                    // блок выкопан — его мох и лишайник гаснут
  const L = DECO.byKey.get(i + ',' + j + ',' + z); if (!L) return;
  for (const it of L) { if (!it.alive) continue; it.alive = false; const a = (it.kind === 'moss' ? DECO.moss : DECO.lich).geometry.attributes.al; a.array.fill(0, it.v0, it.v0 + it.vn); a.needsUpdate = true }
}
function decoLight(push, OUT) {                                 // свет лишайника: на стенке ямы — в клетку перед гранью, на внешнем срезе — пятном по срезу
  OUT.fill(0);
  for (const it of DECO.items) { if (it.kind !== 'lich' || !it.alive) continue; const F = it.F;
    if (it.inner) { if (!solidAt(F.fi, F.fj, F.fz)) push(F.fi, F.fj, F.fz, LICH_L); continue }
    const pl = it.f === 0 ? 0 : NL * N, k0 = it.f === 0 ? it.j : it.i;
    for (let dk = -2; dk <= 2; dk++) for (let dz = -2; dz <= 2; dz++) { const k = k0 + dk, zz = it.z + dz; if (k < 0 || k >= N || zz < 0 || zz > BOT + 1) continue;
      const v = LICH_L - 3 * (Math.abs(dk) + Math.abs(dz)), o = pl + (zz + 1) * N + k; if (v > OUT[o]) OUT[o] = v } }
}
function shadeDeco() {                                          // мох красится светом перед гранью
  const col = DECO.moss.geometry.attributes.color, a = col.array, base = DECO.mossBase; let ch = false;
  for (const it of DECO.items) { if (it.kind !== 'moss' || !it.alive) continue; const F = it.F;
    const br = brOf((2 * Lget(F.fi, F.fj, F.fz) + Lget(F.fi, F.fj, F.fz - 1) + Lget(F.fi, F.fj, F.fz + 1)) / 4);
    if (Math.abs(br - it.br) < .003) continue; it.br = br; ch = true;
    for (let v = it.v0 * 3, e = (it.v0 + it.vn) * 3; v < e; v++) a[v] = base[v] * br }
  if (ch) col.needsUpdate = true;
}
/* гнездо червей: тёмное влажное пятно с норками. Разрыхлили лопаткой — комья земли, и черви лезут наружу сильнее.
   Собрали в банку — гнездо пропадает со стенки насовсем (state 2): иначе это бесконечная ферма */
const WORM = { mesh: null, base: null, mat: null };
function spotGeo(b, s) {
  const F = s.F, R = k => hr(s.i, s.j, s.z, 300 + k), at = (a, bb, t) => onFace(F, a, bb, t), cb = -.06, loose = s.state === 1, v0 = b.pos.length / 3;
  if (s.state === 2) { s.v0 = v0; s.vn = 0; return }
  for (let k = 0; k < 9; k++) { const ang = R(k) * 6.2832, rr = Math.sqrt(R(20 + k)), w = .08 + R(40 + k) * .07, h = .06 + R(60 + k) * .05;
    bBox(b, F, at(Math.cos(ang) * .17 * rr, cb + Math.sin(ang) * .11 * rr, .004), w / 2, h / 2, .004, SOIL[R(80 + k) * 2 | 0]) }
  for (let k = 0, n = loose ? 7 : 3; k < n; k++) {
    const a = (R(100 + k) - .5) * .32, bb = cb + (R(120 + k) - .5) * .18;
    bBox(b, F, at(a, bb, .009), .02, .016, .002, HOLE);
    const out = F.n.clone().addScaledVector(F.u, (R(140 + k) - .5) * .9).addScaledVector(F.v, (R(160 + k) - .3) * .8).normalize();
    const down = F.v.clone().negate().addScaledVector(F.u, (R(180 + k) - .5) * .8).normalize();
    addWorm(b, at(a, bb, .012), out, down, loose ? .12 + R(200 + k) * .08 : .05 + R(200 + k) * .03, R(220 + k) * 6.28, loose ? .028 : .01, loose ? 5 + R(240 + k) * 3 : 2 + R(240 + k) * 1.5, .017) }
  if (loose) for (let k = 0; k < 10; k++) { const w = .025 + R(340 + k) * .035;
    bBox(b, F, at((R(300 + k) - .5) * .44, cb + (R(320 + k) - .5) * .26, w * .4 + .006), w / 2, w * .4, w * .4, SOIL[1 + (R(360 + k) * 3 | 0)]) }
  s.v0 = v0; s.vn = b.pos.length / 3 - v0;
}
function buildWorms() {
  const b = geoB({ wa: [0, 0, 0, 0], wd: [0, 0, 0], we: [0, 0, 0] }); for (const s of SPOTS) spotGeo(b, s);
  if (WORM.mesh) { scene.remove(WORM.mesh); WORM.mesh.geometry.dispose() }
  WORM.mesh = new THREE.Mesh(bGeo(b), WORM.mat || (WORM.mat = decoMat('worm'))); WORM.mesh.frustumCulled = false; WORM.mesh.matrixAutoUpdate = false; scene.add(WORM.mesh);
  WORM.base = Float32Array.from(b.col); for (const s of SPOTS) s.br = -1; shadeWorms();
}
function shadeWorms() {
  const col = WORM.mesh.geometry.attributes.color, a = col.array; let ch = false;
  for (const s of SPOTS) { const p = onFace(s.F, 0, -.06, .3), br = Math.max(.04, lightAt(p.x, p.y, p.z));
    if (Math.abs(br - s.br) < .003) continue; s.br = br; ch = true;
    for (let v = s.v0 * 3, e = (s.v0 + s.vn) * 3; v < e; v++) a[v] = WORM.base[v] * br }
  if (ch) col.needsUpdate = true;
}
buildWorms();
/* лопатка рыхлит гнездо, пустая консервная банка в руках собирает вылезших червей */
const spotOpen = s => !solidAt(s.F.fi, s.F.fj, s.F.fz);          // перед стенкой уже выкопано — гнездо видно
function spotReach(s) { const p = onFace(s.F, 0, -.06, 0), dy = p.y - CH.y; return dy > -.2 && dy < 1.45 && Math.hypot(p.x - CH.x, p.z - CH.z) < .95 }
function spotAhead() {                                          // гнездо перед персонажем, до которого он дотягивается
  let best = null, bd = 9;
  for (const s of SPOTS) { if (s.state === 2 || !spotOpen(s) || !spotReach(s)) continue; const dx = s.F.c.x - CH.x, dz = s.F.c.z - CH.z, dd = Math.hypot(dx, dz);
    if (dx * CH.face.x + dz * CH.face.z > -.1 && dd < bd) { bd = dd; best = s } }
  return best;
}
function spotHit(h) {                                           // тап по грани стенки, на которой гнездо
  const u = h && h.object.userData; if (!u || u.kind !== 'b') return null;
  return SPOTS.find(s => s.state !== 2 && s.i === u.i && s.j === u.j && s.z === u.z && (s.F.f === 0 ? h.point.x > s.i + .97 : h.point.z > s.j + .97)) || null;
}
function useSpot(s) {
  if (!spotReach(s)) { toast('Черви далеко — надо подойти к стенке', 0); return }
  faceTo(s.F.c.x, s.F.c.z);
  const held = CH.held;
  if (held && held.type === 'tin') { if (s.state) fillTin(s); else { shakeTool('glove'); toast('Черви сидят глубоко — сначала разрыхли лопаткой') } return }
  if (held) { shakeTool(tool); toast(held.type === 'wormTin' ? 'Банка уже полная — неси торговцу' : 'Руки заняты — нужна пустая консервная банка'); return }
  if (tool === 'trowel') { if (s.state) { shakeTool('trowel'); toast('Уже разрыхлено — подставь консервную банку') } else loosen(s); return }
  toast(s.state ? 'Черви вылезли — собери их в консервную банку' : 'Тут черви. Разрыхлить бы садовой лопаткой');
}
function loosen(s) {
  s.state = 1; buildWorms(); CH.swing = .3; haptic('medium');
  const p = onFace(s.F, 0, -.06, .08); burst(p.x, p.y, p.z, ['#5a3a24', '#3a2415', '#e58ca0', '#2a190f'], 16, .5);
  toast('Разрыхлил — черви полезли наружу');
}
function fillTin(s) {                                           // пустая банка превращается в банку с червями прямо в руках
  const old = CH.held, gp = old.g.position.clone(); old.held = false; CH.held = null; removeTrash(old);
  const t = makeTrash('wormTin', gp.x, gp.y, gp.z, CH.yaw, -1); activate(t); grabItem(t);
  s.state = 2; buildWorms(); CH.swing = .3;
  const p = onFace(s.F, 0, -.06, .1); burst(p.x, p.y, p.z, ['#e58ca0', '#f6bac6', '#3a2415'], 14, .4);
  toast('Банка с червями! Гнездо опустело', 2); haptic('medium');
}

/* ---------- лестницы ----------
   лестница — предмет высотой в блок. С ней в руках тап по грани декоративной стенки (левая — грани +x блоков i=1, правая — грани +z блоков j=1)
   вешает её на этот блок; перчаткой снимается обратно в руки. Вылезти из ямы можно, только если лестница висит на каждом блоке от дна клетки до верха.
   ступенька U — на высоте (U − ½)·S, S = BH/3: три ступеньки на блок. На лестнице Кирью стоит в LAD.OFF от стенки, лицом к ней.
   у панелей (этап 2): с края панели лестницу можно подвесить вниз (снаружи, цепочкой до дна или до другой панели) и поставить вверх (стоя на панели);
   лезут по ним без смены камеры, вылезают на панель/в соседнюю клетку, внизу сходят на дно или панель, а если там пусто — срываются.
   на верху левой стенки — стартовый набор: стеллаж с 4 лестницами и ящик с фонарём; на каждом новом участке — заново */
const LAD = { S: BH / 3, OFF: .45, STAND: .065, UP: 2.8, DN: 3.6, hint: false };
const LADS = new Map();                                          // 'L3,2' -> повешенная лестница (запись в trash с t.mounted, без физики)
const ladKey = (s, k, z) => s + k + ',' + z;
const ladFace = (s, k, z) => s === 'L' ? faceFrame(1, k, z, 0) : faceFrame(k, 1, z, 4);
const sm01 = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
function ladCol(s, k) {                                         // колонна стенки: нормаль в яму, направление вбок, клетка ямы перед ней, точка в h от стенки
  const L = s === 'L';
  return { id: s + k, kind: 'W', s, k, px: L ? PIT0 : k + .5, pz: L ? k + .5 : PIT0, n: L ? V3(1, 0, 0) : V3(0, 0, 1), t: L ? V3(0, 0, 1) : V3(1, 0, 0), a: isAct(L ? PIT0 : k, L ? k : PIT0), at: h => L ? [PIT0 + h, k + .5] : [k + .5, PIT0 + h] };
}
/* колонна — вертикаль, где висят лестницы. У стенки: 'L3' / 'R4'. У панели (этап 2): 'H<i>_<j>_<z>_<e>' — висит вниз с края панели (i,j,z) в сторону e,
   Кирью лезет снаружи, сверху выходит на панель; 'S<i>_<j>_<z>_<e>' — стоит на панели у её края e, Кирью лезет с панели, сверху выходит в соседнюю клетку.
   Блок z колонны — лестница от −z·BH до −(z+1)·BH. Ключ в LADS: id колонны + ',' + z. n — от плоскости лестницы к тому, кто лезет; px,pz — середина плоскости */
const LAD_E = [[1, 0], [-1, 0], [0, 1], [0, -1]], COLS = new Map();
function colById(id) {
  let C = COLS.get(id); if (C) return C;
  if (id[0] === 'L' || id[0] === 'R') { C = ladCol(id[0], +id.slice(1)) }
  else { const [i, j, z, e] = id.slice(1).split('_').map(Number), [ex, ez] = LAD_E[e], H = id[0] === 'H', n = H ? V3(ex, 0, ez) : V3(-ex, 0, -ez), px = i + .5 + ex * .5, pz = j + .5 + ez * .5;
    C = { id, kind: id[0], i, j, za: z, e, n, t: V3(Math.abs(ez), 0, Math.abs(ex)), a: H ? isAct(i + ex, j + ez) : isAct(i, j), px, pz, at: h => [px + n.x * h, pz + n.z * h] } }
  COLS.set(id, C); return C;
}
const freeId = (kind, i, j, z, e) => kind + i + '_' + j + '_' + z + '_' + e;
const segHas = (C, z) => LADS.has(C.id + ',' + z);
const runTop = (C, z) => { while (z > 0 && segHas(C, z - 1)) z--; return z };          // верхний блок цепочки, в которой блок z
const runBot = (C, z) => { while (segHas(C, z + 1)) z++; return z };                  // нижний
function segPose(C, z) {                                         // где висит лестница блока z колонны: центр плоскости, нормаль, ось вбок, положение и поворот модели
  if (C.kind === 'W') { const F = ladFace(C.s, C.k, z); return { c: F.c, n: F.n, u: F.u, p: F.c.clone().addScaledVector(F.n, LAD.STAND), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(0, 1, 0), F.n, F.u)) } }
  const c = V3(C.px, -(z + .5) * BH, C.pz), u = V3(0, 1, 0).cross(C.n);
  return { c, n: C.n, u, p: c.clone().addScaledVector(C.n, .035), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(0, 1, 0), C.n, u)) };
}
function ladExitY(C, zt) {                                       // куда вылезти над верхним блоком zt: поверхность за плоскостью на высоте −zt·BH (или null)
  const [x, z] = C.at(-.42), y = -zt * BH, g = groundAt(x, z, y + .3); return g !== null && Math.abs(g - y) < .06 ? g : null;
}
function ladBaseOk(C, zb) {                                      // есть на чём встать под лестницей: дно клетки или панель в слое zb
  if (C.a < 0) return false; const [i, j] = ACT[C.a]; return d[C.a] === zb || PANELS.has(panKey(i, j, zb));
}
function ladRun(C, zr) {                                         // цепочка, где блок zr: верх/низ, ступеньки, есть ли выход сверху и опора снизу
  const zt = runTop(C, zr), zb = runBot(C, zr) + 1, ex = ladExitY(C, zt) !== null, uBot = -3 * zb + 1;
  return { zt, zb, ex, base: ladBaseOk(C, zb), uBot, uOv: -3 * zt - 3, uMax: ex ? null : Math.max(uBot, -3 * zt - 4) };
}
function ladReach(F) { const dy = F.c.y - CH.y; return dy > -1 && dy < 1.45 && Math.hypot(F.c.x - CH.x, F.c.z - CH.z) < .95 }
const LAD_WHY = { panel: 'Мешает панель — лестница легла бы сквозь неё', no: 'Лестницу — только на стенку ямы', shop: 'На лавку торговца лестницу не повесить', busy: 'Тут уже висит лестница', far: 'Не дотянуться — подойди ближе' };
function ladOk(s, k, z) {                                        // '' — можно повесить; иначе причина
  if (k < PIT0 || k >= PIT1 || z < 0) return 'no';
  const i = s === 'L' ? 1 : k, j = s === 'L' ? k : 1, a = ladCol(s, k).a;
  if (inShop(i, j, z)) return 'shop';
  if (!hasB(i, j, z) || a < 0 || d[a] <= z) return 'no';
  if (LADS.has(ladKey(s, k, z))) return 'busy';
  if (PANELS.has(s === 'L' ? panKey(PIT0, k, z) : panKey(k, PIT0, z))) return 'panel';
  return ladReach(ladFace(s, k, z)) ? '' : 'far';
}
function mountLadder(s, k, z, quiet) { return mountSeg(ladCol(s, k), z, quiet) }
function mountSeg(C, z, quiet) {
  const key = C.id + ',' + z; if (LADS.has(key)) return null;
  const P = segPose(C, z), t = makeTrash('ladder', 0, 0, 0, 0, -1), br = M(0x3a3f45), W = C.kind === 'W';
  if (W) for (const x of [-1, 1]) for (const zz of [-1, 1]) {     // железные скобы до стенки
    const m = new THREE.Mesh(new THREE.BoxGeometry(.05, LAD.STAND, .045), br); m.position.set(x * (BH / 2 - .1), -LAD.STAND / 2, zz * .2);
    m.castShadow = m.receiveShadow = true; m.userData.t = t; t.g.add(m) }
  else if (C.kind === 'H' && z === C.za) for (const zz of [-1, 1]) {   // висит с края панели: два крюка за край
    const m = new THREE.Mesh(new THREE.BoxGeometry(.06, .05, .045), br); m.position.set(BH / 2 + .01, -.02, zz * .2); m.castShadow = true; m.userData.t = t; t.g.add(m) }
  t.g.position.copy(P.p); t.g.quaternion.copy(P.q); t.g.updateMatrixWorld(true);
  Object.assign(t, { active: true, mounted: key, lc: C.id, lz: z }, W ? { ls: C.s, lk: C.k } : {}); LADS.set(key, t);
  if (W && !quiet) { const F = ladFace(C.s, C.k, z); const sp = SPOTS.find(q => q.i === F.i && q.j === F.j && q.z === z && q.F.f === F.f);   // повесили поверх червей — гнездо пропадает
    if (sp && sp.state !== 2) { sp.state = 2; buildWorms(); toast('Черви расползлись из-под лестницы', 0) } }
  return t;
}
function takeLadder(t) {                                         // перчаткой: лестница со стенки — в руки
  if (CH.state === 'walk' && underFeetFalls(null, t)) { toast('Не снять — на ней держится панель, на которой стоишь', 0); return }
  const p = t.g.position.clone(); LADS.delete(t.mounted); removeTrash(t); faceTo(p.x, p.z);
  const it = makeTrash('ladder', CH.x + CH.face.x * .35, CH.y + 1, CH.z + CH.face.z * .35, CH.yaw, -1); activate(it); grabItem(it);
  burst(p.x, p.y, p.z, ['#8c7a6a', '#5e4c42'], 6, .3); structCascade();
}
/* ---------- куда можно повесить лестницу: одно правило для всех колонн ----------
   у стенки — на грань декоративной стенки, у панели — с края вниз (H) или стоя на ней вверх (S). Новая лестница всегда продолжает что-то:
   стоит на дне/панели, висит под лестницей выше или стоит на лестнице ниже; у стенки ещё можно повесить верхнюю, стоя наверху.
   Висящих в воздухе обрывков не бывает — поэтому «нижней не хватает» случается только у цепочки, которая сверху не дотянулась до низа */
function freeOk(C, z, noReach) {                                 // у панели: '' — можно; иначе причина
  const [ex, ez] = LAD_E[C.e];
  if (C.a < 0 || isAct(C.i + ex, C.j + ez) < 0 || z < 0 || !PANELS.has(panKey(C.i, C.j, C.za))) return 'no';   // край — над ямой, не к стенке (там своя)
  if (C.kind === 'H' ? z < C.za : z >= C.za) return 'no';
  if (d[C.a] <= z) return 'no';                                  // там, где полезет Кирью, — земля
  if (segHas(C, z)) return 'busy';
  const [ci, cj] = ACT[C.a]; if (PANELS.has(panKey(ci, cj, z))) return 'panel';
  if (C.kind === 'H' && PANELS.has(panKey(ci, cj, C.za))) return 'panel';   // край не свободен: снаружи на той же высоте панель
  const O = freeId(C.kind === 'H' ? 'S' : 'H', C.i, C.j, C.za, C.e) + ',';   // на одном краю — либо вниз, либо вверх
  for (const k of LADS.keys()) if (k.startsWith(O)) return 'edge';
  for (const t of LADS.values()) { if (t.lz !== z || t.lc === C.id) continue; const o = colById(t.lc); if (Math.abs(o.px - C.px) < .01 && Math.abs(o.pz - C.pz) < .01) return 'busy' }
  if (C.kind === 'H' ? z > C.za && !segHas(C, z - 1) : z < C.za - 1 && !segHas(C, z + 1)) return 'air';   // только цепочкой от панели
  if (noReach) return '';
  return CH.state === 'walk' && ladReach(segPose(C, z)) ? '' : 'far';
}
function wallOk(C, z, noReach) {                                 // у стенки: то же, что ladOk, плюс «продолжает что-то»
  const r = ladOk(C.s, C.k, z); if (r && !(noReach && r === 'far')) return r;
  const [ci, cj] = ACT[C.a];
  const on = segHas(C, z + 1) || segHas(C, z - 1) || z === 0 || d[C.a] === z + 1 || PANELS.has(panKey(ci, cj, z + 1));
  return on ? '' : 'air';
}
const segOk = (C, z, noReach) => C.kind === 'W' ? wallOk(C, z, noReach) : freeOk(C, z, noReach);
function ladCands() {                                            // все места, куда сейчас можно повесить лестницу из рук: [id колонны, блок]
  const out = [], zf = Math.round(-CH.y / BH);
  for (const s of ['L', 'R']) for (let k = PIT0; k < PIT1; k++) { const C = colById(s + k); if (C.a < 0) continue;
    for (let z = Math.max(0, zf - 3); z <= zf + 1; z++) if (!wallOk(C, z)) out.push([C.id, z]) }
  for (const p of PANELS.values()) for (let e = 0; e < 4; e++) for (const kind of ['H', 'S']) {
    const C = colById(freeId(kind, p.i, p.j, p.z, e)); if (C.a < 0) continue;
    const z0 = kind === 'H' ? p.z : p.z - 1, z = !segHas(C, z0) ? z0 : kind === 'H' ? runBot(C, z0) + 1 : runTop(C, z0) - 1;
    if (!freeOk(C, z)) out.push([C.id, z]) }
  return out;
}
function ladAhead() {                                            // одно место — перед Кирью, ближе к рукам; его и подсвечиваем
  if (!CH.held || CH.held.type !== 'ladder' || CH.state !== 'walk') return null;
  let best = null, bs = 1e9; const fx = CH.x + CH.face.x * .5, fz = CH.z + CH.face.z * .5;
  for (const [id, z] of ladCands()) { const P = segPose(colById(id), z), s = Math.hypot(P.c.x - fx, P.c.z - fz) * 3 + Math.abs(P.c.y - CH.y - .6); if (s < bs) { bs = s; best = [id, z] } }
  return best;
}
function ladPlace(id, z) {                                       // повесить лестницу из рук
  const C = colById(id), t = CH.held; t.held = false; CH.held = null; removeTrash(t);
  const P = segPose(C, z); faceTo(P.c.x, P.c.z); mountSeg(C, z, false); CH.swing = .3; haptic('medium');
  const b = P.c.clone().addScaledVector(P.n, .1); burst(b.x, b.y, b.z, ['#d9a35c', '#8c7a6a', '#5e4c42'], 8, .3);
  if (!LAD.hint) { LAD.hint = true; toast('Держится. Упрись в лестницу джойстиком — полезешь', 1) }
}
const placeLadder = (s, k, z) => ladPlace(s + k, z), placeFree = ladPlace;
function ladWall(x0, z0, x1, z1, y) {                            // лестница у панели посреди ямы — сквозь неё не пройти (упёрся — значит лезет)
  for (const t of LADS.values()) { if (t.lc[0] !== 'H' && t.lc[0] !== 'S') continue;
    if (-(t.lz + 1) * BH > y + 1.5 || -t.lz * BH < y + .05) continue;   // не на высоте Кирью
    const C = colById(t.lc), s0 = (x0 - C.px) * C.n.x + (z0 - C.pz) * C.n.z, s1 = (x1 - C.px) * C.n.x + (z1 - C.pz) * C.n.z, lat = Math.abs((x1 - C.px) * C.t.x + (z1 - C.pz) * C.t.z);
    if (s0 * s1 <= 0 && lat < .5 + R * .5) return true }
  return false;
}
/* подсветка: полупрозрачная лестница там, куда повесится (в руках — одно место; на лестнице с лестницей на боку — над верхом или под низом цепочки) */
const LGH = { g: new THREE.Group(), pool: [], mat: new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: .35, depthWrite: false }) };
scene.add(LGH.g);
function ladGhosts(now) {
  const T = [];
  if (CH.state === 'ladder') { for (const z of ladExt(CH.lad)) T.push([CH.lad.C.id, z]) }
  else { const f = ladAhead(); if (f) T.push(f) }
  LGH.mat.opacity = .22 + .16 * (.5 + .5 * Math.sin(now * .006));
  while (LGH.pool.length < T.length) { const m = new THREE.Mesh(new THREE.BoxGeometry(BH, .1, .52), LGH.mat); m.renderOrder = 5; LGH.g.add(m); LGH.pool.push(m) }
  LGH.pool.forEach((m, k) => { const t = T[k]; m.visible = !!t; if (t) { const P = segPose(colById(t[0]), t[1]); m.position.copy(P.p).addScaledVector(P.n, .05); m.quaternion.copy(P.q); m.userData.lghost = t } });
}
function ladFromHit(h) {                                         // тап пришёлся в грань декоративной стенки, обращённую к яме
  const u = h && h.object.userData; if (!u || u.kind !== 'b') return null;
  if (u.i === 1 && u.j >= PIT0 && u.j < PIT1 && h.point.x > 1.97) return { s: 'L', k: u.j, z: u.z };
  if (u.j === 1 && u.i >= PIT0 && u.i < PIT1 && h.point.z > 1.97) return { s: 'R', k: u.i, z: u.z };
  return null;
}
/* наращивание с лестницы: лестница на боку, Кирью долез до края цепочки — выше вылезти некуда (или внизу пусто). Тап по подсветке (или клавиша действия):
   снимает лестницу с бока и вешает над верхом (или под низом), остаётся на месте */
function ladExt(L) {                                             // блоки, куда сейчас можно повесить лестницу с лестницы
  const out = []; if (!L || L.carry !== 'ladder' || L.ph !== 'climb') return out;
  const C = L.C, R = ladRun(C, L.zr);
  if (R.uMax !== null && R.zt > 0 && Math.abs(L.u - R.uMax) < .01 && !segOk(C, R.zt - 1, true)) out.push(R.zt - 1);
  if (!R.base && Math.abs(L.u - R.uBot) < .01 && !segOk(C, R.zb, true)) out.push(R.zb);
  return out;
}
function ladPlaceTap(h) {                                         // тап (или действие), пока Кирью на лестнице
  const L = CH.lad; if (!L || L.ph !== 'climb') return;
  if (L.carry === 'panel') { panLadPlace(h); return }
  if (L.carry !== 'ladder') { if (h) toast('Руки заняты лестницей', 0); return }
  const E = ladExt(L), g = h && h.object.userData.lghost;
  if (!E.length) { toast(ladRun(L.C, L.zr).ex ? 'Тут уже можно вылезти' : 'Долезь до края лестницы — туда, где её не хватает', 0); return }
  if (h && !g) { toast('Тапни по подсвеченному месту', 0); return }
  const z = g ? g[1] : E[0]; if (g && (g[0] !== L.C.id || !E.includes(z))) return;
  Object.assign(L, { ph: 'place', t: 0, ext: { z } });
}
function ladderInReach() {                                       // повешенная лестница перед Кирью, до которой он дотягивается
  let best = null, bd = 9;
  for (const t of LADS.values()) { const F = segPose(colById(t.lc), t.lz); if (!ladReach(F)) continue;
    const dx = F.c.x - CH.x, dz = F.c.z - CH.z; if (dx * CH.face.x + dz * CH.face.z <= 0) continue;
    const dd = Math.abs(F.c.y - CH.y - .5); if (dd < bd) { bd = dd; best = t } }
  return best;
}
/* ---------- стартовый набор: стеллаж с лестницами и ящик с фонарём на верху левой стенки ---------- */
const RACK = { x0: .12, x1: 1.12, z0: .86, z1: 2.95, top: 1.24, mid: 1.72 }, CRATE = { x0: .3, x1: .86, z0: 3.02, z1: 3.56, top: .46 };   // стеллаж — как шкаф: слева лестницы, справа панели
const KIT = { g: new THREE.Group(), rk: 4, pk: 4, lads: [] }; scene.add(KIT.g);
const TBL = { x0: .76, x1: 1.44, z0: 3.8, z1: 4.6, top: .68 }, KZP = { x: .42, z: 4.24, ry: 1.25, r: .24 };   // стол Кудзуя-сан и где стоит он сам
const kitHit = (x, z, y) => (x > RACK.x0 && x < RACK.x1 && z > RACK.z0 && z < RACK.z1 && y < RACK.top - .05) || (x > CRATE.x0 && x < CRATE.x1 && z > CRATE.z0 && z < CRATE.z1 && y < CRATE.top - .05)
  || (x > TBL.x0 - .03 && x < TBL.x1 + .03 && z > TBL.z0 - .03 && z < TBL.z1 + .03 && y < TBL.top - .05) || (Math.hypot(x - KZP.x, z - KZP.z) < KZP.r && y < 1.1);
{ const kb = (g, x0, x1, y0, y1, z0, z1, c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), M(c)); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g.add(m) };
  const r = new THREE.Group(), D = 0x6b4424, Dd = 0x4e301a, Lc = 0x8a5a30;
  { const { x0, x1, z0, z1, top, mid } = RACK;   // шкаф без дверей: стойки, перекладина для вешалок, полка снизу
  for (const x of [x0, x1 - .07]) for (const z of [z0, mid - .035, z1 - .07]) kb(r, x, x + .07, 0, top, z, z + .07, D);   // стойки: по углам и посередине
  for (const x of [x0, x1 - .07]) kb(r, x - .005, x + .075, top - .07, top, z0, z1, Dd);   // верхние связи вдоль
  for (const z of [z0, mid - .035, z1 - .07]) kb(r, x0, x1, top - .07, top, z, z + .07, Dd);   // и поперёк
  kb(r, x0, x1, .02, .08, z0, z1, Dd); kb(r, x0 + .04, x1 - .04, .06, .09, z0 + .04, z1 - .04, Lc);   // низ — полка
  kb(r, (x0 + x1) / 2 - .025, (x0 + x1) / 2 + .025, top - .14, top - .1, z0, z1, 0xb9c0c8); }   // перекладина для вешалок (железная)
  mergeParts(r); r.traverse(o => { if (o.isMesh) { o.userData.rack = true; o.castShadow = o.receiveShadow = true } }); KIT.g.add(r);
  const c = new THREE.Group(), W0 = 0x9a6436, W1 = 0x7a4c28, W2 = 0x553319, { x0, x1, z0, z1, top } = CRATE;
  kb(c, x0 + .02, x1 - .02, 0, top - .02, z0 + .02, z1 - .02, W0);
  for (const y of [.03, .2, .37]) kb(c, x0, x1, y, y + .06, z0, z1, W1);                 // планки по кругу
  for (const [x, z] of [[x0, z0], [x1 - .05, z0], [x0, z1 - .05], [x1 - .05, z1 - .05]]) kb(c, x, x + .05, 0, top, z, z + .05, W2);   // рёбра по углам
  kb(c, x0 + .01, x1 - .01, top - .03, top, z0 + .01, z1 - .01, W1);                       // крышка
  mergeParts(c); c.traverse(o => { if (o.isMesh) { o.userData.crate = true; o.castShadow = o.receiveShadow = true } }); KIT.g.add(c);
  for (const b of [RACK, CRATE]) { const body = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G_BLOCK, collisionFilterMask: G_TRASH });
    body.addShape(new CANNON.Box(new CANNON.Vec3((b.x1 - b.x0) / 2, b.top / 2, (b.z1 - b.z0) / 2))); body.position.set((b.x0 + b.x1) / 2, b.top / 2, (b.z0 + b.z1) / 2); world.addBody(body) } }
function rackShow() {                                            // что висит на стеллаже: лестницы и панели боком, как вещи в шкафу
  for (const m of KIT.lads) KIT.g.remove(m); KIT.lads = [];
  const bar = RACK.top - .12, cx = (RACK.x0 + RACK.x1) / 2, hook = (g, y) => { const h = new THREE.Mesh(new THREE.TorusGeometry(.035, .009, 4, 8, Math.PI * 1.3), M(0x3a3f45)); h.position.set(0, y, 0); h.rotation.set(0, Math.PI / 2, Math.PI * .85); g.add(h) };
  const add = (build, y, z, basis) => { const w = new THREE.Group(), g = new THREE.Group(); build(g); mergeParts(g); g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...basis));
    g.position.y = y; w.add(g); hook(w, bar - .02); w.position.set(cx, 0, z);
    w.traverse(o => { if (o.isMesh) { o.userData.rack = true; o.castShadow = o.receiveShadow = true } }); KIT.g.add(w); KIT.lads.push(w) };
  const w = V3(Math.SQRT1_2, 0, Math.SQRT1_2);                     // повёрнуты на 45° — к камере ребром: каждая видна отдельно
  for (let n = 0; n < KIT.rk; n++) add(g => TYPES.ladder.build(g), bar - .04 - BH / 2, RACK.z0 + .21 + n * .14, [V3(0, 1, 0), V3(-Math.SQRT1_2, 0, Math.SQRT1_2), w]);   // длина — вниз
  for (let n = 0; n < KIT.pk; n++) add(g => TYPES.panel.build(g), bar - .04 - .49, RACK.mid + .39 + n * .15, [w, V3(Math.SQRT1_2, 0, -Math.SQRT1_2), V3(0, 1, 0)]);
}
const rackNear = () => Math.abs(CH.y) < .3 && CH.x > RACK.x1 - .1 && CH.x < RACK.x1 + .9 && CH.z > RACK.z0 - .3 && CH.z < RACK.z1 + .3;
function useRack(hz) {                                          // hz — куда тапнули (иначе — где стоит Кирью): слева лестницы, справа панели
  if (!rackNear()) { toast('Надо подойти к стеллажу', 0); return }
  faceTo(RACK.x0, Math.max(RACK.z0, Math.min(RACK.z1, CH.z)));
  const held = CH.held;
  if (held) {
    if (held.type === 'ladder') { if (KIT.rk >= 4) { toast('Лестниц на стеллаже и так полно'); return } KIT.rk++ }
    else if (held.type === 'panel') { if (KIT.pk >= 4) { toast('Панелей на стеллаже и так полно'); return } KIT.pk++ }
    else { shakeTool(tool); toast('На стеллаж — только лестницы и панели'); return }
    held.held = false; CH.held = null; removeTrash(held); rackShow(); haptic('light'); return }
  if (tool !== 'glove') { shakeTool(tool); toast(KIT.rk + KIT.pk ? 'Со стеллажа берут перчаткой' : 'Стеллаж пустой', 0); return }
  let pan = (hz == null ? CH.z : hz) > RACK.mid; if (pan && !KIT.pk) pan = false; else if (!pan && !KIT.rk) pan = true;
  if (!(pan ? KIT.pk : KIT.rk)) { shakeTool('glove'); toast('Стеллаж пустой'); return }
  if (pan) { panRackTake(); return }
  KIT.rk--; rackShow();
  const t = makeTrash('ladder', CH.x + CH.face.x * .35, CH.y + 1, CH.z + CH.face.z * .35, CH.yaw, -1); activate(t); grabItem(t);
}
/* ---------- навесные панели: площадки над ямой ----------
   панель — дощатая плита в клетку ямы. С панелью в руках подсвечено одно место перед Кирью (на уровне ног или на блок выше, не над головой):
   тап по нему (или клавиша действия) вешает, тап мимо — кладёт на пол. Лестница может стоять на панели — с панели на неё и залезают. С панелью в руках можно лезть по лестнице (панель на боку) и повесить её сбоку от лестницы. Держится, если стоит вплотную к боковой стенке (на высоте, где у стенки есть блок)
   или вплотную к другой висящей панели на той же высоте. Сняли опору — всё, что больше ни за что не держится, падает вниз.
   Верх панели — на границе слоёв (как пол клетки): «на высоте двух блоков» — значит верх на 2 блока выше пола, и Кирью пройдёт под ней, пригнувшись.
   На панели стоят и кладут вещи, как на земле. Снимают перчаткой (кроме той, на которой стоишь).
   Держится панель и на верхушке лестницы, стоящей на другой панели (в клетке, куда с неё вылезают): залез повыше — сделал площадку.
   Снять нельзя то, без чего рухнет панель под ногами. Хранятся в сохранении участка (pn: ['i,j,z']); при переезде на другой участок пропадают */
const PAN = { T: .095, hint: false };                           // толщина плиты
const PANELS = new Map();                                       // 'i,j,z' -> { i, j, z, g, body }
const PANG = new THREE.Group(); scene.add(PANG);
const panKey = (i, j, z) => i + ',' + j + ',' + z;
const panTop = z => -z * BH;
function panelMesh(g) {                                         // доски настила лавки, но сбитые в щит: 7 досок, две поперечины снизу, обвязка по краю, шляпки гвоздей
  const wood = [0x8a5a34, 0x7a4e2c, 0x95653b, 0x6e4426].map(c => M(c)), dk = M(0x5a3a20), nail = M(0x9aa3ab), T = PAN.T, bw = .985 / 7;
  for (let k = 0; k < 7; k++) part(g, new THREE.BoxGeometry(.97, .055, bw - .008), wood[k % 4], 0, T - .0275 + ((k * 7) % 3 - 1) * .002, -.49 + bw * (k + .5));
  part(g, new THREE.BoxGeometry(.95, .012, .95), wood[1], 0, T - .055 - .002, 0);     // подложка: в щели между досками видно дерево, а не тёмную яму
  for (const x of [-.36, .36]) part(g, new THREE.BoxGeometry(.11, T - .055, .98), dk, x, (T - .055) / 2, 0);     // поперечины снизу
  for (const z of [-.47, .47]) part(g, new THREE.BoxGeometry(1, .045, .06), dk, 0, T - .022, z);                   // обвязка по краям
  for (const x of [-.36, .36]) for (let k = 0; k < 7; k++) part(g, new THREE.BoxGeometry(.022, .006, .022), nail, x, T + .001, -.49 + bw * (k + .5));
}
Object.assign(TYPES, {
  panel: { name: 'Навесная панель', cat: 'gear', size: 2, mass: 2, noRecv: true,   // плита в клетку: вешается на стенку ямы или к другой панели
    build(g) { panelMesh(g) },
    shapes: () => [[new CANNON.Box(new CANNON.Vec3(.49, PAN.T / 2, .49)), [0, PAN.T / 2, 0]]] },
});
const pAct = (i, j) => isAct(i, j);
function panAnchor(i, j, z) {                                   // вплотную к боковой стенке, и у стенки на этой высоте есть блок
  return (i === PIT0 && hasB(i - 1, j, z)) || (j === PIT0 && hasB(i, j - 1, z) && !inShop(i, j - 1, z));
}
const PAN_N = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function panOk(i, j, z) {                                       // '' — можно повесить; иначе причина
  const a = pAct(i, j); if (a < 0 || z < 0) return 'no';
  if (PANELS.has(panKey(i, j, z))) return 'busy';
  if (d[a] <= z) return 'ground';
  for (const t of LADS.values()) if (t.lz === z && colById(t.lc).a === a) return 'ladder';   // лестница в этой клетке на этой высоте
  if (!panAnchor(i, j, z) && !PAN_N.some(([di, dj]) => PANELS.has(panKey(i + di, j + dj, z))) && !ladTopAt(i, j, z)) return 'air';
  return '';
}
const PAN_WHY = { no: 'Панель — только над ямой', busy: 'Тут уже висит панель', ground: 'Тут земля — панель вешают над пустотой', ladder: 'Мешает лестница',
  air: 'Не за что зацепить: нужна стенка рядом, другая панель на той же высоте или верх стоящей лестницы', far: 'Не дотянуться', self: 'Сам тут стоишь' };
function panReach(i, j, z, take) {                              // дотягивается ли Кирью: соседняя клетка, на уровне ног или на блок выше (не над головой —
  if (CH.state !== 'walk') return 'far';                        // иначе панелями, как ступеньками, выпрыгнуть наверх). Снять перчаткой — и висящую над головой
  const dy = panTop(z) - CH.y, cx = i + .5, cz = j + .5, own = cellAt(CH.x, CH.z) === pAct(i, j);
  if (dy < -.05 || dy > (take ? 2 : 1) * BH + .05) return 'far';
  if (Math.max(Math.abs(cx - CH.x), Math.abs(cz - CH.z)) > 1.35) return 'far';
  if (own && dy < 2 * BH - .05) return 'self';                  // в свою клетку — нельзя (только снять над головой)
  return '';
}
function mountPanel(i, j, z) {
  const key = panKey(i, j, z); if (PANELS.has(key)) return null;
  const g = new THREE.Group(); panelMesh(g); mergeParts(g); g.position.set(i + .5, panTop(z) - PAN.T, j + .5);
  g.traverse(o => { if (o.isMesh) { o.userData.panel = key; o.castShadow = true; o.receiveShadow = false } }); PANG.add(g);   // без приёма тени: на свету тень от самой себя ложится полосами
  const body = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: G_BLOCK, collisionFilterMask: G_TRASH });
  body.addShape(new CANNON.Box(new CANNON.Vec3(.5, PAN.T / 2, .5))); body.position.set(i + .5, panTop(z) - PAN.T / 2, j + .5); world.addBody(body);
  const p = { i, j, z, g, body }; PANELS.set(key, p); return p;
}
function unmountPanel(p) { PANELS.delete(panKey(p.i, p.j, p.z)); PANG.remove(p.g); world.removeBody(p.body) }
/* что держится: панели — от стенки, по соседям на той же высоте и на верхушке стоящей лестницы (в клетке, куда с неё вылезают);
   лестницы у панелей — цепочкой от своей панели. Сняли опору — всё, что больше ни на чём не держится, падает (лестницы у стенок держатся сами) */
function structSupport() {
  const pan = new Set(), lad = new Set(), q = [];
  const addP = k => { const p = PANELS.get(k); if (p && !pan.has(k)) { pan.add(k); q.push(p) } };
  for (const [k, p] of PANELS) if (panAnchor(p.i, p.j, p.z)) addP(k);
  while (q.length) { const p = q.pop();
    for (const [di, dj] of PAN_N) addP(panKey(p.i + di, p.j + dj, p.z));
    for (let e = 0; e < 4; e++) {
      const H = freeId('H', p.i, p.j, p.z, e); for (let z = p.z; LADS.has(H + ',' + z); z++) lad.add(H + ',' + z);
      const S = freeId('S', p.i, p.j, p.z, e); let z = p.z - 1; if (!LADS.has(S + ',' + z)) continue;
      for (; z >= 0 && LADS.has(S + ',' + z); z--) lad.add(S + ',' + z);
      addP(panKey(p.i + LAD_E[e][0], p.j + LAD_E[e][1], z + 1)) } }
  return { pan, lad };
}
const panSupported = () => structSupport().pan;
function ladTopAt(i, j, z) {                                    // верхушка стоящей (и держащейся) лестницы, с которой вылезают в клетку (i,j) на высоте z
  let any = false; for (const k of LADS.keys()) if (k[0] === 'S') { any = true; break } if (!any) return false;
  const { lad } = structSupport();
  for (const k of lad) { if (k[0] !== 'S') continue; const c = k.lastIndexOf(','), id = k.slice(0, c), zs = +k.slice(c + 1);
    if (zs !== z || lad.has(id + ',' + (z - 1))) continue; const C = colById(id), [ex, ez] = LAD_E[C.e]; if (C.i + ex === i && C.j + ez === j) return true }
  return false;
}
function structCascade() {                                      // повисло в воздухе — падает обычной вещью
  const { pan, lad } = structSupport(), fell = [...PANELS.entries()].filter(([k]) => !pan.has(k)).map(([, p]) => p);
  for (const p of fell) { unmountPanel(p);
    const t = makeTrash('panel', p.i + .5, panTop(p.z) - PAN.T + .002, p.j + .5, 0, -1); activate(t); t.body.velocity.set(0, -.4, 0); t.body.angularVelocity.set(rnd(-.6, .6), 0, rnd(-.6, .6)); wakeNear(t) }
  const lf = [...LADS.values()].filter(t => (t.lc[0] === 'H' || t.lc[0] === 'S') && !lad.has(t.mounted));
  for (const t of lf) { const p = t.g.position.clone(), q = t.g.quaternion.clone(); LADS.delete(t.mounted); removeTrash(t);
    const it = makeTrash('ladder', p.x, p.y, p.z, 0, -1); activate(it); it.body.quaternion.set(q.x, q.y, q.z, q.w); it.body.angularVelocity.set(rnd(-1, 1), 0, rnd(-1, 1)); wakeNear(it) }
  const n = fell.length + lf.length;
  if (n) { haptic('medium'); toast(n > 1 ? `Обвалилось ещё ${n}: ` + [fell.length ? fell.length + ' пан.' : '', lf.length ? lf.length + ' лестн.' : ''].filter(Boolean).join(' и ') + ' — больше не на чем держаться'
    : fell.length ? 'Обвалилась панель — больше не за что держаться' : 'Упала лестница — не на чем держаться', 1) }
  for (const t of trash) if (t.body && t.active && !t.held) t.body.wakeUp();
}
const panCascade = structCascade, ladFreeCheck = structCascade;
function placePanel(i, j, z) {
  const t = CH.held; t.held = false; CH.held = null; removeTrash(t);
  faceTo(i + .5, j + .5); mountPanel(i, j, z); CH.swing = .3; haptic('medium');
  burst(i + .5, panTop(z), j + .5, ['#8a5a34', '#95653b', '#5a3a20'], 10, .3);
  for (const o of trash) if (o.body && o.active && !o.held && Math.abs(o.body.position.x - i - .5) < 1.2 && Math.abs(o.body.position.z - j - .5) < 1.2) o.body.wakeUp();
  if (!PAN.hint) { PAN.hint = true; toast('Держится. К ней можно цеплять следующие панели', 1) }
}
function underFeetFalls(skipPan, skipLad) {                    // уберём панель/лестницу — не рухнет ли то, на чём стоит Кирью
  const sp = [...PANELS.values()].filter(q => q !== skipPan && panStandOn(q)); if (!sp.length) return false;
  const p0 = skipPan && PANELS.get(panKey(skipPan.i, skipPan.j, skipPan.z)), l0 = skipLad && LADS.get(skipLad.mounted);
  if (p0) PANELS.delete(panKey(p0.i, p0.j, p0.z)); if (l0) LADS.delete(l0.mounted);
  const { pan } = structSupport();
  if (p0) PANELS.set(panKey(p0.i, p0.j, p0.z), p0); if (l0) LADS.set(l0.mounted, l0);
  return sp.every(q => !pan.has(panKey(q.i, q.j, q.z)));
}
function takePanel(p) {
  if (!panStandOn(p) && underFeetFalls(p, null)) { toast('Не снять — рухнет панель, на которой стоишь', 0); return }
  const why = panStandOn(p) ? 'self' : panReach(p.i, p.j, p.z, true); if (why) { toast(why === 'self' ? 'Стоишь на этой панели — сначала сойди' : PAN_WHY.far, 0); return }
  faceTo(p.i + .5, p.j + .5); unmountPanel(p); burst(p.i + .5, panTop(p.z), p.j + .5, ['#8a5a34', '#5a3a20'], 6, .3);
  const it = makeTrash('panel', CH.x + CH.face.x * .35, CH.y + 1, CH.z + CH.face.z * .35, CH.yaw, -1); activate(it); grabItem(it);
  panCascade();
}
const panStandOn = p => CH.state === 'walk' && Math.abs(CH.y - panTop(p.z)) < .03 && Math.abs(CH.x - p.i - .5) < .5 + R * .5 && Math.abs(CH.z - p.j - .5) < .5 + R * .5;
const panLad = () => CH.state === 'ladder' && CH.lad.carry === 'panel' && CH.lad.ph === 'climb';   // на лестнице с панелью на боку
function panLadSides() {                                        // с лестницы: клетки по бокам от её клетки (вдоль стенки) — на уровне ног Кирью
  const L = CH.lad, C = L.C, [ci, cj] = ACT[C.a], f = -CH.yd / BH, out = [];
  for (const sg of [-1, 1]) { const i = ci + C.t.x * sg, j = cj + C.t.z * sg;   // из двух ближайших высот — та, что ближе к ногам и куда можно
    const zs = [Math.floor(f + 1e-6), Math.ceil(f + 1e-6)].sort((a, b) => (Math.abs(a - f) - Math.abs(b - f)) + (a - b) * .1); out.push([i, j, zs.find(z => !panOk(i, j, z) || PANELS.has(panKey(i, j, z))) ?? zs[0], sg]) }
  return out;
}
function panTargets() {                                         // куда сейчас можно повесить панель из рук (или с бока, стоя на лестнице)
  const out = [];
  if (panLad()) { for (const [i, j, z] of panLadSides()) if (!panOk(i, j, z)) out.push([i, j, z]);   // по бокам от лестницы — на уровне ног
    const L = CH.lad, C = L.C, R = ladRun(C, L.zr);                 // на верхушке стоящей лестницы (выше вылезти некуда) — туда, куда с неё вылезают
    if (C.kind === 'S' && R.uMax !== null && Math.abs(L.u - R.uMax) < .01) { const [ex, ez] = LAD_E[C.e], P = [C.i + ex, C.j + ez, R.zt]; if (!panOk(...P)) out.push(P) }
    return out }
  if (!CH.held || CH.held.type !== 'panel' || CH.state !== 'walk') return out;
  const zf = Math.round(-CH.y / BH);
  for (const [i, j] of ACT) for (let z = Math.max(0, zf - 1); z <= zf; z++) if (!panOk(i, j, z) && !panReach(i, j, z)) out.push([i, j, z]);
  return out;
}
function panelAhead() {                                         // одно место — ближайшее перед Кирью (на уровне ног — раньше, чем на блок выше); его и подсвечиваем
  const T = panTargets(); if (!T.length) return null; if (panLad()) return T[0];
  const fx = CH.x + CH.face.x * .6, fz = CH.z + CH.face.z * .6, zf = Math.round(-CH.y / BH);
  let best = null, bs = 1e9;
  for (const [i, j, z] of T) { const dd = Math.hypot(i + .5 - fx, j + .5 - fz), s = dd * 3 + Math.abs(zf - z) * .4; if (s < bs) { bs = s; best = [i, j, z] } }
  return best;
}
function panelInReach() {                                       // висящая панель, которую сейчас можно снять перчаткой (перед Кирью)
  let best = null, bd = 9;
  for (const p of PANELS.values()) { if (panStandOn(p) || panReach(p.i, p.j, p.z, true)) continue;
    const dx = p.i + .5 - CH.x, dz = p.j + .5 - CH.z, own = cellAt(CH.x, CH.z) === pAct(p.i, p.j); if (!own && dx * CH.face.x + dz * CH.face.z <= 0) continue;
    const dd = Math.hypot(dx, dz) + Math.abs(panTop(p.z) - CH.y - 1) * .3; if (dd < bd) { bd = dd; best = p } }
  return best;
}
/* подсветка мест: полупрозрачные пульсирующие плиты (только пока панель в руках) */
const PGH = { g: new THREE.Group(), pool: [], mat: new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: .35, depthWrite: false }) };
scene.add(PGH.g);
function panGhosts(now) {                                       // подсвечиваем одно место (на лестнице — по одному с каждого бока)
  const T = panLad() ? panTargets() : [panelAhead()].filter(Boolean); PGH.mat.opacity = .22 + .16 * (.5 + .5 * Math.sin(now * .006));
  while (PGH.pool.length < T.length) { const m = new THREE.Mesh(new THREE.BoxGeometry(.96, PAN.T, .96), PGH.mat); m.renderOrder = 5; PGH.g.add(m); PGH.pool.push(m) }
  PGH.pool.forEach((m, k) => { const t = T[k]; m.visible = !!t; if (t) { m.position.set(t[0] + .5, panTop(t[2]) - PAN.T / 2, t[1] + .5); m.userData.ghost = t } });
}
/* для ходьбы: верх панелей в точке (как пол), низ ближайшей панели над головой, есть ли плита в точке (для вещи в руках) */
function panSurf(x, z) { const i = Math.floor(x), j = Math.floor(z), s = []; for (const p of PANELS.values()) if (p.i === i && p.j === j) s.push(panTop(p.z)); return s }
function panCeil(x, z, y) {                                     // низ самой низкой панели выше y в точке (Infinity — нет)
  let c = Infinity; const i = Math.floor(x), j = Math.floor(z);
  for (const p of PANELS.values()) if (p.i === i && p.j === j) { const u = panTop(p.z) - PAN.T; if (u > y + .05 && u < c) c = u }
  return c;
}
function panSolid(x, y, z, m = 0) { const i = Math.floor(x), j = Math.floor(z); for (const p of PANELS.values()) if (p.i === i && p.j === j && y > panTop(p.z) - PAN.T - m && y < panTop(p.z) + m) return true; return false }
function panSpan(x, y0, y1, z) { const i = Math.floor(x), j = Math.floor(z); for (const p of PANELS.values()) if (p.i === i && p.j === j && y1 > panTop(p.z) - PAN.T && y0 < panTop(p.z)) return true; return false }
/* пригнуться: сколько места над головой (по кругу шириной в Кирью) */
const PAN_HEAD = 1.7, PAN_MIN = 1.2, PAN_FULL = 1.24;                          // столько Кирью ростом с каской; ниже PAN_MIN не пролезть даже пригнувшись
function panRoom(x, z, y) { let c = Infinity; for (const [dx, dz] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]]) c = Math.min(c, panCeil(x + dx, z + dz, y)); return c - y }
function panDuck(dt) { const room = panRoom(CH.x, CH.z, CH.y), want = Math.max(0, Math.min(1, (PAN_HEAD - room) / (PAN_HEAD - PAN_FULL)));
  CH.duck = (CH.duck || 0) + (want - (CH.duck || 0)) * Math.min(1, dt * 12); return CH.duck }
/* панель на боку (пока лезет по лестнице) — на месте лестницы на ремне; с лестницы вешается сбоку на уровне ног, потом на неё шагают вбок */
const SIDEPAN = (() => { const sl = KIRYU.sideLad, g = new THREE.Group(), s = new THREE.Group(); g.position.copy(sl.position); g.position.x += .05; g.rotation.copy(sl.rotation);
  s.rotation.z = Math.PI / 2; s.scale.setScalar(.72); panelMesh(s); mergeParts(s); s.traverse(o => { if (o.isMesh) o.castShadow = true });
  g.add(s); g.userData.inner = s; g.visible = false; sl.parent.add(g); return g })();
function panSideShow() { const on = CH.state === 'ladder' && CH.lad.carry === 'panel'; SIDEPAN.visible = on; if (on) for (const m of KIRYU.sideLad.userData.strap) m.visible = true }
function panLadPlace(h) {                                        // тап (или действие) на лестнице с панелью на боку
  const T = panTargets(), g = h && h.object.userData.ghost;
  if (h && !g) { toast(T.length ? 'Тапни по подсвеченному месту сбоку' : 'Сбоку на этой высоте панель не повесить', 0); return }
  const P = g || T[0]; if (!P) { toast('Сбоку на этой высоте панель не повесить', 0); return }
  if (panOk(...P)) return;
  const L = CH.lad; L.carry = null; mountPanel(...P); haptic('medium'); burst(P[0] + .5, panTop(P[2]), P[1] + .5, ['#8a5a34', '#95653b', '#5a3a20'], 10, .3);
  const R = ladRun(L.C, L.zr); toast(R.ex && !panLadSides().some(([i, j]) => i === P[0] && j === P[1]) ? 'Повесил. Вверх — вылезти на панель' : 'Повесил. Джойстик вбок — шагнуть на панель', 1);
}
function panLadStep(ix) {                                        // на лестнице джойстик вбок: рядом панель на уровне ног — шагает на неё (или null)
  const L = CH.lad; if (Math.abs(ix) < .5) return null;
  const r = new THREE.Vector3(1, 0, 0).applyQuaternion(VCAM.quaternion), sg = Math.sign(r.dot(L.C.t) * ix);
  for (const [i, j, , s] of panLadSides()) { if (s !== sg) continue;
    for (const p of PANELS.values()) if (p.i === i && p.j === j && Math.abs(panTop(p.z) - CH.yd) < .45) { const [x, z] = L.C.at(LAD.OFF); return { x: x + L.C.t.x * sg, z: z + L.C.t.z * sg, y: panTop(p.z) } } }
  return null;
}
/* стеллаж: отсек с панелями */
function panRackTake() { KIT.pk--; rackShow(); const t = makeTrash('panel', CH.x + CH.face.x * .35, CH.y + 1, CH.z + CH.face.z * .35, CH.yaw, -1); activate(t); grabItem(t) }
/* ---------- кран у края ямы: поворотная стрела с крюком на верёвке и ручная лебёдка ----------
   стоит на верху правой стенки рядом с лестницей к дому. Стрела над ямой — крюк спускается в клетку (3,2) прямо перед лавкой;
   стрела над землёй — груз встаёт на землю под ней (у начала лестницы к дому).
   Всё задаёт одно число W — сколько верёвки «выдано»: W ≥ 0 — стрела над ямой, верёвка Lmin + W; от −WS до 0 — стрела поворачивается;
   меньше −WS — стрела над землёй, крюк (с грузом) опускается на землю. Крутить по часовой — W растёт («опустить»), против — меньше («поднять»).
   Крюк — служебная вещь: берут в руки, цепляют за любую вещь; дальше верёвки с ним не уйти. Пока верёвка провисает — груз (или крюк) обычная вещь;
   натянулась — сначала подтаскивает по дну под стрелу, потом поднимает. Сохраняется в участке (hk), при переезде — заново */
const CR = { post: { x: 2.6, z: 1.35 }, arm: 1.6, top: 2.6, thO: 51 * Math.PI / 180, thI: 4 * Math.PI / 180, Lmin: .35, WS: 1, W: -1, Wp: -1,
  kw: { x: 2.05, z: 1.35 }, ang: 0, att: null, stuck: '', grip: null, g: new THREE.Group(), jib: new THREE.Group(), hook: null, lastL: 0 };
scene.add(CR.g);
TYPES.hook = { name: 'Крюк крана', cat: 'gear', size: 1, mass: .5, svc: true,
  build(g) { const fe = M(0x3a3f45), fe2 = M(0x5a6068);
    part(g, new THREE.TorusGeometry(.035, .012, 5, 10), fe2, 0, .19, 0, 0, Math.PI / 2);                     // проушина
    part(g, new THREE.BoxGeometry(.03, .12, .03), fe, 0, .115, 0);                                         // стержень
    part(g, new THREE.TorusGeometry(.055, .016, 5, 10, Math.PI * 1.25), fe, -.055 * 0 + .0, .055, 0, 0, 0, Math.PI * 1.1) },   // загиб
  shapes: () => [[new CANNON.Box(new CANNON.Vec3(.06, .11, .03)), [0, .11, 0]]] };
const crTh = W => W >= 0 ? CR.thO : W >= -CR.WS ? CR.thO + (CR.thI - CR.thO) * (-W / CR.WS) : CR.thI;
const crLen = W => W >= 0 ? CR.Lmin + W : W >= -CR.WS ? CR.Lmin : CR.Lmin + (-CR.WS - W);
const crA = W => { const th = crTh(W); return new THREE.Vector3(CR.post.x + Math.cos(th) * CR.arm, CR.top - .1, CR.post.z + Math.sin(th) * CR.arm) };   // шкив на конце стрелы
const crHit = (x, z, y) => y > -.5 && y < 2.8 && ((Math.hypot(x - CR.post.x, z - CR.post.z) < .2) || (x > CR.post.x - .24 && x < CR.post.x && Math.abs(z - CR.post.z) < .26 && y < 1.25));   // стойка и лебёдка — не пройти
const crNear = () => CH.state === 'walk' && Math.abs(CH.y) < .1 && Math.hypot(CH.x - CR.kw.x, CH.z - CR.kw.z) < .9;
const crMaxL = () => CR.top + Math.max(...d) * BH + 4;
/* ---------- модель: стойка на крестовине, поворотная стрела со шкивом, барабан с ручкой ---------- */
{ const g = CR.g, P = CR.post, fe = M(0x3a3f45), fe2 = M(0x5a6068), mk = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, par = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; par.add(m); return m };
  for (const [dx, dz] of [[1, 0], [0, 1]]) hbox(P.x - .45 * dx - .06 * dz, P.x + .45 * dx + .06 * dz, 0, .1, P.z - .45 * dz - .06 * dx, P.z + .45 * dz + .06 * dx, WOOD_D, null, false, g);   // крестовина
  hbox(P.x - .08, P.x + .08, 0, CR.top + .12, P.z - .08, P.z + .08, WOOD, null, false, g);   // стойка
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = new THREE.Vector3(P.x + dx * .38, .1, P.z + dz * .38), b = new THREE.Vector3(P.x + dx * .07, .8, P.z + dz * .07);   // подкосы
    rodBetween(g, a, b, .028, WOOD_D, 5) }
  for (const y of [.3, 1.6, CR.top - .1]) mk(new THREE.BoxGeometry(.19, .04, .19), fe, P.x, y, P.z);   // железные хомуты
  // стрела — своя группа, крутится вокруг стойки
  const J = CR.jib; J.position.set(P.x, CR.top, P.z); g.add(J);
  hbox(-.12, CR.arm + .08, -.05, .07, -.05, .05, WOOD, null, false, J);
  rodBetween(J, new THREE.Vector3(.08, -.75, 0), new THREE.Vector3(CR.arm * .62, -.02, 0), .03, WOOD_D, 5);   // подкос стрелы
  mk(new THREE.CylinderGeometry(.085, .085, .03, 10), fe2, CR.arm, -.04, 0, Math.PI / 2, 0, 0, J);          // шкив
  mk(new THREE.BoxGeometry(.04, .12, .09), fe, CR.arm, .0, 0, 0, 0, 0, J);
  mk(new THREE.CylinderGeometry(.1, .1, .05, 8), fe, 0, .1, 0, 0, 0, 0, J);                                // поворотный круг
  // лебёдка: барабан с намотанной верёвкой вдоль x перед стойкой, колесо с ручкой со стороны Кирью
  const W = new THREE.Group(); W.position.set(P.x - .14, .95, P.z); g.add(W); CR.win = W;
  for (const z of [-.13, .13]) mk(new THREE.BoxGeometry(.18, .9, .04), WOOD_D, -.02, -.5, z, 0, 0, 0, W);   // щёчки
  mk(new THREE.CylinderGeometry(.07, .07, .22, 10), M(0xb89a6a), 0, 0, 0, Math.PI / 2, 0, 0, W);          // барабан с верёвкой
  const K = new THREE.Group(); K.position.set(-.12, 0, 0); W.add(K); CR.wheel = K;                       // колесо с ручкой — крутится вокруг оси x
  mk(new THREE.TorusGeometry(.17, .018, 5, 14), fe, 0, 0, 0, 0, Math.PI / 2, 0, K);
  for (let k = 0; k < 3; k++) mk(new THREE.BoxGeometry(.012, .34, .02), fe, 0, 0, 0, k * Math.PI / 3, 0, 0, K);
  mk(new THREE.CylinderGeometry(.016, .016, .14, 6), WOOD_D, -.07, .17, 0, 0, 0, Math.PI / 2, K);         // ручка
  g.traverse(o => { if (o.isMesh) o.userData.crane = true });
  wall(P.x - .1, P.x + .1, 0, CR.top, P.z - .1, P.z + .1);       // вещи не проходят сквозь стойку
}
// верёвка: от шкива к крюку (или к земле под шкивом и по земле к крюку), лишнее — плоский моток
const ROPE = M(0xb89a6a), ropeSeg = () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, 1, 5), ROPE); m.castShadow = true; scene.add(m); return m };
CR.rope = [ropeSeg(), ropeSeg(), ropeSeg()];                    // [0] — от барабана к стреле, [1], [2] — от шкива к крюку
CR.coil = new THREE.Group(); scene.add(CR.coil);
for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(new THREE.TorusGeometry(.1 + k * .02, .013, 4, 14), ROPE); m.rotation.x = Math.PI / 2; m.position.y = .013 + k * .022; m.castShadow = true; CR.coil.add(m) }
function ropeTo(m, a, b) { const v = new THREE.Vector3().subVectors(b, a), l = v.length(); m.visible = l > .01; if (!m.visible) return;
  m.position.copy(a).addScaledVector(v, .5); m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()) }
/* ---------- крюк и груз ---------- */
function crSpawnHook(p) { const t = makeTrash('hook', p.x, p.y, p.z, 0, -1); t.hook = true; activate(t); CR.hook = t; return t }
const crLoad = () => { if (CR.att && (!CR.att.t.body || !trash.includes(CR.att.t))) CR.att = null; return CR.att ? CR.att.t : CR.hook };
function crEye() {                                               // точка, к которой привязана верёвка (проушина крюка или место крепления на грузе)
  const t = crLoad(), b = t.body, lp = CR.att ? CR.att.lp : new CANNON.Vec3(0, .19 - t.com.y, 0), w = b.quaternion.vmult(lp);
  return new THREE.Vector3(b.position.x + w.x, b.position.y + w.y, b.position.z + w.z);
}
function crCorners(t, pos, q) {                                  // углы коробки вещи в мире
  const L = t.local, out = []; for (const x of [L.min.x, L.max.x]) for (const y of [L.min.y, L.max.y]) for (const z of [L.min.z, L.max.z]) { const v = q.vmult(new CANNON.Vec3(x, y, z)); out.push({ x: pos.x + v.x, y: pos.y + v.y, z: pos.z + v.z }) }
  return out;
}
function crGround(cs, y) { let g = -Infinity; for (const c of cs) { const h = groundAt(c.x, c.z, y + .3); if (h !== null) g = Math.max(g, h) } return g }
function crBlocked(cs) { for (const c of cs) { if (c.y < -.05 && solidAt(Math.floor(c.x), Math.floor(c.z), Math.floor(-c.y / BH))) return 'стенка ямы'; if (panSolid(c.x, c.y, c.z, .02)) return 'панель'; if (crHit(c.x, c.z, c.y)) return 'стойка' } return '' }
function crSetKin(t, on) { const b = t.body; if (on) { b.type = CANNON.Body.KINEMATIC; b.collisionResponse = false; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0) } else { b.type = CANNON.Body.DYNAMIC; b.collisionResponse = true; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.wakeUp() } b.updateMassProperties() }
function stepCrane(dt) {
  if (!CR.hook) return;
  const W = CR.W, A = crA(W), L = crLen(W), th = crTh(W), t = crLoad(), b = t.body; CR.stuck = '';
  if (CR.hook.held) { crDraw(A, L); CR.Wp = W; CR.ang = th; return }
  const eye = crEye(), dist = A.distanceTo(eye), ctrl = b.type === CANNON.Body.KINEMATIC && !t.held;
  if (!ctrl) {                                                   // лежит обычной вещью: верёвка натянулась — берём под управление
    if (L < dist - .01) crSetKin(t, true);
  }
  if (b.type === CANNON.Body.KINEMATIC && !t.held) {
    const hx = eye.x - A.x, hz = eye.z - A.z, hh = Math.hypot(hx, hz), q = b.quaternion;
    if (hh > .12) {                                              // волочёт по дну к точке под шкивом
      const need = dist - L; if (need <= .005) { crSetKin(t, false) } else {
        const st = Math.min(hh - .1, need + .01), nx = b.position.x - hx / hh * st, nz = b.position.z - hz / hh * st;
        const cs = crCorners(t, { x: nx, y: b.position.y, z: nz }, q), bot = Math.min(...cs.map(c => c.y)), g = crGround(cs, bot + .5);   // тянет по дну, через пороги и вещи — без задержек
        b.position.set(nx, b.position.y + (g > -Infinity ? Math.max(0, g - bot) : 0), nz) } }
    else {                                                       // висит под шкивом
      let nq = q; if (Math.abs(th - CR.ang) > 1e-5 && Math.abs(CR.ang - CR.thI) > 1e-4) {   // стрела поворачивает — груз доворачивается длинной стороной вдоль края ямы (так ляжет у лестницы)
        const ax = q.vmult(new CANNON.Vec3(1, 0, 0)), az = q.vmult(new CANNON.Vec3(0, 0, 1)), L = t.local, lx = (L.max.x - L.min.x) * Math.hypot(ax.x, ax.z), lz = (L.max.z - L.min.z) * Math.hypot(az.x, az.z);
        const w = lx >= lz ? ax : az, cur = Math.atan2(w.z, w.x); let need = -cur; need = Math.atan2(Math.sin(2 * need), Math.cos(2 * need)) / 2;   // вдоль x (в любую сторону)
        const f = Math.min(1, Math.abs(th - CR.ang) / Math.abs(CR.ang - CR.thI)); nq = new CANNON.Quaternion().setFromEuler(0, -need * f, 0).mult(q) }
      const lp = CR.att ? CR.att.lp : new CANNON.Vec3(0, .19 - t.com.y, 0), up0 = nq.vmult(lp);
      if (up0.length() > .02) { const u = new THREE.Vector3(up0.x, up0.y, up0.z).normalize(), dq = new THREE.Quaternion().setFromUnitVectors(u, new THREE.Vector3(0, 1, 0)),   // висит: середина — под точкой крепления, понемногу выравнивается
        cq = new THREE.Quaternion(nq.x, nq.y, nq.z, nq.w), tq = dq.clone().multiply(cq); cq.slerp(tq, .15); nq = new CANNON.Quaternion(cq.x, cq.y, cq.z, cq.w) }
      const w = nq.vmult(lp);
      const pos = { x: A.x - w.x, y: A.y - L - w.y, z: A.z - w.z };
      if (pos.y < .3) { const cs0 = crCorners(t, pos, nq); let dx = 0, dz = 0;   // в яме: вещь держим внутри ямы (сдвигаем от стенок), поднимается без задержек
        const x0 = Math.min(...cs0.map(c => c.x)), x1 = Math.max(...cs0.map(c => c.x)), z0 = Math.min(...cs0.map(c => c.z)), z1 = Math.max(...cs0.map(c => c.z));
        if (x0 < PIT0 + .03) dx = PIT0 + .03 - x0; else if (x1 > PIT1 - .03) dx = PIT1 - .03 - x1; if (z0 < PIT0 + .03) dz = PIT0 + .03 - z0; else if (z1 > PIT1 - .03) dz = PIT1 - .03 - z1;
        pos.x += dx; pos.z += dz }
      const cs = crCorners(t, pos, nq), bot = Math.min(...cs.map(c => c.y)), g = crGround(cs, bot);
      if (bot <= g + .005 && L >= CR.lastL - 1e-6) { b.position.set(pos.x, pos.y + (g - bot), pos.z); b.quaternion.copy(nq); crSetKin(t, false) }   // опустили до земли — лёг
      else if (bot <= g + .005) { b.position.set(pos.x, pos.y + (g - bot), pos.z); b.quaternion.copy(nq) }   // ещё на земле — оторвётся, как только верёвка подтянет выше
      else { b.position.set(pos.x, pos.y, pos.z); b.quaternion.copy(nq) } }
  }
  if (CR.stuck && CR.W < CR.Wp) { CR.W = CR.Wp; if (!CR.stuckT) { CR.stuckT = 1; toast('Не поднять: ' + CR.stuck, 1); haptic('warn') } } else if (!CR.stuck) CR.stuckT = 0;
  if (CR.att) { const h = CR.hook.body, e = crEye(); crSetKinQuiet(CR.hook); h.position.set(e.x, e.y - (.19 - CR.hook.com.y), e.z); h.quaternion.set(0, 0, 0, 1) }
  CR.Wp = CR.W; CR.ang = crTh(CR.W); CR.lastL = crLen(CR.W); crDraw(crA(CR.W), crLen(CR.W));
}
function crSetKinQuiet(t) { const b = t.body; if (b.type !== CANNON.Body.KINEMATIC) { b.type = CANNON.Body.KINEMATIC; b.updateMassProperties() } b.collisionResponse = false; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0) }
function crDraw(A, L) {
  CR.jib.rotation.y = -crTh(CR.W);
  ropeTo(CR.rope[0], new THREE.Vector3(CR.post.x - .14, 1.02, CR.post.z), new THREE.Vector3(CR.post.x - .1, CR.top, CR.post.z));
  const e = CR.hook.held ? new THREE.Vector3().copy(CR.hook.g.position).add(new THREE.Vector3(0, .19, 0)) : crEye(), dist = A.distanceTo(e), slack = L - dist;
  CR.coil.visible = false;
  if (slack > .1) {                                              // провисла: вниз под шкив, по земле к крюку, остаток — мотком
    const g = groundAt(A.x, A.z, A.y), G = new THREE.Vector3(A.x, g === null ? e.y : Math.max(g, Math.min(e.y, A.y - .2)), A.z), path = A.distanceTo(G) + G.distanceTo(e);
    if (path <= L) { ropeTo(CR.rope[1], A, G); ropeTo(CR.rope[2], G, e); const rest = L - path;
      if (rest > .15 && g !== null) { CR.coil.visible = true; CR.coil.position.set(A.x + .12, g, A.z + .05); CR.coil.children.forEach((m, k) => m.visible = rest > .15 + k * .7) }
      return } }
  ropeTo(CR.rope[1], A, e); CR.rope[2].visible = false;
}
/* ---------- зацепить, отцепить, держать ---------- */
function crAttach(t) {                                           // крюк в руках → за вещь (за верх её коробки)
  if (!t || t === CR.hook || t.mounted || t.inBag || t.kz || !t.body) return false;
  const h = CR.hook; h.held = false; CH.held = null; CH.grip = null;
  const L = t.local, top = new THREE.Vector3(0, L.max.y, 0), inv = new THREE.Quaternion(t.body.quaternion.x, t.body.quaternion.y, t.body.quaternion.z, t.body.quaternion.w).invert();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(inv); let best = null, bd = -Infinity;   // точка на коробке, которая сейчас выше всех — над серединой
  for (const p of [[0, L.max.y, 0], [0, L.min.y, 0], [L.max.x, 0, 0], [L.min.x, 0, 0], [0, 0, L.max.z], [0, 0, L.min.z]]) { const v = new THREE.Vector3(...p), s = v.dot(up); if (s > bd) { bd = s; best = v } }
  CR.att = { t, lp: new CANNON.Vec3(best.x, best.y, best.z) }; crSetKinQuiet(h); haptic('medium'); toast('Зацепил: ' + TYPES[t.type].name.toLowerCase() + '. Теперь — наверх, к лебёдке', 1); return true;
}
function crDetach(here) {                                        // крюк с груза — в руки (или рядом)
  if (!CR.att) return; const t = CR.att.t; CR.att = null; if (t.body && t.body.type === CANNON.Body.KINEMATIC && !t.held) crSetKin(t, false);
  const h = CR.hook; h.body.collisionResponse = true; crSetKin(h, false);
}
function crTakeHook() {                                          // перчаткой — крюк в руки
  if (CR.att) crDetach(); const h = CR.hook; crSetKin(h, false); h.body.collisionResponse = true; grabItem(h);
}
function crRopeOk(x, y, z) { return !CR.hook || !CR.hook.held || crA(CR.W).distanceTo(new THREE.Vector3(x, y + .9, z)) <= crLen(CR.W) + .02 }   // с крюком в руках — не дальше верёвки
/* ---------- лебёдка: Кирью крутит, жест по кругу на экране ---------- */
const crankEl = document.createElement('div'); crankEl.id = 'crank'; crankEl.hidden = true;
crankEl.innerHTML = '<div class="ck-ring"><div class="ck-knob"></div><div class="ck-lab"></div><div class="ck-hint">↻ опустить · ↺ поднять</div></div><button class="ck-off" type="button">Отойти</button>';
document.body.appendChild(crankEl);
{ const st = document.createElement('style'); st.textContent = `#crank{position:fixed;inset:0;z-index:40;touch-action:none;user-select:none}
#crank .ck-ring{position:absolute;left:50%;top:62%;width:min(64vw,300px);height:min(64vw,300px);transform:translate(-50%,-50%);border-radius:50%;box-shadow:inset 0 0 0 10px rgba(233,240,238,.18),0 0 0 2px rgba(0,0,0,.35);background:radial-gradient(circle,rgba(16,20,31,.15) 55%,rgba(16,20,31,.45) 56%)}
#crank .ck-knob{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px;border-radius:50%;background:#e9f0ee;box-shadow:0 2px 0 #10141f}
#crank .ck-lab{position:absolute;left:12%;right:12%;top:30%;text-align:center;font:800 17px ui-monospace,Menlo,Consolas,monospace;color:#ffe08a;text-shadow:0 2px 0 #10141f}
#crank .ck-hint{position:absolute;left:0;right:0;top:62%;text-align:center;font:600 12px system-ui,sans-serif;color:#e9f0ee;opacity:.8}
#crank .ck-off{position:absolute;left:50%;bottom:calc(10px + env(safe-area-inset-bottom));transform:translateX(-50%);padding:10px 22px;font:800 15px system-ui,sans-serif;color:#10141f;background:#e9f0ee;border:0;border-radius:2px;box-shadow:0 3px 0 #6a7478}`;
  document.head.appendChild(st) }
const ckRing = crankEl.querySelector('.ck-ring'), ckKnob = crankEl.querySelector('.ck-knob'), ckLab = crankEl.querySelector('.ck-lab');
const CK = { id: null, a: 0, turn: 0, tick: 0 };
const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? b : c };
function crLabel() {
  const W = CR.W, t = crLoad(), loaded = !!CR.att, nm = loaded ? TYPES[CR.att.t.type].name : 'Крюк', rest = t.body.type !== CANNON.Body.KINEMATIC;
  if (W < -CR.WS) return rest ? (loaded ? 'Груз на земле' : 'Крюк на земле') : (loaded ? 'Опускаю груз' : 'Опускаю крюк');
  if (W < 0) return 'Поворачиваю стрелу';
  const e = crEye(), n = Math.max(0, Math.floor(-e.y / BH + .02));
  if (!n) return loaded ? nm + ': над ямой' : 'Крюк над ямой';
  const s = n + ' ' + plural(n, 'слой', 'слоя', 'слоёв');
  return loaded ? nm + ': ' + s + (rest ? ' — лежит' : '') : 'Крюк опущен на ' + s + (rest ? ' — лежит' : '');
}
function crTurn(dA) {                                            // dA — поворот ручки (рад, по часовой на экране — плюс): по часовой опускаем
  const heavy = CR.att && TYPES[CR.att.t.type].mass > 6, per = (heavy ? .7 : CR.att ? 1 : 1.5) * BH / (Math.PI * 2);
  let W = CR.W + dA * per; const t = crLoad();
  if (W < CR.W && CR.W < -CR.WS && t.body.type !== CANNON.Body.KINEMATIC) W = CR.W;   // внизу под стрелой уже лежит — дальше некуда
  if (crLen(W) > crMaxL() && W > CR.W) { W = CR.W; if (!CK.end) { CK.end = 1; toast('Верёвка вся размотана', 0) } } else CK.end = 0;
  CR.W = W; CK.turn += dA; CR.wheel.rotation.x = -CK.turn;
  const k = Math.floor(CK.turn / (Math.PI / 4)); if (k !== CK.tick) { CK.tick = k; haptic('light') }
}
function crGrip() { const hx = Math.sin(CK.turn) * .17, hy = .95 + Math.cos(CK.turn) * .17; CR.grip = [[hx - .03, hy, .3], [hx + .03, hy, .3]] }   // обе руки на ручке, ручка ходит по кругу
function enterWinch() {
  if (CH.held) { toast('Сначала отпусти ' + TYPES[CH.held.type].name.toLowerCase(), 0); return }
  CH.state = 'winch'; CH.x = CR.kw.x; CH.z = CR.kw.z; CH.y = 0; CH.face.set(1, 0, 0); CH.moving = false;
  crankEl.hidden = false; ckLab.textContent = crLabel(); haptic('light');
  if (!CR.hint) { CR.hint = true; toast('Крути по кругу: по часовой — опустить крюк, против — поднять', 1) }
}
function leaveWinch() { crankEl.hidden = true; CK.id = null; if (CH.state === 'winch') { CH.state = 'walk'; CR.grip = null } saveGame() }
crankEl.querySelector('.ck-off').addEventListener('click', leaveWinch);
crankEl.addEventListener('pointerdown', e => { if (e.target.closest('.ck-off')) return; CK.id = e.pointerId; const r = ckRing.getBoundingClientRect(); CK.a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)); crankEl.setPointerCapture(e.pointerId) });
crankEl.addEventListener('pointermove', e => { if (e.pointerId !== CK.id) return; const r = ckRing.getBoundingClientRect(), a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  let d = a - CK.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; CK.a = a; if (Math.abs(d) < 1.2) crTurn(d) });   // на экране y вниз: по часовой — угол растёт
crankEl.addEventListener('pointerup', e => { if (e.pointerId === CK.id) CK.id = null });
crankEl.addEventListener('pointercancel', e => { if (e.pointerId === CK.id) CK.id = null });
function stepWinch(dt, ix, iy) {                                 // стоит у лебёдки: ручка в руках, надпись
  CH.x = CR.kw.x; CH.z = CR.kw.z; CH.y = 0; CH.face.set(1, 0, 0); crGrip();
  const a = CK.turn - Math.PI / 2; ckKnob.style.left = (50 + Math.cos(a) * 42) + '%'; ckKnob.style.top = (50 + Math.sin(a) * 42) + '%';   // ручка бегает по кольцу за пальцем
  ckLab.textContent = crLabel();
  if (Math.abs(ix) + Math.abs(iy) > .5) leaveWinch();            // пошёл с клавиатуры — отошёл
}
/* ---------- сохранение ---------- */
function crSave() {
  if (!CR.hook) return null; const h = CR.hook.body.position;
  return { W: +CR.W.toFixed(3), h: [r3(h.x), r3(h.y), r3(h.z)], a: CR.att ? [CR.att.t.type, r3(CR.att.t.body.position.x), r3(CR.att.t.body.position.y), r3(CR.att.t.body.position.z), r3(CR.att.lp.x), r3(CR.att.lp.y), r3(CR.att.lp.z)] : null };
}
function crLoadSave(s) {                                         // после вещей участка
  CR.W = s && isFinite(s.W) ? s.W : -CR.WS; CR.Wp = CR.W; CR.ang = crTh(CR.W); CR.lastL = crLen(CR.W);
  const A = crA(CR.W), L = crLen(CR.W), hp = s && s.h ? { x: s.h[0], y: s.h[1], z: s.h[2] } : { x: A.x, y: A.y - L - .1, z: A.z };
  crSpawnHook(hp); crSetKin(CR.hook, false);
  if (s && s.a) { let best = null, bd = .45; for (const t of trash) { if (t.type !== s.a[0] || !t.body || t.hook) continue; const dd = Math.hypot(t.body.position.x - s.a[1], t.body.position.y - s.a[2], t.body.position.z - s.a[3]); if (dd < bd) { bd = dd; best = t } }
    if (best) { CR.att = { t: best, lp: new CANNON.Vec3(s.a[4], s.a[5], s.a[6]) }; crSetKinQuiet(CR.hook) } }
  if (!s) crSetKin(CR.hook, true);                                // новый участок: крюк поднят
}
/* ---------- стол и сам Кудзуя-сан на левой стенке, у дальнего края прохода ----------
   стол массивный, квадратный, из тех же тёмных досок, что и дом; на столешнице — физика: вещь, положенная на стол, лежит.
   Кудзуя-сан стоит за дальним углом стола и смотрит на проход, где ходит Кирью */
const KZ = { g: new THREE.Group(), mod: null, busy: null, near: false, hint: 0 }; scene.add(KZ.g);
{ const TW = new THREE.MeshLambertMaterial({ map: plankTex(23, [132, 92, 56], [100, 68, 40], [156, 112, 70]) }), TD = new THREE.MeshLambertMaterial({ map: plankTex(31, [98, 66, 38], [74, 48, 28], [118, 82, 48]) }), T = TBL;
  const tb = (x0, x1, y0, y1, z0, z1, m, body) => { const o = hbox(x0, x1, y0, y1, z0, z1, m, null, body, KZ.g); o.castShadow = o.receiveShadow = true; o.userData.table = true; return o };
  tb(T.x0 - .03, T.x1 + .03, T.top - .1, T.top, T.z0 - .03, T.z1 + .03, TW, false);         // толстая столешница с напуском
  wall(T.x0 - .03, T.x1 + .03, T.top - .5, T.top, T.z0 - .03, T.z1 + .03);                  // для предметов стол — толстый брусок: тонкую доску они пролетают насквозь
  tb(T.x0 + .03, T.x1 - .03, T.top - .19, T.top - .1, T.z0 + .03, T.z1 - .03, TD, false);   // царги
  for (const [x, z] of [[T.x0 + .02, T.z0 + .02], [T.x1 - .15, T.z0 + .02], [T.x0 + .02, T.z1 - .15], [T.x1 - .15, T.z1 - .15]]) tb(x, x + .13, 0, T.top - .1, z, z + .13, TD, false);   // ноги-бруски
  tb(T.x0 + .1, T.x1 - .1, .1, .16, (T.z0 + T.z1) / 2 - .035, (T.z0 + T.z1) / 2 + .035, TD, false);   // перекладина
  for (const z of [T.z0 + .08, T.z1 - .08]) tb((T.x0 + T.x1) / 2 - .035, (T.x0 + T.x1) / 2 + .035, .1, .16, z - .06, z + .06, TD, false);
  const cup = new THREE.Group(), cm = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });   // чашка чая у угла Кудзуя-сан
  const c1 = new THREE.Mesh(new THREE.CylinderGeometry(.034, .028, .07, 8), cm(0x5f7f86)); c1.position.y = .035; cup.add(c1);
  const c2 = new THREE.Mesh(new THREE.CylinderGeometry(.028, .028, .006, 8), cm(0x8a6a2a)); c2.position.y = .068; cup.add(c2);
  const c3 = new THREE.Mesh(new THREE.CylinderGeometry(.036, .036, .012, 8), cm(0x3e5458)); c3.position.y = .006; cup.add(c3);
  cup.position.set(T.x0 + .11, T.top, T.z0 + .11); cup.traverse(o => { if (o.isMesh) { o.castShadow = true; o.userData.table = true } }); KZ.g.add(cup);
  KZ.mod = createKudzuya(THREE); KZ.mod.root.position.set(KZP.x, 0, KZP.z); KZ.mod.root.rotation.y = KZP.ry; KZ.g.add(KZ.mod.root);
}
const nearTable = (m = .75) => Math.hypot(Math.max(TBL.x0 - CH.x, 0, CH.x - TBL.x1), Math.max(TBL.z0 - CH.z, 0, CH.z - TBL.z1)) < m && Math.abs(CH.y) < .3;
function putOnTable() {                                          // вещь из рук — на стол, в ближнюю к Кирью точку столешницы
  const t = CH.held, b = t.body, up = t.local.max.y - t.local.min.y, m = .2;
  const x = Math.max(TBL.x0 + m, Math.min(TBL.x1 - m, CH.x)), z = Math.max(TBL.z0 + m, Math.min(TBL.z1 - m, CH.z));
  faceTo(x, z); b.position.set(x, TBL.top + up * .55 + .04, z); dropItem(true); b.velocity.set(0, 0, 0);
}
function tableTap() {
  if (!CH.held) { kzTalk(); return }
  if (CH.held.type === 'ladder') { toast('Лестницу на стол? Кудзуя-сан не оценит', 0); return }
  if (!nearTable()) { toast('Подойду к столу поближе', 0); return }
  putOnTable();
}
function kzTalk() {                                              // тап по Кудзуя-сан или пустому столу — напомнит, что ему нужно
  if (KZ.busy) return; const q = QUESTS[Q.i]; KZ.mod.play('nod');
  kzSay(!Q.s ? 'Кирью-кун! Загляни потом в телефон.' : q.type ? `${cap(q.what)}, Кирью-кун. Положи на мой стол.` : q.idle);
}
function qSend() {                                               // Кудзуя-сан присылает следующую просьбу
  if (Q.s || Q.i >= QUESTS.length) return;
  Q.s = 1; Q.nw = true; SMS.badge(); SMS.buzz(); SMS.refresh();
  if (!KZ.busy) KZ.mod.play('wave'); toast('СМС от Кудзуя-сан', 2);
}
function kzJudge(t) {                                            // на стол положили вещь
  const q = QUESTS[Q.i];
  if (Q.s && q && q.type === t.type) { kzTake(t); return }
  KZ.mod.play('no'); kzSay(Q.s && q && q.type ? `Не то, Кирью-кун. Я жду ${q.acc}.` : 'Мне пока ничего не нужно, Кирью-кун.');
}
function kzTake(t) {                                             // забирает вещь: награда сразу (чтобы сохранение посреди анимации ничего не потеряло)
  const q = QUESTS[Q.i], b = t.body, p = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
  Q.i++; Q.s = 0; addCoins(q.pay, p.x, p.y + .25, p.z); burst(p.x, p.y + .1, p.z, ['#f2c14e', '#fff6c8', '#d99a2b'], 12, .6); haptic('medium'); kzSay(q.got);
  t.kz = true; b.type = CANNON.Body.KINEMATIC; b.collisionResponse = false; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0);
  KZ.busy = { t, p0: p }; KZ.g.updateMatrixWorld(true); KZ.mod.play('take', { target: KZ.mod.root.worldToLocal(p.clone()) });
  setTimeout(qSend, 5500);
}
function stepTable(dt) {                                         // вещь улеглась на столе — Кудзуя-сан смотрит, что это
  for (const t of trash) { if (!t.body || !t.active || t.held || t.mounted || t.kz) continue;
    const p = t.body.position, on = p.x > TBL.x0 - .05 && p.x < TBL.x1 + .05 && p.z > TBL.z0 - .05 && p.z < TBL.z1 + .05 && p.y > TBL.top - .05 && p.y < TBL.top + .9;
    if (!on) { t.onT = 0; t.tblSeen = false; continue }
    if (t.tblSeen || KZ.busy) continue;
    if (t.body.velocity.length() > .25) { t.onT = 0; continue }
    t.onT = (t.onT || 0) + dt; if (t.onT < .35) continue;
    t.tblSeen = true; kzJudge(t);
  }
}
const _kh = new THREE.Vector3();
function stepKZ(dt) {
  const near = CH.state === 'walk' && Math.hypot(CH.x - KZP.x, CH.z - KZP.z) < 1.7 && Math.abs(CH.y) < .5, now = performance.now();
  KZ.mod.update(dt, { near, px: CH.x - KZP.x, pz: CH.z - KZP.z });
  if (near && !KZ.near && !KZ.busy && Q.s && QUESTS[Q.i].type && now - KZ.hint > 25000) { KZ.hint = now; kzSay(`Ну что, Кирью-кун? Нашёл ${QUESTS[Q.i].acc}?`) }
  KZ.near = near;
  const B = KZ.busy;
  if (B) { const t = B.t, k = KZ.mod.k;
    if (KZ.mod.act !== 'take' || k > .74) { removeTrash(t); KZ.busy = null }
    else if (k > .18) { KZ.g.updateMatrixWorld(true); KZ.mod.hand.localToWorld(_kh.set(0, -.07, .02)); const e = Math.min(1, (k - .18) / .14), p = B.p0.clone().lerp(_kh, e * e * (3 - 2 * e)); t.body.position.set(p.x, p.y, p.z) } }
  stepKzSay();
}
/* реплика Кудзуя-сан: такое же окошко, как у Кирью, только тёплого цвета, над его головой */
{ const st = document.createElement('style'); st.textContent = `.say.kz{background:#2b1a12;color:#ffe9c4;box-shadow:0 0 0 2px #e9c88c,0 0 0 4px #2b1a12,0 6px 14px rgba(0,0,0,.45)}.say.kz::after{border-top-color:#e9c88c}.say.kz::before{background:#2b1a12}`; document.head.append(st) }
const KZS = { el: null, s: '', t0: 0, end: 0, pos: new THREE.Vector3() };
function kzSay(s) {
  if (KZS.el) KZS.el.remove();
  const el = document.createElement('div'); el.className = 'say kz in'; el.style.visibility = 'hidden'; el.append(document.createElement('span'), document.createElement('span')); el.children[1].className = 'r';
  document.body.append(el); const t0 = performance.now(); Object.assign(KZS, { el, s, t0, end: t0 + Math.min(5000, 1500 + s.length * 60) });
}
function stepKzSay() {
  const el = KZS.el; if (!el) return; const now = performance.now(), s = KZS.s, n = Math.min(s.length, Math.floor((now - KZS.t0) / 24));
  if (el.firstChild.textContent.length !== n) { el.firstChild.textContent = s.slice(0, n); el.children[1].textContent = s.slice(n) }
  if (now > KZS.end) { el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.remove(), 160); KZS.el = null; return }
  if (PH.on || !SAY.ready) { el.style.visibility = 'hidden'; return }
  KZ.mod.head.getWorldPosition(KZS.pos); KZS.pos.y += .42; KZS.pos.project(VCAM);
  const W = innerWidth, H = innerHeight, bw = el.offsetWidth, bh = el.offsetHeight, x = (KZS.pos.x * .5 + .5) * W, y = (-KZS.pos.y * .5 + .5) * H;
  if (KZS.pos.z > 1 || x < -bw || x > W + bw) { el.style.visibility = 'hidden'; return }
  const cx = Math.max(bw / 2 + 8, Math.min(W - bw / 2 - 8, x)), cy = Math.max(bh + 70, Math.min(H - 20, y));
  el.style.setProperty('--tx', Math.max(-bw / 2 + 12, Math.min(bw / 2 - 12, x - cx)) + 'px');
  el.style.left = Math.round(cx - bw / 2) + 'px'; el.style.top = Math.round(cy - bh - 12) + 'px'; el.style.visibility = '';
}

/* ---------- мешок: плащ-фуросики с сеткой 2×3, который Кирью расправляет на полу, как скатерть, и связывает узлом за спиной ----------
   выбрал мешок — сначала ищем, где его расстелить: прямоугольник перед Кирью должен лежать на ровном полу той же высоты,
   без стеллажа, стола, шины и без ничего над головой (ступеньки, низкий пролёт). Влезает прямо здесь — Кирью только
   разворачивается. Нет — ищем место в паре шагов на той же ровной площадке и доводим его туда; на ступеньке или
   на одиноком блоке такой площадки нет, и он просто говорит, что расстелить негде.
   дальше: достаёт свёрток из-за спины, разворачивает у груди, взмахивает им вверх — плащ взлетает и опускается на пол;
   камера в это время подлетает к Кирью, а когда плащ лёг — поднимается над передним углом участка и смотрит на слой под
   60°. Вещи с пола пальцем перетаскиваются в клетки (длинные — в две соседние). Свернуть — связывает углы узлом
   и закидывает за спину; пустой мешок убирает в рюкзак */
const BAG = { CS: .5, NE: .45, RR: 2.7, LIFT: .3, CLIP: 2.4, ph: null, t: 0, k: 0, kT: 0, items: [], spot: null, drag: null, y0: 0, a: 0, lit: 0,
  f: new THREE.Vector3(0, 0, 1), c: new THREE.Vector3(), back: false, br: -1, store: new Map(), cam: new THREE.PerspectiveCamera(40, 1, .05, 300) };
BAG.SW = 2.0; BAG.SD = 1.5;                                       // плащ; сетка 3×2 клетки по 0,5 м — посередине, сверху воротник, снизу подол
BAG.lamp = new THREE.PointLight(0xffe2b8, 0, 4.5, 1.2); BAG.lamp.position.set(0, .42, .3); KIRYU.head.add(BAG.lamp);
const bagFill = () => BAG.items.reduce((n, it) => n + it.c.length, 0);
/* плащ: тёмно-бордовая ткань с узором, золотая кайма, воротник с двумя застёжками, по сетке — светлая строчка; 48 пикселей на метр */
const BAG_TEX = (() => {
  const w = 96, h = 72, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  const a = document.createElement('canvas'); a.width = w; a.height = h; const ax = a.getContext('2d'); ax.fillStyle = '#000'; ax.fillRect(0, 0, w, h);
  const nz = (px, py) => { let v = Math.imul(px * 374761393 + py * 668265263, 1274126177); v ^= v >>> 15; return (v >>> 0) / 4294967296 };
  const half = py => py < 12 ? 30 + 14 * Math.sin(Math.PI / 2 * py / 12) : 44 + 4 * Math.min(1, (py - 12) / 40);   // плечи у воротника, книзу — шире
  const inside = (px, py) => { const hw = half(py), dx = Math.abs(px + .5 - w / 2); if (dx > hw) return false;
    if (py >= h - 6) { const k = (px % 8) - 3.5, cut = Math.abs(k) > 2.5 ? h - 2 : h; if (py >= cut) return false;   // подол фестонами
      const cx = w / 2 - hw + 6, ex = Math.max(0, dx - (hw - 6)), ey = py - (h - 6); if (ex * ex + ey * ey > 36) return false }   // скруглённые нижние углы
    return true };
  const edge = (px, py) => !inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1);
  const edge2 = (px, py) => !inside(px - 2, py) || !inside(px + 2, py) || !inside(px, py - 2) || !inside(px, py + 2);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) { if (!inside(px, py)) continue; const n = nz(px, py);
    ax.fillStyle = '#fff'; ax.fillRect(px, py, 1, 1);
    let col = n < .06 ? '#56161c' : n < .12 ? '#7e2830' : '#6a1d24';
    if (((px + py) % 12 === 0 || (px - py + 600) % 12 === 0) && py > 10 && py < h - 8) col = '#7a252c';   // ромбы тканого узора
    if (py < 10) col = n < .1 ? '#2a0c10' : '#38121a';                                                // воротник
    if (edge(px, py)) col = '#3a1014'; else if (edge2(px, py)) col = n < .2 ? '#b98234' : '#d8a64a';   // кайма
    x.fillStyle = col; x.fillRect(px, py, 1, 1) }
  x.fillStyle = '#d8a64a'; for (let px = 20; px < 76; px++) if (inside(px, 10)) x.fillRect(px, 10, 1, 1);   // золотой шов под воротником
  for (const cx of [40, 55]) { x.fillStyle = '#f2d27a'; x.fillRect(cx - 1, 3, 3, 3); x.fillStyle = '#8a5a1c'; x.fillRect(cx, 4, 1, 1) }   // застёжки
  x.fillStyle = '#f0dcb0'; const G0 = 12, G1 = 84, V0 = 12, V1 = 60;                                // строчка сетки 3×2: пунктиром
  for (let px = G0; px <= G1; px++) if (px % 3 !== 2) for (const py of [V0, (V0 + V1) / 2, V1]) x.fillRect(px, py, 1, 1);
  for (let py = V0; py <= V1; py++) if (py % 3 !== 2) for (const px of [G0, G0 + 24, G0 + 48, G1]) x.fillRect(px, py, 1, 1);
  const mk = cv => { const t = new THREE.CanvasTexture(cv); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t };
  const t = mk(c); t.colorSpace = THREE.SRGBColorSpace; return { map: t, alpha: mk(a) };
})();
BAG.g = new THREE.Group(); BAG.g.visible = false; scene.add(BAG.g);
{ const geo = new THREE.PlaneGeometry(BAG.SW, BAG.SD, 10, 15).rotateX(-Math.PI / 2);   // ряд 0 — воротник, у Кирью (−z), подол — от него (+z)
  BAG.base = geo.attributes.position.array.slice();
  BAG.flat = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: BAG_TEX.map, alphaMap: BAG_TEX.alpha, alphaTest: .5, side: THREE.DoubleSide, flatShading: true }));
  BAG.flat.position.y = .012; BAG.flat.receiveShadow = true; BAG.flat.castShadow = true;
  BAG.flat.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: BAG_TEX.alpha, alphaTest: .5, side: THREE.DoubleSide }); BAG.g.add(BAG.flat);
  BAG.idMat = new THREE.MeshBasicMaterial({ color: DECO_ID.color.clone(), alphaMap: BAG_TEX.alpha, alphaTest: .5, side: THREE.DoubleSide });   // для обводки — по силуэту плаща
  const LEA = new THREE.MeshLambertMaterial({ color: 0x6a1d24, flatShading: true }), LD = new THREE.MeshLambertMaterial({ color: 0x3a1014, flatShading: true }), LL = new THREE.MeshLambertMaterial({ color: 0x8e3036, flatShading: true });
  // свёрток в руке, пока Кирью несёт его из-за спины к груди
  const hr = new THREE.Group(), hb = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; hr.add(o) };
  hb(.3, .13, .15, LEA, 0, 0, 0); hb(.26, .02, .155, new THREE.MeshLambertMaterial({ color: 0xd8a64a, flatShading: true }), 0, .05, 0); hb(.06, .14, .16, LD, .09, 0, 0);
  BAG.hroll = hr; hr.visible = false; scene.add(hr);
  BAG.hl = []; for (let c = 0; c < 6; c++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(BAG.CS - .06, BAG.CS - .06).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x7dff8a, transparent: true, opacity: .32, depthWrite: false }));
    m.position.set(((c % 3) - 1) * BAG.CS, .022, ((c / 3 | 0) - .5) * BAG.CS); m.visible = false; m.renderOrder = 2; BAG.g.add(m); BAG.hl.push(m) }
  // узел, который едет с пола за спину (такой же, как у Кирью на спине)
  const bun = new THREE.Group();
  const bx = (w, h, d, m, x, y, z, rz = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = true; bun.add(o) };
  bx(.38, .28, .22, LEA, 0, 0, 0); bx(.32, .34, .2, LEA, 0, -.01, .005); bx(.3, .24, .27, LEA, 0, 0, -.01); bx(.2, .16, .02, LL, -.05, .03, -.15);
  for (const s of [-1, 1]) bx(.07, .1, .05, LD, s * .06, .17, .03, s * .5); bx(.09, .07, .07, LD, 0, .15, .02);
  BAG.bun = bun; bun.visible = false; scene.add(bun);
}
const cellXZ = c => [((c % 3) - 1) * BAG.CS, ((c / 3 | 0) - .5) * BAG.CS];     // центр клетки в осях полотна (+z — от Кирью)
/* вещь в клетке: длинной стороной вдоль пары клеток, уменьшена, чтобы влезть, стоит на коже */
function bagSeat(it) {
  const t = it.t, L = t.local, cs = it.c, CS = BAG.CS;
  const cx = cs.reduce((s, c) => s + cellXZ(c)[0], 0) / cs.length, cz = cs.reduce((s, c) => s + cellXZ(c)[1], 0) / cs.length;
  const along = cs.length === 2 ? (Math.abs(cs[1] - cs[0]) === 1 ? 'x' : 'z') : 'x';
  const sx = L.max.x - L.min.x, sy = L.max.y - L.min.y, sz = L.max.z - L.min.z, yaw = (sx >= sz) === (along === 'x') ? 0 : Math.PI / 2;
  const lx = yaw ? sz : sx, lz = yaw ? sx : sz, spX = (cs.length === 2 && along === 'x' ? 2 : 1) * CS - .07, spZ = (cs.length === 2 && along === 'z' ? 2 : 1) * CS - .07;
  const s = Math.min(1, spX / lx, spZ / lz, .45 / sy);
  t.g.scale.setScalar(s); t.g.quaternion.setFromAxisAngle(_UP, yaw);
  const com = t.com.clone().multiplyScalar(s).applyQuaternion(t.g.quaternion);
  t.g.position.set(cx - com.x, .02 - s * (t.com.y + L.min.y), cz - com.z);
  it.s = s; it.yaw = yaw;
}
function bagDetach(t) { t.vp = null; if (t.body) world.removeBody(t.body); const i = trash.indexOf(t); if (i >= 0) trash.splice(i, 1); t.inBag = true }
function bagRelease(t, p, q) { t.vp = null;                                   // обратно на пол: низ предмета — на p.y, физика снова включена
  scene.attach(t.g); t.g.scale.setScalar(1); t.g.quaternion.copy(q);
  let lo = Infinity; const v = new THREE.Vector3(), L = t.local;
  for (const x of [L.min.x, L.max.x]) for (const y of [L.min.y, L.max.y]) for (const z of [L.min.z, L.max.z]) lo = Math.min(lo, v.set(x, y, z).applyQuaternion(q).y);
  const c = new THREE.Vector3(p.x, p.y - lo + .01, p.z); t.g.position.copy(c).sub(t.com.clone().applyQuaternion(q)); t.g.updateMatrixWorld(true);
  const b = t.body; b.position.set(c.x, c.y, c.z); b.quaternion.set(q.x, q.y, q.z, q.w); b.type = CANNON.Body.DYNAMIC; b.updateMassProperties();
  b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.collisionResponse = true; t.ghost = false; world.addBody(b); b.wakeUp();
  if (trash.indexOf(t) < 0) trash.push(t); t.inBag = false; t.held = false; t.br = undefined;
  t.ghost = charHits(t); sepCheck(t);
}
/* ровный пол на высоте y0: есть поверхность ровно там и ничего не нависает ниже 2,4 м; не стеллаж, не ящик, не стол */
function bagFlat(x, z, y0) {
  if (kitHit(x, z, y0 + .1)) return false;
  const s = outerSurfaces(x, z), a = cellAt(x, z); if (a >= 0) s.push(floorY(a));
  let on = false; for (const h of s) { if (Math.abs(h - y0) < .03) on = true; else if (h > y0 + .03 && h < y0 + BAG.CLIP) return false }
  return on;
}
function bagFits(px, pz, a, y0) {                                // полотно перед Кирью, если он стоит в (px, pz) лицом по углу a
  const fx = Math.sin(a), fz = Math.cos(a), sx = Math.cos(a), sz = -Math.sin(a), hw = BAG.SW / 2 + .05, v0 = BAG.NE - .05, v1 = BAG.NE + BAG.SD + .05;
  for (let i = 0; i <= 5; i++) { const v = v0 + (v1 - v0) * i / 5;
    for (let j = 0; j <= 6; j++) { const u = -hw + 2 * hw * j / 6; if (!bagFlat(px + fx * v + sx * u, pz + fz * v + sz * u, y0)) return false } }
  for (const t of trash) if (t.active && t.body && TYPES[t.type].heavy) { const p = t.body.position; if (Math.abs(p.y - y0) > 1.2) continue;   // шину не сдвинуть — на неё не стелим
    const dx = p.x - px, dz = p.z - pz, v = dx * fx + dz * fz, u = dx * sx + dz * sz; if (v > v0 - .4 && v < v1 + .4 && Math.abs(u) < hw + .4) return false }
  return true;
}
function bagPath(x0, z0, x1, z1, y0) {                           // дойти по ровному, не сходя со своей высоты
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / .1));
  for (let i = 1; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
    for (const [ox, oz] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]]) if (!bagFlat(x + ox, z + oz, y0)) return false }
  return true;
}
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
function bagSpot() {
  const y0 = CH.y, yaw = Math.atan2(CH.face.x, CH.face.z), A = [];
  for (let k = 0; k < 16; k++) A.push(yaw + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 8 : 0));   // сначала — куда он и так смотрит
  const vl = Math.hypot(VIEW.x, VIEW.z), back = a => Math.max(0, -(Math.sin(a) * VIEW.x + Math.cos(a) * VIEW.z) / vl);   // плащ «от камеры» — Кирью заслонит клетки
  const cost = a => angDiff(a, yaw) * .6 + back(a) * 1.4;
  let here = null; for (const a of A) if (bagFits(CH.x, CH.z, a, y0) && (!here || cost(a) < here.cost)) here = { x: CH.x, z: CH.z, a, walk: false, cost: cost(a) };
  if (here) return here;
  for (let r = .25; r < 1.8; r += .25) {                          // пара шагов по той же ровной площадке
    let best = null;
    for (let k = 0; k < 16; k++) { const b = k * Math.PI / 8, x = CH.x + Math.sin(b) * r, z = CH.z + Math.cos(b) * r;
      if (!bagPath(CH.x, CH.z, x, z, y0)) continue;
      for (const a of A) if (bagFits(x, z, a, y0)) { const c = cost(a) + angDiff(b, yaw) * .3; if (!best || c < best.cost) best = { x, z, a, walk: true, cost: c } } }
    if (best) return best;
  }
  return null;
}
function bagToggle() { if (CH.state === 'bag') bagClose(); else bagOpen() }
function bagOpen() {
  if (CH.state === 'ladder') { shakeTool('bag'); toast('На лестнице мешок не развернуть', 1); return }
  if (CH.state !== 'walk' || PH.on) { shakeTool('bag'); toast('Не сейчас', 0); return }
  if (CH.held) { shakeTool('bag'); toast('Руки заняты — сначала положи вещь', 0); return }
  const s = bagSpot(); if (!s) { shakeTool('bag'); toast('Тут мешок не расстелить — нужен ровный пол побольше', 1); return }
  joy.id = null; joy.x = joy.y = 0;
  Object.assign(BAG, { spot: s, y0: CH.y, a: s.a, ph: s.walk ? 'go' : 'turn', t: 0, aside: null, fd: null }); BAG.f.set(Math.sin(s.a), 0, Math.cos(s.a));
  CH.state = 'bag'; bagOn = true; CH.moving = false; haptic('light');
}
function bagClose() {
  if (BAG.ph === 'go' || BAG.ph === 'turn') { bagEnd(); return }
  if (BAG.ph !== 'ui' || BAG.drag) return;
  BAG.ph = 'tie'; BAG.t = 0; BAG.kT = 0; bagUI.classList.remove('on'); for (const m of BAG.hl) m.visible = false; haptic('light');
}
function bagEnd() { CH.state = 'walk'; bagOn = false; BAG.ph = null; CH.moving = false; CH.t = 0 }
/* раскладка плаща на полу: перед Кирью; вещи, на которые он ляжет, отодвигаем на ближайшее свободное место того же пола */
function bagLay() {
  const f = BAG.f; BAG.c.set(CH.x, BAG.y0, CH.z).addScaledVector(f, BAG.NE + BAG.SD / 2);
  BAG.g.position.copy(BAG.c); BAG.g.rotation.set(0, BAG.a, 0); BAG.g.updateMatrixWorld(true);
  const sx = Math.cos(BAG.a), sz = -Math.sin(BAG.a), hw = BAG.SW / 2 + .1, hd = BAG.SD / 2 + .1;
  const under = (x, z) => { const dx = x - BAG.c.x, dz = z - BAG.c.z; return Math.abs(dx * sx + dz * sz) < hw && Math.abs(dx * f.x + dz * f.z) < hd };
  const taken = [];
  for (const t of trash) { if (!t.active || !t.body || t.held || t.mounted || t.kz || t.hook || TYPES[t.type].heavy) continue;
    const p = t.body.position; if (Math.abs(p.y - BAG.y0) > .8 || !under(p.x, p.z)) continue;
    let best = null;                                              // кольцами вокруг плаща: ровный пол той же высоты, не под плащом, не у ног Кирью
    for (let r = .15; r < 1.6 && !best; r += .15) for (let k = 0; k < 24; k++) { const b = k * Math.PI / 12, u = Math.cos(b) * (hw + r), v = Math.sin(b) * (hd + r);
      const x = BAG.c.x + sx * u + f.x * v, z = BAG.c.z + sz * u + f.z * v;
      if (under(x, z) || Math.hypot(x - CH.x, z - CH.z) < .45 || !bagFlat(x, z, BAG.y0) || taken.some(q => Math.hypot(q[0] - x, q[1] - z) < .22)) continue;
      const dd = Math.hypot(x - p.x, z - p.z); if (!best || dd < best[2]) best = [x, z, dd] }
    if (!best) continue;                                           // некуда — пусть лежит на плаще, его можно взять пальцем
    taken.push(best); p.x = best[0]; p.z = best[1]; p.y = BAG.y0 + .2 + (t.local.max.y - t.local.min.y) / 2; t.body.velocity.set(0, 0, 0); t.body.angularVelocity.set(0, 0, 0); t.body.wakeUp() }
}
function bagShape(fold) {                                        // плоский плащ; fold — насколько связан в узел
  const pos = BAG.flat.geometry.attributes.position, b = BAG.base, hx = BAG.SW / 2, hz = BAG.SD / 2;
  for (let i = 0; i < pos.count; i++) { const x0 = b[i * 3], z0 = b[i * 3 + 2], nx = x0 / hx, nz = z0 / hz, r2 = Math.min(1, (nx * nx + nz * nz) / 2), cr = (nx * nz) ** 2;
    pos.setXYZ(i, x0 * (1 - .82 * fold), fold * (.28 * (1 - r2) + .34 * cr), z0 * (1 - .82 * fold)) }
  pos.needsUpdate = true; BAG.flat.geometry.computeVertexNormals();
}
/* плащ в руках: k — доля взмаха. Ближний край — в кистях Кирью, остальное — кривая в плоскости «вперёд-вверх»,
   её наклон по длине меняется по ключам: висит → взлетает дугой вверх → парит → ложится. Ниже пола не проваливается */
const _hl = new THREE.Vector3(), _hr = new THREE.Vector3();
const lerp1 = (a, b, t) => a + (b - a) * t;
function bagCloth(k, time) {
  const g = BAG.g, H = KIRYU.hands, pos = BAG.flat.geometry.attributes.position, b = BAG.base, hz = BAG.SD / 2, hx = BAG.SW / 2, NR = 16, NC = 11;
  g.updateMatrixWorld(true); H[0].getWorldPosition(_hl); H[1].getWorldPosition(_hr); g.worldToLocal(_hl); g.worldToLocal(_hr);
  const rel = sm01((k - .72) / .16);                               // отпускает край у самого пола
  const mz = lerp1((_hl.z + _hr.z) / 2, -hz, rel), my = lerp1((_hl.y + _hr.y) / 2 - .03, 0, rel), mx = lerp1((_hl.x + _hr.x) / 2, 0, rel);
  const hand = lerp1(Math.max(.12, Math.abs(_hl.x - _hr.x) / 2), hx * .78, rel);   // ширина у ворота: между кистями
  const len = BAG.SD * lerp1(.3, 1, sm01(k / .2));                 // сначала свёрнут — разворачивается у груди
  const w01 = sm01((k - .12) / .26), w12 = sm01((k - .4) / .2), w23 = sm01((k - .58) / .28);
  const th = u => { const T0 = -1.45 + .12 * u, T1 = 1.15 - 2.4 * u, T2 = .35 - .7 * u, T3 = 0;
    let t = lerp1(lerp1(lerp1(T0, T1, w01), T2, w12), T3, w23);
    t += .3 * Math.sin(9 * u - 16 * k) * u * sm01((k - .5) / .1) * (1 - sm01((k - .82) / .16));   // волна бежит к подолу и гаснет
    return t };
  const cz = [mz], cy = [my]; let z = mz, y = my; const ds = len / (NR - 1);
  for (let r = 1; r < NR; r++) { const u = (r - .5) / (NR - 1), t = th(u); z += Math.cos(t) * ds; y += Math.sin(t) * ds; cz.push(z); cy.push(y) }
  const air = (1 - sm01((k - .85) / .15)) * sm01((k - .1) / .1);
  for (let i = 0; i < pos.count; i++) { const r = Math.round((b[i * 3 + 2] + hz) / BAG.SD * (NR - 1)), cn = b[i * 3] / hx, u = r / (NR - 1);
    const wide = lerp1(hand, hx, sm01(u * 1.6 + rel));
    const fl = air * (.05 * Math.sin(5 * cn + 11 * time + 4 * u) + .04 * Math.sin(7 * u - 9 * time)) * u;   // ткань полощется
    pos.setXYZ(i, mx * (1 - u) + cn * wide, Math.max(.003 * u, cy[r] + fl), cz[r] + fl * .5) }
  pos.needsUpdate = true; BAG.flat.geometry.computeVertexNormals();
}
const _bp = new THREE.Vector3(), _bq = new THREE.Quaternion(), _bq2 = new THREE.Quaternion();
const BAG_PULL = .75, BAG_SPREAD = 2.1;
function stepBag(dt, ix, iy) {
  const B = BAG; CH.moving = false;
  if ((B.ph === 'go' || B.ph === 'turn') && (Math.abs(ix) + Math.abs(iy) > .3)) { bagEnd(); return }   // игрок сам повёл Кирью — передумал
  if (B.ph === 'go') {
    const dx = B.spot.x - CH.x, dz = B.spot.z - CH.z, l = Math.hypot(dx, dz), st = SPEED * dt;
    if (l <= st) { CH.x = B.spot.x; CH.z = B.spot.z; B.ph = 'turn' } else { CH.x += dx / l * st; CH.z += dz / l * st; CH.face.set(dx / l, 0, dz / l); CH.moving = true; CH.spd = 1 }
    return;
  }
  if (B.ph === 'turn') { CH.face.copy(B.f); let d = B.a - CH.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) < .06) { B.ph = 'pull'; B.t = 0; B.kT = 1; bagCamStart() } return }
  CH.face.copy(B.fd || B.f);
  const H = KIRYU.hands, hand = H[0].getWorldPosition(_bp.set(0, 0, 0)).clone();
  if (B.ph === 'pull') {                                         // правая рука — за спину, свёрток — к груди
    B.t += dt / BAG_PULL; const k = Math.min(1, B.t);
    if (k > .35) { B.back = false; B.hroll.visible = true; const mid = H[1].getWorldPosition(new THREE.Vector3()).lerp(hand, .5);
      B.hroll.position.copy(k < .6 ? hand.clone().add(new THREE.Vector3(0, -.06, 0)) : hand.lerp(mid, sm01((k - .6) / .3))); B.hroll.rotation.set(0, B.a, 0) }
    if (k >= 1) { B.ph = 'spread'; B.t = 0; bagLay() }
    return;
  }
  if (B.ph === 'spread') {                                       // разворачивает у груди, взмах вверх — плащ взлетает и ложится на пол
    B.t += dt / BAG_SPREAD; const k = Math.min(1, B.t);
    B.hroll.visible = false; B.g.visible = true; bagCloth(k, performance.now() / 1000);
    for (const it of B.items) it.t.g.visible = k > .9;
    if (k >= 1) { B.ph = 'ui'; B.aside = bagAside(); bagShape(0); bagUI.classList.add('on'); bagCount(); if (!bagOpen.hint) { bagOpen.hint = true; toast('Перетаскивай вещи пальцем на плащ', 0) } }
    return;
  }
  if (B.ph === 'ui') {
    if (B.aside) { const dx = B.aside.x - CH.x, dz = B.aside.z - CH.z, l = Math.hypot(dx, dz), st = SPEED * .8 * dt;   // отходит к боку плаща
      if (l <= st) { CH.x = B.aside.x; CH.z = B.aside.z; B.aside = null; const cx = B.c.x - CH.x, cz = B.c.z - CH.z, cl = Math.hypot(cx, cz) || 1; B.fd = new THREE.Vector3(cx / cl, 0, cz / cl) }
      else { CH.x += dx / l * st; CH.z += dz / l * st; CH.face.set(dx / l, 0, dz / l); CH.moving = true; CH.spd = .8 } }
    bagDragStep(dt); return }
  if (B.ph === 'tie') {                                          // углы — к середине, узел
    B.t += dt / 1.05; const k = Math.min(1, B.t), f = sm01(k / .85);
    bagShape(f); for (const it of B.items) { it.t.g.visible = f < .55; it.t.g.scale.setScalar(it.s * Math.max(.01, 1 - f)) }
    if (k >= 1) { B.ph = 'lift'; B.t = 0; B.g.visible = false; bagShape(0); for (const it of B.items) bagSeat(it);
      B.bun.visible = true; B.bun.scale.setScalar(.72 + .38 * bagFill() / 6); B.bun.position.copy(B.c).setY(B.y0 + .15); B.bun.rotation.set(0, B.a + Math.PI, 0) }
    return;
  }
  if (B.ph === 'lift') {                                         // узел — к груди, через правое плечо — за спину
    B.t += dt / 1.0; const k = Math.min(1, B.t), bun = B.bun, mid = H[1].getWorldPosition(new THREE.Vector3()).lerp(hand, .5);
    if (k < .3) bun.position.copy(B.c).setY(B.y0 + .15).lerp(mid, sm01(k / .3));
    else if (k < .72) bun.position.copy(mid.lerp(hand, sm01((k - .3) / .2)));
    else if (k < .86) { KIRYU.bagBack.getWorldPosition(_bp); KIRYU.bagBack.getWorldQuaternion(_bq); const e = sm01((k - .72) / .14);
      bun.position.copy(hand.lerp(_bp, e)); _bq2.setFromEuler(new THREE.Euler(0, B.a + Math.PI, 0)); bun.quaternion.copy(_bq2.slerp(_bq, e)) }
    if (k >= .86 && bun.visible) { bun.visible = false; B.back = B.items.length > 0; if (!B.back) toast('Пустой мешок — обратно в рюкзак', 0); haptic('light'); saveTick && saveTick() }
    if (k >= 1) bagEnd();
  }
}
/* плащ лёг «от камеры» — Кирью сидел бы между камерой и клетками; отходит к тому боку плаща, что дальше от камеры */
function bagAside() {
  const f = BAG.f, vl = Math.hypot(VIEW.x, VIEW.z); if ((f.x * VIEW.x + f.z * VIEW.z) / vl > -.3) return null;
  const sx = Math.cos(BAG.a), sz = -Math.sin(BAG.a), sv = sx * VIEW.x + sz * VIEW.z;
  for (const u of [1.2, 1.05, .92]) for (const s of sv > 0 ? [-1, 1] : [1, -1]) for (const v of [.55, .3, .8]) {   // сетка — до 0,75 м от оси, дальше подол
    const x = CH.x + sx * s * u + f.x * v, z = CH.z + sz * s * u + f.z * v;
    if (bagPath(CH.x, CH.z, x, z, BAG.y0)) return { x, z } }
  return null;
}
/* поза для Кирью: на что он сейчас похож */
function bagPoseNow() {
  const B = BAG; if (CH.state !== 'bag') return null;
  if (B.ph === 'pull') return { ph: 'pull', k: B.t }; if (B.ph === 'spread') return { ph: 'spread', k: B.t };
  if (B.ph === 'ui') return B.aside ? null : { ph: 'squat', k: 0 }; if (B.ph === 'tie') return { ph: 'tie', k: B.t }; if (B.ph === 'lift') return { ph: 'lift', k: B.t };
  return null;
}
/* ---------- камера мешка ----------
   пока Кирью достаёт и расправляет плащ — камера подлетает к нему (сбоку-спереди, откуда ничто не заслоняет);
   плащ лёг — поднимается над передним углом участка и смотрит на слой под 60°, так, чтобы влезли плащ и весь пол вокруг;
   свернул — возвращается в обычный изометрический вид. Все параметры камеры (куда смотрит, азимут, наклон, охват, перспектива)
   догоняют цель двойной пружиной — разгон и торможение плавные, без рывков. Если между камерой и целью оказалась земля,
   ближняя плоскость отсекает её, как у телефона */
const BCK = ['tx', 'ty', 'tz', 'az', 'el', 'lv', 'pf'];
const BC = { on: false, s: {}, v: {}, w: {}, u: {}, cu: null, ov: null, nf: 0, near: .05 };
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
function bcIso() { const t = cam.position.clone().addScaledVector(VIEW, -60); return { tx: t.x, ty: t.y, tz: t.z, az: Math.atan2(VIEW.x, VIEW.z), el: Math.asin(VIEW.y), lv: Math.log(cam.top - cam.bottom), pf: 0 } }
const bcFov = pf => 2 + 43 * pf;
function bagLit(k) { BAG.lit = BAG.lp ? Math.round(sm01(k * 1.4) * 5) * 3 : 0 }   // рабочий свет у плаща: как фонарь послабее, ступенями — свет пересчитывается редко
const bagClear = () => BC.on ? sm01((BC.s.pf - .15) / .5) : 0;
const bagClearCol = () => BAG.y0 < -.5 ? 0x07050a : 0x5a9cb0;   // вокруг: под землёй — темнота; на поверхности — ровное небо (силуэты города сверху выглядят полосками)
function solidPt(x, y, z) {                                      // есть ли в точке земля (или стеллаж, ящик, стол)
  if (kitHit(x, z, y)) return true; if (y >= 0) return false;
  const i = Math.floor(x), j = Math.floor(z); if (i >= N || j >= N) return false; if (i < 0 || j < 0) return i >= -2 && j >= -2;
  return solidAt(i, j, Math.floor(-y / BH));
}
const _bray = new THREE.Raycaster();
function meshHit(T, P, skip) {                                   // дом, лестницы, стеллаж, стол, лавка — по настоящей геометрии
  const d = P.clone().sub(T), L = d.length(); _bray.set(T, d.divideScalar(L)); _bray.near = skip; _bray.far = L;
  const h = _bray.intersectObjects([houseG, KIT.g, KZ.g, shopG, PANG], true).find(h => h.object.visible); return h ? h.distance : Infinity;
}
function bagLos(T, P, skip = .35) {                              // от цели до камеры ничего нет
  const d = P.clone().sub(T), L = d.length(), n = Math.ceil(L / .08);
  for (let i = 0; i <= n; i++) { const s = i / n; if (s * L < skip) continue; if (solidPt(T.x + d.x * s, T.y + d.y * s, T.z + d.z * s)) return false }
  return meshHit(T, P, skip) === Infinity;
}
const bcDir = (az, el) => new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
function bagCU() {                                               // крупный план: Кирью сбоку-спереди, плащ полетит поперёк кадра
  const f = BAG.f, azf = Math.atan2(f.x, f.z), az0 = Math.atan2(VIEW.x, VIEW.z), T = new THREE.Vector3(CH.x, BAG.y0 + .95, CH.z).addScaledVector(f, .55), fov = 40;
  const sd = new THREE.Vector3(f.z, 0, -f.x), C0 = new THREE.Vector3(CH.x, BAG.y0, CH.z), pts = [T, C0.clone().setY(BAG.y0 + .25), C0.clone().setY(BAG.y0 + 1.6),
    C0.clone().setY(BAG.y0 + 1).addScaledVector(sd, .45), C0.clone().setY(BAG.y0 + 1).addScaledVector(sd, -.45), C0.clone().setY(BAG.y0 + .3).addScaledVector(f, BAG.NE + BAG.SD * .6)];
  let best = null;
  for (const vh of [3.3, 2.7]) { const r = vh / 2 / Math.tan(fov * Math.PI / 360);
    for (let i = -5; i <= 5; i++) { const az = az0 + i * Math.PI / 24; for (const el of [.45, .62, .8]) {   // только с нашей стороны участка: у блоков нарисованы лишь грани, обращённые к обычной камере, — сзади видно бы было внутренности
      const P = T.clone().addScaledVector(bcDir(az, el), r); if (!pts.every(q => bagLos(q, P, .3))) continue;   // видно и Кирью целиком, и где ляжет плащ
      const rel = wrapA(az - azf), sc = Math.cos(Math.abs(rel) - .8) * 1.5 - Math.abs(wrapA(az - az0)) * .25 - (el - .45) * .5 - (vh < 3 ? .25 : 0);   // спереди-сбоку ~45°: видно лицо и сам плащ, а не ребро ткани
      if (!best || sc > best.sc) best = { sc, az, el, vh } } }
    if (best) break }
  if (!best) best = { az: az0, el: .9, vh: 3.3 };
  return { az: best.az, el: best.el, lv: Math.log(best.vh), pf: (40 - 2) / 43 };
}
function bagOV() {                                               // общий план: азимут как у обычного вида, наклон 60°, влезают плащ, Кирью и пол слоя вокруг
  const az = Math.atan2(VIEW.x, VIEW.z), el = Math.PI / 3, fov = bcFov(1), asp = W / H, tv = Math.tan(fov * Math.PI / 360), th = tv * asp;
  const dir = bcDir(az, el), fw = dir.clone().negate(), rt = new THREE.Vector3().crossVectors(fw, _UP).normalize(), up = new THREE.Vector3().crossVectors(rt, fw);
  const P = [], y0 = BAG.y0, ca = Math.cos(BAG.a), sa = Math.sin(BAG.a);
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = u * BAG.SW / 2, z = v * BAG.SD / 2; P.push(new THREE.Vector3(BAG.c.x + x * ca + z * sa, y0 + .1, BAG.c.z - x * sa + z * ca)) }
  P.push(new THREE.Vector3(CH.x, y0 + 1.55, CH.z));
  const rad = asp < .8 ? 1.2 : BAG.RR + .4;                        // на узком экране телефона — поближе: вещи крупнее, их удобно брать пальцем
  ACT.forEach(([i, j], a) => { if (Math.abs(floorY(a) - y0) > .05 || Math.hypot(i + .5 - BAG.c.x, j + .5 - BAG.c.z) > rad) return;
    for (const [x, z] of [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) P.push(new THREE.Vector3(x, y0, z)) });
  const T = new THREE.Vector3(); for (const p of P) T.add(p); T.multiplyScalar(1 / P.length);
  const MX = asp < .8 ? .94 : .86, YH = .8, YL = -.62;                             // снизу — место под кнопку и панель
  let r = 3;
  for (let pass = 0; pass < 2; pass++) {
    r = 3; let lo = Infinity, hi = -Infinity;
    for (const p of P) { const d = p.clone().sub(T), x = d.dot(rt), y = d.dot(up), z = d.dot(fw);
      r = Math.max(r, Math.abs(x) / (th * MX) - z, y > 0 ? y / (tv * YH) - z : y / (tv * YL) - z) }
    for (const p of P) { const d = p.clone().sub(T), y = d.dot(up), z = d.dot(fw); const ny = y / ((r + z) * tv); lo = Math.min(lo, ny); hi = Math.max(hi, ny) }
    const hf = new THREE.Vector3(fw.x, 0, fw.z).normalize();       // по вертикали — в середину свободной части экрана: двигаем точку взгляда по полу, а не вниз сквозь него
    T.addScaledVector(hf, ((lo + hi) / 2 - (YH + YL) / 2) * r * tv / hf.dot(up));
  }
  r = Math.min(r, 18);
  return { tx: T.x, ty: T.y, tz: T.z, az, el, lv: Math.log(2 * r * tv), pf: 1 };
}
/* что-то между камерой и Кирью или плащом (доски дома, лестница, стеллаж, стол, лавка) — прячем именно эти детали, пока они мешают.
   Раньше вместо этого ближняя плоскость камеры срезала всё до помехи — вместе с землёй перед Кирью, и в срезе мелькали
   нижние слои и лавка под землёй. Землю теперь не режем: камера смотрит только с открытой стороны участка */
const BHID = new Map();                                          // спрятанная деталь -> сколько ещё секунд прятать
function bagHide(c, dt) {
  const y0 = BAG.y0, pts = [new THREE.Vector3(CH.x, y0 + 1.5, CH.z), new THREE.Vector3(CH.x, y0 + .9, CH.z), new THREE.Vector3(CH.x, y0 + .3, CH.z)];
  if (BAG.g.visible) { const ca = Math.cos(BAG.a), sa = Math.sin(BAG.a);
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const x = u * BAG.SW / 2, z = v * BAG.SD / 2; pts.push(new THREE.Vector3(BAG.c.x + x * ca + z * sa, y0 + .1, BAG.c.z - x * sa + z * ca)) } }
  for (const p of pts) { const d = c.position.clone().sub(p), L = d.length(); _bray.set(p, d.divideScalar(L)); _bray.near = .2; _bray.far = L;
    for (const h of _bray.intersectObjects([houseG, KIT.g, KZ.g, shopG, PANG], true)) if (h.object.isMesh) BHID.set(h.object, .4) }
  bagHideStep(dt);
}
function bagHideStep(dt) { for (const [m, t] of BHID) { if (t - dt <= 0) { m.visible = true; BHID.delete(m) } else { BHID.set(m, t - dt); m.visible = false } } }
function bagCamStart() {
  BAG.lp = new THREE.Vector3(CH.x, BAG.y0, CH.z).addScaledVector(BAG.f, BAG.NE + BAG.SD / 2);
  if (!BC.on) { const s = bcIso(); BC.s = { ...s }; BC.w = { ...s }; BC.v = {}; BC.u = {}; for (const k of BCK) BC.v[k] = BC.u[k] = 0; BC.on = true }
  BC.cu = bagCU(); BC.ov = null;
}
function bcGoal() {
  const B = BAG, ph = B.ph;
  if (ph === 'pull' || (ph === 'spread' && B.t < .8)) {
    const k = ph === 'spread' ? B.t : 0, e = sm01((k - .3) / .5), T = new THREE.Vector3(CH.x, B.y0 + .95, CH.z).addScaledVector(B.f, .55);
    T.lerp(B.c.clone().setY(B.y0 + .3), e);
    return { tx: T.x, ty: T.y, tz: T.z, az: BC.cu.az, el: BC.cu.el + .15 * e, lv: BC.cu.lv + Math.log(1 + .35 * e), pf: BC.cu.pf, om: 3.6 } }
  if (ph === 'spread' || ph === 'ui') { if (!BC.ov) BC.ov = bagOV(); return { ...BC.ov, om: 3.1 } }
  return { ...bcIso(), om: 3.8 };
}
function stepBagCam(dt) {
  const B = BAG; B.k = Math.max(0, Math.min(1, B.k + (B.kT > B.k ? dt / 1.1 : B.kT < B.k ? -dt / 1.2 : 0)));
  B.lamp.intensity = 1.6 * Math.PI * sm01(B.k * 1.5);          // фонарь на каске светит на плащ
  bagLit(B.k);
  if (!BC.on) return;
  const G = bcGoal(), om = G.om, S = BC.s, Wv = BC.w;
  G.az = S.az + wrapA(G.az - S.az);
  const n = Math.max(1, Math.ceil(dt / .01)), h = dt / n;           // двойная пружина: цель → w → s
  for (let q = 0; q < n; q++) for (const k of BCK) {
    const g = k === 'az' ? Wv.az + wrapA(G.az - Wv.az) : G[k];
    BC.u[k] += (om * om * (g - Wv[k]) - 2 * om * BC.u[k]) * h; Wv[k] += BC.u[k] * h;
    BC.v[k] += (om * om * (Wv[k] - S[k]) - 2 * om * BC.v[k]) * h; S[k] += BC.v[k] * h }
  if (B.ph === 'ui' && BCK.every(k => Math.abs(BC.v[k]) < .006 && Math.abs(BC.u[k]) < .006)) for (const k of BCK) { S[k] = Wv[k] = G[k]; BC.v[k] = BC.u[k] = 0 }   // долетела — замираем точно в цели, без дрожи на доли пикселя
  if (!B.ph) { const I = bcIso(); let near = true;
    for (const k of BCK) if (Math.abs(k === 'az' ? wrapA(S[k] - I[k]) : S[k] - I[k]) > (k === 'pf' ? .004 : .003) || Math.abs(BC.v[k]) > .02) near = false;
    if (near) { BC.on = false; VCAM = cam; bagHideStep(1); return } }
  if (PH.k > 0) return;
  const fov = bcFov(Math.max(0, S.pf)), vh = Math.exp(S.lv), r = vh / 2 / Math.tan(fov * Math.PI / 360), c = B.cam, T = new THREE.Vector3(S.tx, S.ty, S.tz);
  const dir = bcDir(S.az, S.el);
  c.fov = fov; c.aspect = W / H; c.position.copy(T).addScaledVector(dir, r); c.up.copy(_UP); c.lookAt(T);
  c.updateMatrixWorld();
  if (r < 30) bagHide(c, dt); else bagHideStep(dt);
  c.near = Math.max(.05, r - 30); c.far = r + 120; c.updateProjectionMatrix(); c.updateMatrixWorld();
  VCAM = c;
}
/* ---------- перетаскивание: вещи с пола — в клетки, из клеток — на пол или в другие клетки ---------- */
const bagUI = document.createElement('div'); bagUI.id = 'bagui';
bagUI.innerHTML = '<button type="button">Свернуть мешок <b>0/6</b></button>';
{ const st = document.createElement('style'); st.textContent = `#bagui{position:fixed;right:max(12px,env(safe-area-inset-right,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:30;display:none}
#bagui.on{display:block}
#bagui button{font:700 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#ffe9c4;background:#2b1a12;border:0;border-radius:6px;padding:11px 15px;box-shadow:0 0 0 2px #e9c88c,0 0 0 4px #2b1a12,0 6px 14px rgba(0,0,0,.45);cursor:pointer}
#bagui button b{font:800 14px ui-monospace,Menlo,Consolas,monospace;color:#ffe08a;margin-left:6px}
#bagui button:active{transform:translateY(1px)}`; document.head.append(st) }
document.body.append(bagUI);
bagUI.querySelector('button').addEventListener('click', e => { e.stopPropagation(); bagClose() });
const bagCount = () => { bagUI.querySelector('b').textContent = bagFill() + '/6' };
const bagReach = t => t.active && t.body && !t.held && !t.mounted && !t.kz && Math.abs(t.body.position.y - BAG.y0) < .75 && Math.hypot(t.body.position.x - BAG.c.x, t.body.position.z - BAG.c.z) < BAG.RR;
function bagRay(e, y) { ray.setFromCamera(ndc(e), VCAM); const r = ray.ray, d = r.direction.y; if (Math.abs(d) < 1e-4) return null; const s = (y - r.origin.y) / d; return s > 0 ? r.origin.clone().addScaledVector(r.direction, s) : null }
function bagPick(e) {
  ray.setFromCamera(ndc(e), VCAM);
  const objs = []; for (const it of BAG.items) objs.push(it.t.g); for (const t of trash) if (bagReach(t)) objs.push(t.g);
  const h = ray.intersectObjects(objs, true)[0]; if (!h) return;
  let o = h.object; while (o && !o.userData.t) o = o.parent; const t = o && o.userData.t; if (!t) return;
  const hv = TYPES[t.type].heavy; if (hv) { haptic('warn'); toast(hv === true ? 'Слишком тяжёлая — даже не сдвинуть' : hv, 0); return }
  if (TYPES[t.type].size > 2) { haptic('warn'); toast('Такое в мешок не влезет', 0); return }
  const it = BAG.items.find(x => x.t === t), D = { t, it, id: e.pointerId, q0: t.g.quaternion.clone(), cand: null, floor: null };
  if (it) { scene.attach(t.g); D.from = 'cell' }
  else { D.from = 'floor'; const b = t.body.position; D.p0 = new THREE.Vector3(b.x, BAG.y0, b.z); D.q0 = new THREE.Quaternion(t.body.quaternion.x, t.body.quaternion.y, t.body.quaternion.z, t.body.quaternion.w); bagDetach(t) }
  t.g.updateMatrixWorld(true); D.pos = t.g.localToWorld(t.com.clone()); D.pt = D.pos.clone(); BAG.drag = D; haptic('light');
  try { cv.setPointerCapture(e.pointerId) } catch (_) { }
  bagMove(e);
}
function bagCells(size, c, u) {                                  // куда ляжет вещь, если отпустить над клеткой c (u — где палец в клетке)
  if (size <= 1) return [[c]];
  const r = c / 3 | 0, q = c % 3, L = q > 0 ? [c - 1, c] : null, Rr = q < 2 ? [c, c + 1] : null;
  return (u < 0 ? [L, Rr] : [Rr, L]).concat([[q, q + 3]]).filter(Boolean);
}
function bagMove(e) {
  const D = BAG.drag; if (!D) return;
  const p = bagRay(e, BAG.y0 + BAG.LIFT), q = bagRay(e, BAG.y0); if (!p || !q) return;
  const dx = p.x - BAG.c.x, dz = p.z - BAG.c.z, l = Math.hypot(dx, dz); if (l > BAG.RR) { p.x = BAG.c.x + dx / l * BAG.RR; p.z = BAG.c.z + dz / l * BAG.RR }
  D.pt.copy(p);
  const loc = BAG.g.worldToLocal(q.clone()), size = Math.min(2, TYPES[D.t.type].size || 1);
  D.cand = null; D.bad = null; D.floor = null;
  if (Math.abs(loc.x) < 1.5 * BAG.CS + .14 && Math.abs(loc.z) < BAG.CS + .14) {
    const col = Math.max(0, Math.min(2, Math.floor((loc.x + 1.5 * BAG.CS) / BAG.CS))), row = Math.max(0, Math.min(1, Math.floor((loc.z + BAG.CS) / BAG.CS))), c = row * 3 + col;
    const busy = new Set(); for (const it of BAG.items) if (it !== D.it) for (const x of it.c) busy.add(x);
    const u = loc.x - cellXZ(c)[0];
    D.cand = bagCells(size, c, u).find(cs => cs.every(x => !busy.has(x))) || null; if (!D.cand) D.bad = c;
  } else {
    const fx = BAG.f.x, fz = BAG.f.z, sx = Math.cos(BAG.a), sz = -Math.sin(BAG.a), qx = q.x - BAG.c.x, qz = q.z - BAG.c.z, u = qx * sx + qz * sz, v = qx * fx + qz * fz;
    const nearSheet = Math.abs(u) < BAG.SW / 2 + .12 && Math.abs(v) < BAG.SD / 2 + .12, nearCH = Math.hypot(q.x - CH.x, q.z - CH.z) < .35;
    if (!nearSheet && !nearCH && Math.hypot(qx, qz) < BAG.RR && bagFlat(q.x, q.z, BAG.y0)) D.floor = q;
  }
  for (let c = 0; c < 6; c++) { const m = BAG.hl[c], on = D.cand ? D.cand.includes(c) : c === D.bad; m.visible = on; m.material.color.setHex(D.cand ? 0x7dff8a : 0xff5a4a) }
}
function bagDragStep(dt) {
  const D = BAG.drag; if (!D) return;
  const t = D.t, k = 1 - Math.exp(-dt * 18);
  let ts = 1, tq = D.q0;
  if (D.cand) { const tmp = { t, c: D.cand }; const sv = [t.g.position.clone(), t.g.quaternion.clone(), t.g.scale.x]; bagSeat(tmp); ts = tmp.s;   // как ляжет — так и держим над клетками
    tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, BAG.a + tmp.yaw, 0)); t.g.position.copy(sv[0]); t.g.quaternion.copy(sv[1]); t.g.scale.setScalar(sv[2]) }
  const s = t.g.scale.x + (ts - t.g.scale.x) * k; t.g.scale.setScalar(s); t.g.quaternion.slerp(tq, k);
  const com = t.com.clone().multiplyScalar(s).applyQuaternion(t.g.quaternion);
  D.pos.lerp(D.pt, k); t.g.position.copy(D.pos).sub(com);
}
function bagDrop() {
  const D = BAG.drag; if (!D) return; BAG.drag = null; const t = D.t;
  for (const m of BAG.hl) m.visible = false;
  const upright = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, BAG.a + (D.it ? D.it.yaw || 0 : 0), 0));
  if (D.cand) { let it = D.it; if (!it) { it = { t, c: D.cand }; BAG.items.push(it) } else it.c = D.cand;
    BAG.g.attach(t.g); bagSeat(it); haptic('light') }
  else if (D.floor) { if (D.it) BAG.items.splice(BAG.items.indexOf(D.it), 1); bagRelease(t, D.floor, D.from === 'floor' ? D.q0 : upright); haptic('light') }
  else if (D.it) { BAG.g.attach(t.g); bagSeat(D.it) }
  else bagRelease(t, D.p0, D.q0);
  bagCount(); saveTick && saveTick();
}
cv.addEventListener('pointerdown', e => { if (CH.state !== 'bag') return;
  if (BAG.ph === 'go' || BAG.ph === 'turn') { bagEnd(); return }          // коснулся — передумал, обычное управление
  e.stopImmediatePropagation(); if (BAG.ph === 'ui' && !BAG.drag) bagPick(e) }, true);
cv.addEventListener('pointermove', e => { if (CH.state !== 'bag') return; e.stopImmediatePropagation(); if (BAG.drag && e.pointerId === BAG.drag.id) bagMove(e) }, true);
for (const ev of ['pointerup', 'pointercancel']) cv.addEventListener(ev, e => { if (CH.state !== 'bag' && !BAG.drag) return; e.stopImmediatePropagation(); if (BAG.drag && e.pointerId === BAG.drag.id) bagDrop() }, true);
/* свет на плаще и вещах в нём — как в этой точке пола, но не темнее 0,62: его освещает фонарь на каске */
function bagLight() {
  if (!BAG.g.visible) return; const br = Math.max(.62, lightAt(BAG.c.x, BAG.y0 + .3, BAG.c.z)); if (Math.abs(br - BAG.br) < .004) return; BAG.br = br;   // в темноте плащ не чернеет
  dimGroup(BAG.flat, br, BAG.store);
  for (const it of BAG.items) { if (!it.t.base) it.t.base = new Map(); dimGroup(it.t.g, br, it.t.base); it.t.br = br }
}

/* ---------- по лестнице: хват снизу, лазание, вылезание наверх; сверху — разворот и спуск; сбоку — с панели на лестницу и обратно ----------
   фазы: grab (снизу берётся за ступеньки), climb (вверх-вниз джойстиком; отпустил — встаёт на ближайшую ступеньку),
   over (руки на край, колено на край, встал), mount (сверху: развернулся, спустил ноги — over задом наперёд), off (сошёл на дно или панель),
   side (с лестницы вбок на панель), sideOn (с панели вбок на лестницу), sling (вещь из рук — на бок), place (вешает лестницу с бока).
   Все колонны (у стенки и у панелей) — по одним правилам: см. ladRun в 12_ladders.js */
function ladCols() { const ids = new Set(); for (const t of LADS.values()) ids.add(t.lc); return [...ids].map(colById) }
function ladSideRung(C) {                                        // стоит сбоку от колонны: ступенька на уровне ног (u) или null
  const u = Math.round(CH.y / LAD.S + .5), zr = Math.floor((.5 - u) / 3); if (!segHas(C, zr)) return null;
  const R = ladRun(C, zr), top = R.uMax !== null ? R.uMax : R.uOv - 1, uu = Math.max(R.uBot, Math.min(top, u));
  return Math.abs((uu - .5) * LAD.S - CH.y) < .45 ? uu : null;
}
function ladWhere(C, ad) {                                       // откуда можно взяться за колонну C (ad — куда упёрлись; null — тап): 'bottom' | 'top' | 'side' | 'short' | null
  if (C.a < 0) return null;
  const zf = Math.round(-CH.y / BH), onLvl = Math.abs(CH.y + zf * BH) < .05;
  const dx = CH.x - C.px, dz = CH.z - C.pz, s = dx * C.n.x + dz * C.n.z, lt = dx * C.t.x + dz * C.t.z, lat = Math.abs(lt);
  const push = ad ? ad.x * C.n.x + ad.z * C.n.z : 0, pt = ad ? (ad.x * C.t.x + ad.z * C.t.z) * -Math.sign(lt) : 0;
  if (lat < .5 && s > 0 && s < .95 && (!ad || push < -.5)) {     // снизу: стоит перед лестницей на дне или на панели
    if (segHas(C, zf - 1)) return 'bottom';
    const [ci, cj] = ACT[C.a]; for (let z = zf - 2; z >= Math.max(0, zf - 4); z--) { if (PANELS.has(panKey(ci, cj, z + 1))) break; if (segHas(C, z)) return 'short' }   // висит выше и не достаёт
    return null }
  if (lat < .5 && s < 0 && s > -.8 && (!ad || push > .5) && onLvl && segHas(C, zf) && !segHas(C, zf - 1)) return 'top';   // сверху: край над верхом цепочки
  if (s > .05 && s < .8 && lat > .45 && lat < 1.3 && (!ad || pt > .5) && ladSideRung(C) !== null) return 'side';   // сбоку: с соседней клетки (с панели) к лестнице
  return null;
}
function ladFrom(ad) {                                           // упёрлись джойстиком (ad — куда): в какую лестницу и откуда → { C, from }
  let best = null, bd = 9;
  for (const C of ladCols()) { const w = ladWhere(C, ad); if (!w) continue;
    const dx = CH.x - C.px, dz = CH.z - C.pz, dd = Math.hypot(dx, dz) + (w === 'short' ? 5 : 0); if (dd < bd) { bd = dd; best = { C, from: w } } }
  return best;
}
function tryLadder(C, from) {   // взяться за лестницу: снизу, сверху или сбоку; лестницу или панель из рук — на бок на ремень
  if (typeof C === 'string') C = ladCol(C, from), from = arguments[2];   // tryLadder(s, k, from) — по-старому, для стенки
  if (from === 'short') { toast('Лестница не достаёт до низа — повесь ещё одну снизу', 1); return false }
  const H = CH.held, lad = H && (H.type === 'ladder' || H.type === 'panel');
  if (H && !lad) { toast(H.hook ? 'С крюком не залезть — отпусти его' : 'С вещью в руках по лестнице не залезть', 1); return false }
  if (C.a < 0) return false;
  const zf = Math.round(-CH.y / BH); let o;
  if (from === 'bottom') { if (!segHas(C, zf - 1)) return false; const u0 = -3 * zf + 1; o = { ph: 'grab', u0, zr: zf - 1, zb: zf, y1: (u0 - .5) * LAD.S } }
  else if (from === 'top') { const R = ladRun(C, zf), u0 = Math.max(R.uOv, R.uBot); o = { ph: 'mount', u0, zr: zf, zb: R.zb, yTop: CH.y, y0: (u0 - .5) * LAD.S, h3: -.25 } }
  else { const u0 = ladSideRung(C); if (u0 === null) return false; const zr = Math.floor((.5 - u0) / 3); o = { ph: 'sideOn', u0, zr, zb: ladRun(C, zr).zb, y1: (u0 - .5) * LAD.S } }
  o.side = from;
  if (lad) { H.held = false; CH.held = null; ladStart(C, 'sling', Object.assign(o, { next: o.ph, carry: null, cty: H.type, sl: { p0: H.g.position.clone(), q0: H.g.quaternion.clone() } })); removeTrash(H) }
  else ladStart(C, o.ph, o);
  haptic('light'); return true;
}
const nuSettled = L => Math.abs(L.u - Math.round(L.u)) < .02;   // стоит на ступеньке, не в движении
function ladStart(C, ph, o) {
  CH.state = 'ladder'; CH.anim = null; CH.lt = 0; CH.yd = CH.y; CH.swing = 0;
  CH.lad = Object.assign({ C, t: 0, x0: CH.x, z0: CH.z, y0: CH.y, u: o.u0, dir: 1 }, o, { ph }); CH.face.copy(C.n).negate();
}
function ladTap(t) {                                             // тап по повешенной лестнице
  if (CH.state !== 'walk') return;
  const C = colById(t.lc);
  if (tool === 'glove' && !CH.held) { if (ladReach(segPose(C, t.lz))) takeLadder(t); else toast('Не дотянуться до лестницы', 0); return }
  const w = ladWhere(C, null);
  if (CH.held && !(CH.held.type === 'ladder' || CH.held.type === 'panel')) { busy(); return }
  if (w) { tryLadder(C, w); return }
  if (CH.held && CH.held.type === 'ladder') { toast(ladAhead() ? 'Повесить — тап по подсвеченному месту' : 'Подойди к лестнице', 0); return }
  toast('Подойди к лестнице', 0);
}
function ladOverRoot(L, k) {                                     // путь корня при вылезании: [от стенки, высота]
  const y1 = Math.min(L.y0 + .3, L.yTop - .5);
  if (k < .3) { const e = sm01(k / .3); return [LAD.OFF, lerp(L.y0, y1, e)] }
  if (k < .62) { const e = sm01((k - .3) / .32); return [lerp(LAD.OFF, .1, e), lerp(y1, L.yTop - .45, e)] }
  const e = sm01((k - .62) / .38); return [lerp(.1, L.h3, e), lerp(L.yTop - .45, L.yTop, e)];
}
function ladPut(L, h, y, yd = y) { const [x, z] = L.C.at(h); CH.x = x; CH.z = z; CH.y = y; CH.yd = yd }
function ladPose(L, ph, k) { L.pose = { ph, k, u: L.u, u0: L.u0, y: CH.yd, h: (CH.x - L.C.px) * L.C.n.x + (CH.z - L.C.pz) * L.C.n.z, S: LAD.S, topU: L.topU || 0, hold: L.hold || null } }
const toRoot = p => { const dx = p.x - CH.x, dy = p.y - CH.yd, dz = p.z - CH.z, c = Math.cos(CH.yaw), sn = Math.sin(CH.yaw); return [dx * c - dz * sn, dy, dx * sn + dz * c] };   // мир → координаты Кирью
function ladEnd() { const L = CH.lad; CH.state = 'walk'; CH.lad = null; CH.t = 0; CH.lt = 0;
  if (L && L.carry) { const t = makeTrash(L.carry, CH.x + CH.face.x * .35, CH.y + 1, CH.z + CH.face.z * .35, CH.yaw, -1); activate(t); grabItem(t) } }
function ladOver(L, u0) {
  const g = ladExitY(L.C, ladRun(L.C, L.zr).zt);
  Object.assign(L, { ph: 'over', t: 0, u0, u: u0, y0: CH.y, yTop: g === null ? 0 : g, h3: -.42 });
}
function stepLadder(dt, iy, ix = 0) {
  const L = CH.lad, C = L.C, S = LAD.S; CH.face.copy(C.n).negate(); CH.moving = false;
  if (L.ph === 'sling') {                                       // закидывает лестницу на левый бок на ремень
    L.t += dt / .55; const k = Math.min(1, L.t), SL = (L.cty === 'panel' ? SIDEPAN : KIRYU.sideLad).userData.inner;
    if (!LAD.tmp) { const g = new THREE.Group(); TYPES[L.cty].build(g); if (L.cty === 'panel') g.children.forEach(o => o.scale.multiplyScalar(.72)); mergeParts(g); g.traverse(o => { if (o.isMesh) o.castShadow = true }); dimGroup(g, Math.max(.15, CH.br || 1), new Map()); scene.add(g); LAD.tmp = { g } }
    SL.updateWorldMatrix(true, false); const p1 = new THREE.Vector3(), q1 = new THREE.Quaternion(); SL.getWorldPosition(p1); SL.getWorldQuaternion(q1);
    const e = sm01(k); LAD.tmp.g.position.lerpVectors(L.sl.p0, p1, e).y += .2 * Math.sin(Math.PI * e); LAD.tmp.g.quaternion.slerpQuaternions(L.sl.q0, q1, e);
    ladPose(L, 'grab', 0);
    if (k < 1) return;   // дальше — куда собирался: хват снизу, спуск сверху или шаг сбоку
    scene.remove(LAD.tmp.g); LAD.tmp = null; L.carry = L.cty; L.ph = L.next || 'grab'; L.t = 0; haptic('light'); return;
  }
  if (L.ph === 'sideOn') {                                      // с панели (сбоку) — шаг на лестницу
    L.t += dt / .45; const k = Math.min(1, L.t), e = sm01(k), [tx, tz] = C.at(LAD.OFF);
    CH.x = lerp(L.x0, tx, e); CH.z = lerp(L.z0, tz, e); CH.y = CH.yd = lerp(L.y0, L.y1, e) + .12 * Math.sin(Math.PI * k);
    if (k < 1) { ladPose(L, 'off', 1 - k); return }
    CH.y = CH.yd = L.y1; L.ph = 'climb'; L.u = L.u0;
  }
  if (L.ph === 'grab') {
    L.t += dt / .65; const k = Math.min(1, L.t), e = sm01(k / .4), [tx, tz] = C.at(LAD.OFF);
    CH.x = lerp(L.x0, tx, e); CH.z = lerp(L.z0, tz, e); CH.y = CH.yd = lerp(L.y0, L.y1, sm01((k - .35) / .65));
    if (k < 1) { ladPose(L, 'grab', k); return }
    const R = ladRun(C, L.zr); if (R.ex && L.u0 >= R.uOv) ladOver(L, L.u0); else { L.ph = 'climb'; L.u = L.u0 }
  }
  if (L.ph === 'climb') {
    let c = -iy; c = Math.abs(c) > .35 ? Math.sign(c) : 0;
    if (c) L.dir = c;
    const sd = !c && nuSettled(L) && panLadStep(ix);              // вбок на висящую рядом панель
    if (sd) { Object.assign(L, { ph: 'side', t: 0, sd: { x0: CH.x, z0: CH.z, y0: CH.yd, ...sd } }); CH.face.set(sd.x - CH.x, 0, sd.z - CH.z).normalize(); haptic('light') }
  }
  if (L.ph === 'side') {                                        // шаг с лестницы вбок на панель
    L.t += dt / .45; const k = Math.min(1, L.t), e = sm01(k), S0 = L.sd;
    CH.x = lerp(S0.x0, S0.x, e); CH.z = lerp(S0.z0, S0.z, e); CH.y = CH.yd = lerp(S0.y0, S0.y, e) + .14 * Math.sin(Math.PI * k);
    CH.face.set(S0.x - S0.x0, 0, S0.z - S0.z0).normalize();
    if (k >= 1) { CH.y = CH.yd = S0.y; ladEnd(); CH.land = .08; return }
    ladPose(L, 'off', k); return;
  }
  if (L.ph === 'climb') {
    let c = -iy; c = Math.abs(c) > .35 ? Math.sign(c) : 0;
    const R = ladRun(C, L.zr), uBot = R.uBot, uMax = R.uMax, zt = R.zt;   // выше вылезти некуда — до верха цепочки
    const hang = !R.base && L.carry === 'ladder' && !segOk(C, R.zb, true);   // внизу пусто, но на боку лестница — висит, можно повесить её ниже
    L.zb = R.zb; L.topU = uMax === null ? 0 : -3 * zt;
    let v = c > 0 ? LAD.UP : c < 0 ? -LAD.DN : 0, nu = L.u;
    if (!c && nu !== Math.round(nu)) v = L.dir > 0 ? LAD.UP : -LAD.DN;   // отпустили — дотягивается до ступеньки и замирает
    nu += v * dt;
    if (!c && v > 0 && Math.floor(nu) > Math.floor(L.u)) nu = Math.floor(nu);
    if (!c && v < 0 && Math.ceil(nu) < Math.ceil(L.u)) nu = Math.ceil(nu);
    if (uMax !== null && nu >= uMax) {
      nu = uMax; L.u = uMax; ladPut(L, LAD.OFF, (uMax - .5) * S);
      if (c > 0 && !L.topHint) { L.topHint = true; const tg = L.carry === 'ladder' ? ladExt(L).length : L.carry === 'panel' ? panTargets().length : 0;
        toast(tg ? 'Выше лестницы нет — тапни по подсветке, повешу ' + (L.carry === 'panel' ? 'панель' : 'лестницу') : 'Выше лестницы нет', 0) }
      ladPose(L, 'climb', 0); return;
    }
    else if (c > 0 && R.ex && nu >= R.uOv) { L.u = Math.max(R.uOv, Math.round(L.u)); ladPut(L, LAD.OFF, (L.u - .5) * S); ladOver(L, L.u) }
    else if (c < 0 && nu <= uBot) {
      L.u = uBot; ladPut(L, LAD.OFF, (uBot - .5) * S);
      if (R.base) Object.assign(L, { ph: 'off', t: 0, y0: CH.y });
      else if (hang) { if (!L.botHint) { L.botHint = true; toast('Ниже лестницы нет — тапни по подсветке, повешу ещё', 0) } ladPose(L, 'climb', 0); return }
      else { ladEnd(); CH.state = 'fall'; CH.vy = 0; toast('Лестница кончилась!', 0); return }   // ниже лестниц нет — отпустил руки
    } else {
      L.u = Math.max(uBot, nu); const n = Math.floor(L.u); ladPut(L, LAD.OFF, (L.u - .5) * S, (n + sm01(L.u - n) - .5) * S); ladPose(L, 'climb', 0); return;
    }
  }
  if (L.ph === 'place') {                                       // снимает лестницу с бока и вешает на блок над цепочкой
    L.t += dt / 1.4; const k = Math.min(1, L.t), F = segPose(C, L.ext.z);
    if (k < .3) { const p = new THREE.Vector3(); KIRYU.sideLad.userData.inner.getWorldPosition(p); L.hold = { i: 1, p: toRoot(p), w: sm01(k / .3) } }
    else if (k < .78) {
      if (!LAD.tmp) { const g = new THREE.Group(); TYPES.ladder.build(g); mergeParts(g); const SL = KIRYU.sideLad.userData.inner; SL.updateWorldMatrix(true, false); SL.getWorldPosition(g.position); SL.getWorldQuaternion(g.quaternion);
        LAD.tmp = { g, p0: g.position.clone(), q0: g.quaternion.clone(), p1: F.p.clone(), q1: F.q.clone() };
        g.traverse(o => { if (o.isMesh) o.castShadow = true }); dimGroup(g, Math.max(.15, CH.br || 1), new Map()); scene.add(g); L.carry = null }
      const T = LAD.tmp, e = sm01((k - .3) / .45);
      T.g.position.lerpVectors(T.p0, T.p1, e).addScaledVector(F.n, .25 * Math.sin(Math.PI * e)); T.g.quaternion.slerpQuaternions(T.q0, T.q1, e);
      const gp = T.g.position.clone().addScaledVector(F.u, .12).addScaledVector(F.n, .06); L.hold = { i: 1, p: toRoot(gp), w: 1 };
    } else {
      if (LAD.tmp) { scene.remove(LAD.tmp.g); LAD.tmp = null; mountSeg(C, L.ext.z, false); haptic('medium');
        const p = F.c.clone().addScaledVector(F.n, .1); burst(p.x, p.y, p.z, ['#d9a35c', '#8c7a6a', '#5e4c42'], 8, .3) }
      if (L.hold) L.hold.w = 1 - sm01((k - .78) / .22);
    }
    if (k >= 1) { const up = L.ext.z < L.zr, R = ladRun(C, L.zr); L.hold = null; L.ext = null; L.ph = 'climb'; L.topHint = L.botHint = false;
      if (up && R.ex) toast(C.kind === 'W' && R.zt === 0 ? 'Лестница до самого верха!' : 'Достаёт — можно вылезти', 1); else if (!up && R.base) toast('Достаёт до низа', 1) }
    ladPose(L, 'climb', 0); return;
  }
  if (L.ph === 'over') {
    L.t += dt / 1.15; const k = Math.min(1, L.t), [h, y] = ladOverRoot(L, k); ladPut(L, h, y);
    if (k >= 1) { ladEnd(); CH.land = .06; haptic('light'); return }
    ladPose(L, 'over', k); return;
  }
  if (L.ph === 'mount') {
    L.t += dt / 1.35; const m = Math.min(1, L.t);
    if (m < .2) { const e = sm01(m / .2), [tx, tz] = C.at(L.h3); CH.x = lerp(L.x0, tx, e); CH.z = lerp(L.z0, tz, e); CH.y = CH.yd = L.yTop; ladPose(L, 'over', 1); return }
    const kov = 1 - (m - .2) / .8, [h, y] = ladOverRoot(L, kov); ladPut(L, h, y);
    if (m < 1) { ladPose(L, 'over', kov); return }
    L.ph = 'climb'; L.u = L.u0; ladPut(L, LAD.OFF, (L.u0 - .5) * S); ladPose(L, 'climb', 0); return;
  }
  if (L.ph === 'off') {
    L.t += dt / .35; const k = Math.min(1, L.t); ladPut(L, LAD.OFF + .12 * sm01(k), lerp(L.y0, -L.zb * BH, sm01(k)));
    if (k >= 1) { ladEnd(); CH.land = .05; return }
    ladPose(L, 'off', k);
  }
}
/* камера на лестнице: с ортокамеры перетекает в перспективу снизу сбоку — как в Metal Gear; на краю поднимается вместе с Кирью */
const LCT = window.__LCT = { ang: .62, el: -.2, bot: .14, top: .35, vh: 3.3, fov: 38, dy: .2, clip: .9 };   // у дна смотрит чуть сверху — иначе под полом видно небо
const LC = { k: 0, cam: new THREE.PerspectiveCamera(30, 1, .03, 300), t: new THREE.Vector3(), C: null, el: 0, init: false };
function stepLadCam(dt) {
  const on = CH.state === 'ladder' && CH.lad.C.kind === 'W'; if (on) LC.C = CH.lad.C;   // у панелей камера остаётся как была
  LC.k = Math.max(0, Math.min(1, LC.k + (on ? dt / .8 : -dt / .9)));
  if (LC.k <= 0 || PH.k > 0 || !LC.C) { LC.init = false; return }
  const C = LC.C, ph = on ? CH.lad.ph : 'out', hF = on && C.a >= 0 ? CH.yd + CH.lad.zb * BH : 9;
  const elT = ph === 'over' || ph === 'mount' ? LCT.top : lerp(LCT.bot, LCT.el, sm01((hF - .2) / 1.4));
  const tg = new THREE.Vector3(CH.x, (on ? CH.yd : CH.y) + 1 + LCT.dy, CH.z);
  if (!LC.init) { LC.init = true; LC.el = elT; LC.t.copy(tg) }
  LC.el += (elT - LC.el) * (1 - Math.exp(-dt * 2.5)); LC.t.lerp(tg, 1 - Math.exp(-dt * 6));
  const d1 = C.n.clone().multiplyScalar(Math.cos(LCT.ang)).addScaledVector(C.t, Math.sin(LCT.ang)).multiplyScalar(Math.cos(LC.el)); d1.y = Math.sin(LC.el); d1.normalize();
  const e = ease3(LC.k), dir = VIEW.clone().lerp(d1, e).normalize();
  const t0 = cam.position.clone().addScaledVector(VIEW, -60), tgt = t0.lerp(LC.t, e);
  const h0 = cam.top - cam.bottom, vh = h0 * Math.pow(LCT.vh / h0, e), fov = 2 + (LCT.fov - 2) * e;
  const dist = vh / 2 / Math.tan(fov * Math.PI / 360), c = LC.cam;
  c.fov = fov; c.aspect = W / H; c.near = Math.max(.03, dist - (40 + (LCT.clip - 40) * e)); c.far = dist + 120; c.updateProjectionMatrix();
  c.position.copy(tgt).addScaledVector(dir, dist); c.lookAt(tgt); c.updateMatrixWorld();
  VCAM = c;
}
/* ---------- монеты ---------- */
const COINI = ["..kkkkk..", ".kyyyyyk.", "kyllyyydk", "kylyyyydk", "kyyyyyydk", "kyyyyyydk", "kyyyyyddk", ".kdddddk.", "..kkkkk.."];
const COINP = { k: '#5a3a10', y: '#f2c14e', l: '#fff3b0', d: '#c8902a' };
const coinsEl = document.getElementById('coins'), coinN = document.getElementById('coinN');
icon(COINI, COINP, coinsEl.querySelector('.ci'));
let coins = GAME.c | 0;
coinN.textContent = coins;
function showCoins() { coinN.textContent = coins; coinsEl.classList.remove('bump'); void coinsEl.offsetWidth; coinsEl.classList.add('bump') }
function addCoins(n, x, y, z) {
  coins += n; showCoins();
  if (x === undefined) return;
  const v = new THREE.Vector3(x, y, z).project(cam), r = cv.getBoundingClientRect(), sr = stage.getBoundingClientRect();
  const el = document.createElement('div'); el.className = 'plus'; el.textContent = '+' + n;
  el.style.left = (r.left - sr.left + (v.x + 1) / 2 * r.width) + 'px'; el.style.top = (r.top - sr.top + (1 - v.y) / 2 * r.height) + 'px';
  stage.appendChild(el); setTimeout(() => el.remove(), 1000);
}

/* ---------- окно лавки ---------- */
const WARES = [{ type: 'lantern', name: 'Фонарь', desc: 'Светит на четверть ямы', price: 6 }, { type: 'ladder', name: 'Лестница', desc: 'Вешается на стенку ямы', price: 4 }, { type: 'panel', name: 'Навесная панель', desc: 'Площадка над ямой: к стенке или к другой панели', price: 5 }];
const shopwrap = document.getElementById('shopwrap'), shopclose = document.getElementById('shopclose'), shoplist = document.getElementById('shoplist');
icon(XI, { k: '#10141f', x: '#e9f0ee' }, shopclose);
function wareIcon(type, host) {                              // 3D-иконка товара тем же способом, что и инструменты
  const g = new THREE.Group(); TYPES[type].build(g); g.rotation.set(.35, .7, 0); g.updateMatrixWorld(true);   // вписываем в кадр по габаритам
  const bb = new THREE.Box3().setFromObject(g), k = 1.12 / Math.max(...bb.getSize(new THREE.Vector3()).toArray()); g.scale.setScalar(k); g.position.copy(bb.getCenter(new THREE.Vector3())).multiplyScalar(-k);
  icScene.add(g); icR.render(icScene, icCam); icScene.remove(g);
  const c = document.createElement('canvas'); c.width = c.height = ICO; c.getContext('2d').drawImage(icR.domElement, 0, 0); host.appendChild(c) }
/* разговор с торговцем: «Продать» — что лежит на ковре продажи (цены, убрать из продажи ✕, итого, продать), «Купить» — товары.
   Убранное остаётся лежать на ковре; при новом разговоре оно снова в списке */
const SELL = { tab: 'sell', skip: new Set() };
{ const st = document.createElement('style'); st.textContent = `.stabs{display:flex;gap:6px;margin:0 0 10px}.stabs button{flex:1;padding:8px;font:800 14px system-ui,sans-serif;color:var(--muted);background:#1a1612;border:0;border-radius:2px;box-shadow:inset 0 0 0 2px #2a221b;cursor:pointer}
.stabs button[aria-pressed="true"]{color:#ffe08a;box-shadow:inset 0 0 0 2px var(--active)}
.ware .x{flex:none;width:34px;height:34px;font:800 16px system-ui,sans-serif;color:#e9f0ee;background:#3a2020;border:0;border-radius:2px;cursor:pointer;box-shadow:0 3px 0 #1c0e0e}
.ware .pr{flex:none;display:flex;align-items:center;gap:4px;font:800 15px ui-monospace,Menlo,Consolas,monospace;color:#ffe08a}.ware .pr.no{color:#8a7f66;font:italic 12px system-ui,sans-serif}
.ware .pr i canvas{display:block;width:16px;height:16px;image-rendering:pixelated}
.sellbar{display:flex;align-items:center;gap:10px;margin-top:10px}.sellbar .tot{flex:1;font:800 15px ui-monospace,Menlo,Consolas,monospace;color:#e9f0ee}`; document.head.appendChild(st) }
const stabs = document.createElement('div'); stabs.className = 'stabs'; stabs.innerHTML = '<button type="button" data-t="sell">Продать</button><button type="button" data-t="buy">Купить</button>';
shoplist.before(stabs); stabs.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { SELL.tab = b.dataset.t; shopRender() } });
const coinI = () => { const i = document.createElement('i'); icon(COINI, COINP, i); return i };
function saleItems() { return trash.filter(t => t.active && t.body && !t.held && !t.inBag && !t.hook && !t.mounted && !t.kz && TYPES[t.type] && inSale(t.body.position)) }
const sellPrice = t => PRICE[t.type] || 0;
function shopRender() {
  shoplist.textContent = ''; stabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === SELL.tab ? 'true' : 'false'));
  const say = document.getElementById('shopsay');
  if (SELL.tab === 'buy') {
    for (const w of WARES) {
      const row = document.createElement('div'); row.className = 'ware';
      const ic = document.createElement('div'); ic.className = 'wic'; wareIcon(w.type, ic); row.appendChild(ic);
      const tx = document.createElement('div'); tx.className = 'wtx'; tx.innerHTML = '<b></b><span></span>'; tx.querySelector('b').textContent = w.name; tx.querySelector('span').textContent = w.desc; row.appendChild(tx);
      const btn = document.createElement('button'); btn.className = 'buy'; btn.append(coinI(), ' ' + w.price);
      btn.setAttribute('aria-label', 'Купить: ' + w.name + ' за ' + w.price); if (coins < w.price) btn.classList.add('poor');
      btn.addEventListener('click', () => buy(w, btn)); row.appendChild(btn); shoplist.appendChild(row) }
    say.textContent = coins ? '«Монеты — сюда. Что берёшь? Свалится сверху, в яму.»' : '«Пустые карманы? Неси добро на ковёр — посмотрю.»';
    return }
  const all = saleItems(), list = all.filter(t => !SELL.skip.has(t)); let tot = 0;
  for (const t of list) {
    const p = sellPrice(t); tot += p;
    const row = document.createElement('div'); row.className = 'ware';
    const ic = document.createElement('div'); ic.className = 'wic'; wareIcon(t.type, ic); row.appendChild(ic);
    const tx = document.createElement('div'); tx.className = 'wtx'; tx.innerHTML = '<b></b><span></span>'; tx.querySelector('b').textContent = TYPES[t.type].name;
    tx.querySelector('span').textContent = p ? '' : t.type === 'pipe' ? 'Целиком не возьму — разломай' : 'Это не возьму'; row.appendChild(tx);
    const pr = document.createElement('div'); pr.className = 'pr' + (p ? '' : ' no'); if (p) pr.append(coinI(), ' ' + p); else pr.textContent = 'не берёт'; row.appendChild(pr);
    const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Убрать из продажи: ' + TYPES[t.type].name);
    x.addEventListener('click', () => { SELL.skip.add(t); haptic('light'); shopRender() }); row.appendChild(x); shoplist.appendChild(row) }
  if (!list.length) { const e = document.createElement('p'); e.className = 'shopsay'; e.textContent = all.length ? 'Всё убрал из продажи — оно лежит на ковре.' : 'Ковёр пуст. Затащи вещи на ковёр продажи — справа от торговца.'; shoplist.appendChild(e) }
  const bar = document.createElement('div'); bar.className = 'sellbar';
  const tt = document.createElement('div'); tt.className = 'tot'; tt.textContent = 'Итого: ' + tot; bar.appendChild(tt);
  const sb = document.createElement('button'); sb.className = 'buy'; sb.type = 'button'; sb.append('Продать за ', coinI(), ' ' + tot); if (!tot) { sb.classList.add('poor'); sb.disabled = true }
  sb.addEventListener('click', () => sellAll(list)); bar.appendChild(sb); shoplist.appendChild(bar);
  say.textContent = !all.length ? '«Неси сюда, на ковёр — посмотрю, что дашь.»' : tot ? '«Это беру, это — нет. Что убрать?»' : '«Ничего из этого не возьму.»';
}
function sellAll(list) {
  let tot = 0; const sold = list.filter(t => sellPrice(t) > 0 && trash.includes(t) && !t.held && inSale(t.body.position));
  for (const t of sold) { tot += sellPrice(t); removeTrash(t) }
  if (!tot) return;
  const cx = (SALE.x0 + SALE.x1) / 2, cz = (SALE.z0 + SALE.z1) / 2; addCoins(tot, cx, SHOP.floor + .3, cz); GAME.st.e += tot;
  burst(cx, SHOP.floor + .3, cz, ['#f2c14e', '#fff6c8', '#d99a2b'], 18, .8); haptic('medium'); toast('Продал за ' + tot + ' ' + plural(tot, 'монету', 'монеты', 'монет'), 2);
  saveGame(); shopRender(); document.getElementById('shopsay').textContent = '«Хороший товар! Неси ещё.»';
}
function openShop() {
  SELL.skip.clear(); SELL.tab = saleItems().length ? 'sell' : 'buy'; shopRender();
  shopwrap.hidden = false; shopclose.focus(); haptic('light');
}
function closeShop() { shopwrap.hidden = true; haptic('light') }
function buy(w, btn) {
  if (coins < w.price) { btn.classList.remove('no'); void btn.offsetWidth; btn.classList.add('no'); haptic('warn'); document.getElementById('shopsay').textContent = '«Не хватает. Неси ещё мусора.»'; return }
  coins -= w.price; showCoins(); closeShop();
  const [ci, cj] = ACT[Math.floor(Math.random() * ACT.length)], t = makeTrash(w.type, ci + .5 + rnd(-.2, .2), 1.5, cj + .5 + rnd(-.2, .2), rnd(0, 6.28), -1); activate(t);   // падает сверху в яму, куда попало
  t.body.angularVelocity.set(rnd(-2, 2), 0, rnd(-2, 2)); toast('Купил: ' + w.name.toLowerCase() + ' — сейчас свалится сверху в яму!', 2); haptic('medium');
}
shopclose.addEventListener('click', closeShop);
shopwrap.addEventListener('click', e => { if (e.target === shopwrap) closeShop() });
addEventListener('keydown', e => { if (e.code === 'Escape' && !shopwrap.hidden) closeShop() });

/* ---------- чёрная толща под видимыми слоями: дальше свет всё равно не доходит ---------- */
const under = new THREE.Mesh(new THREE.BoxGeometry(N + 2, 60, N + 2).translate(N / 2 - 1, -30, N / 2 - 1), new THREE.MeshBasicMaterial({ color: 0x000000 }));
/* ---------- расширение участка: по два слоя декоративной земли за левой и правой стенками ----------
   оно никогда не меняется, поэтому всё — один меш: верх и срезы с нашей стороны до самого низа мира; ниже видимых слоёв срезается шейдером */
const EXT = (() => {
  const cells = []; for (let i = -2; i < N; i++) for (let j = -2; j < N; j++) if (i < 0 || j < 0) cells.push([i, j]);
  const pos = [], nrm = [], uv = [], idx = [], faces = [];
  for (let z = 0; z <= BOT; z++) for (const [i, j] of cells) { if (blocks.has(i + ',' + j + ',' + z)) continue;   // задняя стенка лавки уже нарисована слоями
    const k = z >= DIG ? 'К' : ['З', 'З1', 'З2'][hash(i, j, z)], open = [i === N - 1, z === 0, j === N - 1];
    FT.forEach((ft, q) => { if (!open[q]) return;
      const v0 = pos.length / 3, t = TILE[k][ft.tx], tu = (t % ATL_C) * ATL_T, tv = (t / ATL_C | 0) * ATL_T;
      for (let v = 0; v < 4; v++) {
        pos.push(ft.pos[v * 3] + i + .5, ft.pos[v * 3 + 1] - (z + .5) * BH, ft.pos[v * 3 + 2] + j + .5); nrm.push(ft.nrm[v * 3], ft.nrm[v * 3 + 1], ft.nrm[v * 3 + 2]);
        uv.push((tu + .01 + ft.uv[v * 2] * (ATL_T - .02)) / atlC.width, 1 - (tv + .01 + (1 - ft.uv[v * 2 + 1]) * (ATL_T - .02)) / atlC.height) }
      for (const x of ft.idx) idx.push(v0 + x);
      faces.push({ i, j, z, f: ft.f, p: ft.pos }) }) }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3)); g.setIndex(idx); g.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });
  mat.onBeforeCompile = sh => { sh.uniforms.uMinY = clipU;
    sh.vertexShader = 'varying float vWY;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = 'uniform float uMinY;\nvarying float vWY;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (vWY < uMinY) discard;') };
  const mesh = new THREE.Mesh(g, mat); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; scene.add(mesh);
  return { mesh, faces };
})();
under.matrixAutoUpdate = true; scene.add(under);
/* ---------- цикл ---------- */
/* ---------- замер производительности: тройной тап по счётчику слоя включает/выключает табличку ----------
   время ЦП по частям кадра + FPS + рывки. Если FPS низкий, а ЦП на кадр маленький — упираемся в видеокарту */
const SESSION0 = Date.now(), SESSION0_TXT = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const perf = { on: false, el: null, acc: {}, n: 0, t0: performance.now(), long: 0, total: 0, maxDt: 0, lightN: 0, calls: 0, tris: 0 };
try { perf.on = localStorage.getItem('perf') === '1' } catch (_) { }
function perfEl() { if (perf.el) return perf.el; const e = document.createElement('div');
  e.style.cssText = 'position:absolute;left:10px;top:60px;z-index:6;max-width:calc(100% - 20px);font:600 11px ui-monospace,Menlo,Consolas,monospace;color:#e9f0ee;background:rgba(10,16,24,.75);padding:6px 8px;border-radius:4px;white-space:pre-wrap;pointer-events:none;line-height:1.4';
  e.textContent = 'замер…'; stage.appendChild(e); perf.el = e; return e }
let gpuName = '?'; try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); gpuName = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) } catch (_) { }
{ const dep = document.getElementById('depth'); dep.style.pointerEvents = 'auto'; dep.style.cursor = 'pointer'; let taps = [];
  dep.addEventListener('pointerdown', e => { e.stopPropagation(); const t = performance.now(); taps = taps.filter(x => t - x < 700); taps.push(t);
    if (taps.length < 3) return; taps = []; perf.on = !perf.on; try { localStorage.setItem('perf', perf.on ? '1' : '0') } catch (_) { }
    perfEl().hidden = !perf.on; Object.assign(perf, { acc: {}, n: 0, t0: performance.now(), long: 0, total: 0, maxDt: 0, lightN: 0 }) }) }
if (perf.on) perfEl();
function perfFrame(raw, parts) {
  perf.n++; perf.maxDt = Math.max(perf.maxDt, raw); if (raw > 50) { perf.long++; perf.total++ }
  for (const k in parts) perf.acc[k] = (perf.acc[k] || 0) + parts[k];
  const now = performance.now(); if (now - perf.t0 < 1000) return;
  const s = (now - perf.t0) / 1000, n = perf.n, cpu = Object.values(perf.acc).reduce((x, y) => x + y, 0) / n;
  const ss = Math.floor((Date.now() - SESSION0) / 1000), two = v => String(v).padStart(2, '0');
  perfEl().textContent = 'сессия ' + (ss >= 3600 ? Math.floor(ss / 3600) + ':' : '') + two(Math.floor(ss / 60) % 60) + ':' + two(ss % 60) + ' (с ' + SESSION0_TXT + ')\n' + 'FPS ' + (n / s).toFixed(0) + ' · худший кадр ' + perf.maxDt.toFixed(0) + ' мс · рывков ' + perf.long + ' (всего ' + perf.total + ')\n' +
    'ЦП на кадр ' + cpu.toFixed(1) + ' мс: ' + Object.keys(perf.acc).map(k => k + ' ' + (perf.acc[k] / n).toFixed(1)).join(' · ') + '\n' +
    'пересчёт света ' + (perf.lightN / s).toFixed(1) + '/с · отрисовок ' + perf.calls + ' · треугольников ' + (perf.tris / 1000).toFixed(1) + 'k\n' +
    'кадр ' + W + '×' + H + ' ×' + SCALE + ' · экран ' + innerWidth + '×' + innerHeight + ' · dpr ' + (devicePixelRatio || 1).toFixed(2) + '\n' + 'GPU: ' + gpuName;
  Object.assign(perf, { acc: {}, n: 0, t0: now, long: 0, maxDt: 0, lightN: 0 });
}
let last = performance.now(), acc = 0;
function frame(now) {
  const raw = now - last, T0 = performance.now(); gfxWatch(raw);
  const dt = Math.min(.05, (now - last) / 1000); last = now; timeU.value = now / 1000;
  for (const g of grabs.values()) stepHeld(g);
  stepChar(dt); drawChar(dt, now);
  shopG.userData.mer.update(dt, { near: nearShop(), px: CH.x - MERCH.x, pz: CH.z - MERCH.z }); stepKZ(dt);
  const Tp = performance.now(); stepCrane(dt); world.step(1 / 60, dt, 3); const Tq = performance.now();
  for (const t of trash) if (t.body && !t.inBag) {                // вещь в мешке физикой не двигаем (на всякий случай: в списке её быть не должно)
    if (!t.held) {
      { depenetrate(t); if (lostItem(t)) returnItem(t);
        if (t.ghost ? !charHits(t) : CH.state !== 'walk' && charHits(t)) { t.ghost = !t.ghost; t.body.collisionFilterMask = tMask(t) }
        if (t.sep) sepStep(t, dt) } }   // упал или запрыгнул прямо на предмет — не расталкиваем; застрял в другой вещи — раздвигаем
    { const bp = t.body.position, bq = t.body.quaternion, lp = t.vp || (t.vp = new THREE.Vector3(1e9, 0, 0)), lq = t.vq || (t.vq = new THREE.Quaternion());   // картинку двигаем, только если тело сдвинулось заметно:
      const dq = Math.abs(lq.x * bq.x + lq.y * bq.y + lq.z * bq.z + lq.w * bq.w);                                                                // дрожь лежащих друг на друге вещей не видна
      if (t.held || lp.distanceToSquared(bp) > 1e-5 || dq < .99998) { lp.set(bp.x, bp.y, bp.z); lq.set(bq.x, bq.y, bq.z, bq.w);
        t.g.quaternion.copy(lq); t.g.position.copy(lp).sub(t.com.clone().applyQuaternion(lq)) } }
    const vy = t.body.velocity.y;                             // удар об пол: тряска и пыль — один раз за падение
    if (!t.held && t.falling && vy > -1) { t.falling = false; if (t.fallV < -5) { haptic('medium'); const p = t.g.position; burst(p.x, p.y + .05, p.z, ['#8c7a6a', '#5e4c42', '#b8a48c'], 10, .5) } }
    if (!t.held && vy < -3) { t.falling = true; t.fallV = Math.min(t.fallV || 0, vy) } else if (!t.falling) t.fallV = 0;
  }
  stepTable(dt);
  stepParts(dt);
  // подсветка того, к чему можно приложить инструмент: блоки под кирку, гнёзда червей под лопатку или пустую банку
  const hl = new Set(); if (tool === 'pick' && !CH.held) for (let a = 0; a < ACT.length; a++) if (diggable(a, d[a]) && reach(a)) hl.add(ACT[a][0] + ',' + ACT[a][1] + ',' + d[a]);
  const tinH = !!CH.held && CH.held.type === 'tin';
  if ((tool === 'trowel' && !CH.held) || tinH) for (const s of SPOTS) if ((tinH ? s.state === 1 : s.state === 0) && spotOpen(s) && spotReach(s)) hl.add(s.i + ',' + s.j + ',' + s.z);
  pulseU.value = hl.size || tool === 'pick' ? .12 + .1 * Math.sin(now / 260) : 0;
  setHighlight(hl);
  panGhosts(now); ladGhosts(now);                                              // куда можно повесить панель из рук
  const T1 = performance.now();
  // рисуем только открытые блоки в слоях рядом с камерой
  updateLight(); bagLight();
  let maxD = 0; for (const v of d) maxD = Math.max(maxD, v);
  const cl = -camF.y / BH, z0 = Math.floor(cl - 10), z1 = Math.min(BOT, Math.ceil(cl + 10), Math.max(SKY_D, maxD + 5));
  under.position.y = -(z1 + 1) * BH; clipU.value = under.position.y;
  for (const c of chunks) if (c) c.mesh.visible = c.faces.length > 0 && c.mesh.userData.chunk >= z0 && c.mesh.userData.chunk <= z1;
  placeCam(dt); stepHouse(); stepPhone(dt); stepLadCam(dt); stepBagCam(dt);
  // солнце едет вместе с камерой по слоям (ступенькой, чтобы тень не мерцала)
  const ty = Math.round(camF.y / BH) * BH; sun.target.position.set(Math.round(camF.x), ty, Math.round(camF.z)); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 15); sun.target.updateMatrixWorld();
  renderer.shadowMap.needsUpdate = true;
  const T2 = performance.now();
  SAY.ready = true; stepSay();
  renderer.setClearColor(bagClearCol(), bagClear());   // над мешком срезанные стенки — тёмный фон, а не небо
  renderer.render(scene, VCAM); perf.calls = renderer.info.render.calls; perf.tris = renderer.info.render.triangles;
  const T3 = performance.now();
  drawOutlines();
  const T4 = performance.now();
  drawIcons(dt);
  if (perf.on) { const T5 = performance.now(); perfFrame(raw, { логика: T1 - T0 - (Tq - Tp), физика: Tq - Tp, свет: T2 - T1, рендер: T3 - T2, обводка: T4 - T3, иконки: T5 - T4 }) }
  document.getElementById('depth').textContent = 'слой ' + Math.max(0, Math.round(-CH.y / BH)) + ' / ' + DIG;
  requestAnimationFrame(frame);
}
for (let z = 0; z <= BOT; z++) buildChunk(z);
ensureBodies();
/* мусор участка — из зерна участка, поэтому при каждом запуске тот же; уже откопанные предметы убираем, а вещи, лежавшие вне дома, ставим на место */
{ const mr = Math.random; Math.random = mulberry(GAME.pl.s); try { genTrash() } finally { Math.random = mr } }
const PLOT_TRASH = trash.slice(); PLOT_TRASH.forEach((t, k) => t.pk = k);
for (const k of GAME.u) if (PLOT_TRASH[k]) removeTrash(PLOT_TRASH[k]);
LOADING = true; updateTrash(); LOADING = false;
for (const key of GAME.pn || []) { const m = /^(\d),(\d),(\d+)$/.exec(key); if (m && isAct(+m[1], +m[2]) >= 0 && d[isAct(+m[1], +m[2])] > +m[3]) mountPanel(+m[1], +m[2], +m[3]) }   // панели — до вещей: на них что-то лежит
for (const [type, x, y, z, qx, qy, qz, qw] of GAME.items) { if (!TYPES[type]) continue;
  const t = makeTrash(type, x, y, z, 0, -1); t.g.quaternion.set(qx, qy, qz, qw).normalize(); t.g.updateMatrixWorld(true); activate(t) }
KIT.rk = GAME.rk == null ? 4 : Math.max(0, Math.min(4, GAME.rk | 0)); KIT.pk = GAME.rp == null ? 4 : Math.max(0, Math.min(4, GAME.rp | 0)); rackShow();   // новый участок — полный стеллаж и фонарь на ящике
if (GAME.rk == null) { const t = makeTrash('lantern', (CRATE.x0 + CRATE.x1) / 2, CRATE.top + .005, (CRATE.z0 + CRATE.z1) / 2, .4, -1); activate(t) }
for (const key of GAME.lad || []) { const m = /^([LR])(\d),(\d+)$/.exec(key); if (m) mountLadder(m[1], +m[2], +m[3], true); const f = /^([HS]\d_\d_\d+_\d),(\d+)$/.exec(key); if (f) mountSeg(colById(f[1]), +f[2], true) }   // у стенок и у панелей
structCascade();   // что не держится (старые сохранения) — падает
crLoadSave(GAME.hk);   // кран: крюк, его верёвка и груз
{ const busy = new Set();                                         // мешок: что в каких клетках — узел за спиной
  for (const [type, c0, c1] of Array.isArray(GAME.bag) ? GAME.bag : []) { const cs = c1 >= 0 ? [c0, c1] : [c0];
    if (!TYPES[type] || cs.some(c => !(c >= 0 && c < 6) || busy.has(c))) continue; cs.forEach(c => busy.add(c));
    const t = makeTrash(type, 0, -60, 0, 0, -1); activate(t); bagDetach(t); BAG.g.add(t.g); const it = { t, c: cs }; BAG.items.push(it); bagSeat(it) }
  BAG.back = BAG.items.length > 0 }
if (ACT.some(([ci, cj], q) => cj === PIT0 && ci >= SHOP.i0 && ci < SHOP.i1 && d[q] > SHOP.z0)) { SHOP.revealed = true; lightDirty = true }
if (GAME.w) buildWorms();
if (!Q.s) setTimeout(qSend, 4500);                              // Кудзуя-сан пишет первым (или следующую просьбу после перезапуска)
resize(); addEventListener('resize', resize); if (tg && tg.onEvent) tg.onEvent('viewportChanged', resize);
window.__dbg = { GFX, gfxWatch, resize, frameWH: () => [W, H, SCALE, PX], THREE, scene, cam, shopG, SHOP, openShop, addCoins, revealShop, nearShop, get coins() { return coins }, digCell, LG, computeLight, lightAt, updateLight, grabItem, dropItem, tap, sun, renderer, CH, act, joy, d, trash, blocks, world, settle, updateTrash, cur, removeBlock, activate, breakTrash, setTool, grabs, LADS, KIT, mountLadder, KIRYU, LC, LAD };
BOOT.step(65); requestAnimationFrame(frame);

/* ---------- оплата звёздами Telegram — через наш сервер ----------
   сервер создаёт ссылку на оплату и сам записывает прошедшие платежи; магазин — в src/19_shop.js */
const PAY_API = 'https://trashlottery-pay.balltwist02.workers.dev';
/* ---------- сохранение прогресса ----------
   раз в 3 секунды сверяем «снимок» (монеты, раскопки, вещи вне дома с точностью 5 см); изменилось — пишем. Свернули игру — пишем сразу. */
const GSAVE = { sig: '', busy: false, warned: false };
function gameItems() {
  return trash.filter(t => t.active && t.body && !t.kz && !t.inBag && !t.hook && TYPES[t.type] && !inHouse(t.body.position))
    .map(t => { const p = t.g.position, q = t.g.quaternion; return [t.type, r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)].join(',') })
    .concat(BAG.drag && BAG.drag.from === 'floor' ? [[BAG.drag.t.type, r3(BAG.drag.p0.x), r3(BAG.drag.p0.y + .3), r3(BAG.drag.p0.z), 0, 0, 0, 1].join(',')] : [])   // вещь в пальцах над мешком
    .concat(CH.state === 'ladder' && (CH.lad.carry || CH.lad.ph === 'sling' || (CH.lad.ph === 'place' && !LADS.has(CH.lad.C.id + ',' + CH.lad.ext.z))) ? [(CH.lad.carry || CH.lad.cty || 'ladder') + ',' + r3(CH.x) + ',' + r3(Math.max(.3, CH.y + .5)) + ',' + r3(CH.z) + ',0,0,0,1'] : []);   // лестница на боку
}
async function saveGame(force, items) {
  if (!GAME.ok) { if (!GSAVE.warned) { GSAVE.warned = true; if (!GAME.test) toast('Сохранение не загрузилось — прогресс этой сессии не запишется') } return false }
  if (GSAVE.busy || GAME.moving && !items) return false;          // переезд: пишем только запись нового участка, остальное ждёт перезагрузки
  const recs = items || gameItems();
  if (!GAME.moving) chSpot();
  const head = { v: GAME_V, c: coins, p: GAME.p, pl: GAME.pl, d: GAME.moving ? ACT.map(() => 0) : d.slice(), u: GAME.u, st: GAME.st, w: SPOTS.map(s => s.state | 0), nx: GAME.nx, lad: GAME.moving ? [] : [...LADS.keys()], rk: GAME.moving ? null : KIT.rk, rp: GAME.moving ? null : KIT.pk, pn: GAME.moving ? [] : [...PANELS.keys()], hk: GAME.moving ? null : crSave(), q: Q, tx: GAME.tx, lk: GAME.lk | 0, pk: GAME.pk | 0, bag: BAG.items.map(it => [it.t.type, it.c[0], it.c.length > 1 ? it.c[1] : -1]), ps: GAME.moving ? null : GAME.ps || null };
  const sig = JSON.stringify({ ...head, ps: 0 }) + '|' + recs.map(r => r.split(',').slice(0, 4).map((v, i) => i ? Math.round(+v * 20) : v).join()).sort().join(';');
  if (!force && sig === GSAVE.sig) return true;
  const parts = []; let cur = '';
  for (const r of recs) { if (cur.length + r.length + 1 > 4000) { parts.push(cur); cur = '' } cur += (cur ? ';' : '') + r }
  if (cur) parts.push(cur);
  head.n = parts.length; GSAVE.busy = true;
  const ok = (await Promise.all(parts.map((p, i) => gSet('game_' + i, p)))).every(Boolean) && await gSet('game', JSON.stringify(head));
  GSAVE.busy = false;
  if (ok) { GSAVE.sig = sig; lsSet('tl_played', '1'); if (GCLOUD) lsSet('tl_bak', JSON.stringify({ t: Date.now(), game: { head: JSON.stringify(head), items: recs }, house: houseRecs().join(';') })); bakServer(head, recs) }
  else if (performance.now() - (GSAVE.failT || -1e9) > 60e3) { GSAVE.failT = performance.now(); LOG.add('save_fail', `заголовок ${JSON.stringify(head).length} симв., кусков ${parts.length}`) }
  return ok;
}
/* место Кирью: запоминаем, только когда он стоит на твёрдом (не на лестнице, не в прыжке); само перемещение сохранение не запускает —
   место пишется вместе с ближайшим сохранением и всегда, когда игру сворачивают */
function chSpot() {
  if (CH.state !== 'walk') return; const h = groundAt(CH.x, CH.z, CH.y);
  if (h !== null && Math.abs(h - CH.y) < .05) GAME.ps = [r3(CH.x), r3(CH.y), r3(CH.z), Math.round(CH.yaw * 100) / 100];
}
{ // при загрузке ставим Кирью туда, где он был, если там по-прежнему можно стоять; иначе — центр участка
  const ps = GAME.ps; let put = false;
  if (Array.isArray(ps) && ps.length === 4 && !ps.some(v => typeof v !== 'number' || isNaN(v))) {
    const [x, y, z, yw] = ps, h = groundAt(x, z, y + .1);
    if (h !== null && Math.abs(h - y) < .3 && !kitHit(x, z, h + .5)) { CH.x = x; CH.z = z; CH.y = h; CH.yaw = yw; CH.face.set(Math.sin(yw), 0, Math.cos(yw)); put = true }
  }
  if (ps && !put) LOG.add('load', 'место Кирью недоступно — ставим в центр');
}
/* копия сохранения на сервере — не чаще раза в 2 минуты (и сразу, когда игру свернули) */
function bakServer(head, recs, now) {
  if (!TG_ID || GAME.moving) return;
  if (!now && performance.now() - (GSAVE.bakT || -1e9) < 120e3) return; GSAVE.bakT = performance.now();
  srvPost('/api/backup', { game: { head: JSON.stringify(head), items: recs }, house: houseRecs().join(';') }).catch(() => { });
}
LOG.c0 = coins; LOG.z0 = cur();
LOG.sum = () => { const m = performance.now() / 60000 | 0; return `с запуска ${m} мин · выкопано блоков ${LOG.dug | 0} · слой ${LOG.z0}→${cur()} · монет ${LOG.c0}→${coins}` + (GAME.ok ? '' : ' · прогресс не сохраняется') };
setInterval(() => saveGame(false), 3000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { GSAVE.bakT = -1e9; saveGame(true) } });   // свернули — сохраняем и копию на сервер
if (GAME.ok && GAME.fresh) saveGame(true);

/* ---------- карта: рулетка участков ----------
   прокрутка бесплатна, когда участок докопан до дна; раньше — только за звёзды. Шансы на экране, гарант фиолетового.
   результат запоминается сразу (закрыть окно и перекрутить нельзя); «Перейти к участку» — новый участок, старый пропадает навсегда */
const PLOT_ODDS = [['g', 70], ['b', 25], ['p', 5]], GUAR = 10, SPIN_STARS = 20, MAPR = {};   // MAPR.render — перерисовать окно участков (после покупки)
{ const st = document.createElement('style'); st.textContent = `
#mapwrap .map{width:min(100%,420px);max-height:calc(100vh - 32px);overflow:auto}
.rl{position:relative;height:118px;overflow:hidden;background:#100d0a;border-radius:2px;box-shadow:inset 0 0 0 2px #2a221b,inset 0 0 24px rgba(0,0,0,.8)}
.rl-strip{position:absolute;left:0;top:10px;display:flex;gap:6px;will-change:transform}
.rl-card{flex:none;width:76px;height:98px;border-radius:3px;background:#1e1813;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
  box-shadow:inset 0 0 0 2px var(--rc),inset 0 -14px 18px -10px var(--rc);font:600 10px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#e9f0ee;text-align:center}
.rl-card canvas{position:static;transform:none;width:44px;height:44px;image-rendering:pixelated}
.rl-card.win{animation:rlwin 1s ease-in-out infinite alternate}
@keyframes rlwin{to{box-shadow:inset 0 0 0 3px var(--rc),0 0 18px var(--rc),inset 0 -20px 24px -10px var(--rc)}}
.rl-mark{position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;background:#f2c14e;box-shadow:0 0 8px #f2c14e;z-index:2}
.rl-mark::before,.rl-mark::after{content:'';position:absolute;left:-6px;border:7px solid transparent}
.rl-mark::before{top:0;border-top-color:#f2c14e}.rl-mark::after{bottom:0;border-bottom-color:#f2c14e}
.rl-odds{display:flex;flex-wrap:wrap;gap:4px 10px;margin:8px 0 2px;font:500 11.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--muted)}
.rl-odds b{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.rl-res{min-height:20px;margin:8px 0 6px;font:700 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);text-align:center}
.rl-go{display:block;width:100%;padding:11px 12px;border:0;border-radius:2px;background:var(--active);color:#1a140c;font:800 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;cursor:pointer;box-shadow:inset 0 -3px 0 rgba(0,0,0,.25)}
.rl-go:disabled{opacity:.45;cursor:default}
.rl-go.star{background:#f7c948}
.rl-note{margin:6px 0 0;font:500 11.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--muted);text-align:center}
.pl-card{margin-top:12px;padding:10px 12px;border-radius:2px;background:#1a1612;box-shadow:inset 0 0 0 2px #2a221b;display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:center}
.pl-card canvas{position:static;transform:none;width:54px;height:54px;image-rendering:pixelated;border-radius:2px}
.pl-card h3{margin:0 0 4px;font:700 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg)}
.pl-chip{display:inline-block;padding:1px 7px;border-radius:9px;font:700 11px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#101010;margin-left:6px;vertical-align:1px}
.pl-stats{display:grid;grid-template-columns:auto auto;gap:2px 12px;font:500 12.5px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--muted)}
.pl-stats b{color:var(--fg);font-variant-numeric:tabular-nums;text-align:right}
.rl.arrest::before,.rl.arrest::after{content:'НАЛОГ НЕ УПЛАЧЕН · АРЕСТ · НАЛОГ НЕ УПЛАЧЕН · АРЕСТ';position:absolute;left:-20%;width:140%;z-index:3;padding:3px 0;text-align:center;white-space:nowrap;overflow:hidden;
  font:900 10px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.06em;color:#fff;text-shadow:0 1px 0 #600;
  background:repeating-linear-gradient(-45deg,#d8262c 0 14px,#b0151b 14px 28px);box-shadow:0 2px 0 rgba(0,0,0,.45),0 -1px 0 rgba(255,255,255,.25) inset}
.rl.arrest::before{top:38px;transform:rotate(-9deg)}.rl.arrest::after{top:64px;transform:rotate(7deg)}
.rl.arrest .rl-strip{filter:grayscale(.85) brightness(.55)}
.rl-go.tax{background:#d8262c;color:#fff}
.rl-luck{color:#7fe07a;font-weight:700}
.rl-kind{font-weight:800;font-size:9.5px;letter-spacing:.02em}
.rl-kinds{flex-basis:100%;display:flex;gap:10px;font-weight:700}
.pl-card h3 .pl-chip+.pl-chip{margin-left:4px}
`; document.head.appendChild(st) }

/* значок участка: срез земли — трава, слои по редкости, рамка цветом редкости */
function plotIcon(r) {
  const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d');
  const L = { g: ['#ad7757', '#8a5a44', '#7a4836', '#6d6a70'], b: ['#ad7757', '#c06a4a', '#9a4a3a', '#5d5a66'], p: ['#8a5a44', '#5d5a66', '#7d4fb0', '#4a3a6a'] }[r];
  x.fillStyle = '#0c0a08'; x.fillRect(0, 0, 16, 16);
  for (let y = 2; y < 14; y++) { x.fillStyle = y < 4 ? (y < 3 ? '#5fae45' : '#3f7a34') : L[Math.min(3, (y - 4) / 2.6 | 0)]; x.fillRect(2, y, 12, 1) }
  const rnd = mulberry(r.charCodeAt(0) * 97); for (let k = 0; k < 14; k++) { x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(2 + (rnd() * 12 | 0), 4 + (rnd() * 10 | 0), 1, 1) }
  if (r === 'p') { x.fillStyle = '#e3b6ff'; x.fillRect(6, 9, 1, 1); x.fillRect(10, 11, 1, 1); x.fillRect(8, 6, 1, 1) }
  if (r === 'b') { x.fillStyle = '#9cc6ff'; x.fillRect(5, 10, 2, 1) }
  x.strokeStyle = RAR[r].col; x.lineWidth = 1; x.strokeRect(1.5, 1.5, 13, 13);
  return c;
}
{
  const box = mapwrap.querySelector('.map'); box.querySelector('h2').textContent = 'Участки';
  const oldGrid = document.getElementById('mapgrid'); if (oldGrid) oldGrid.remove();
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e };
  const rl = h('div', 'rl'), strip = h('div', 'rl-strip'); rl.append(strip, h('i', 'rl-mark'));
  const odds = h('div', 'rl-odds'), res = h('div', 'rl-res'), go = h('button', 'rl-go'), note = h('div', 'rl-note'), card = h('div', 'pl-card');
  go.type = 'button'; box.append(rl, odds, res, go, note, card);
  const canPay = !!(tg && tg.initData && tg.openInvoice && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1'));
  const done = () => cur() >= DIG;
  const CW = 76, STEP = 82;
  let spinning = false;
  const kindOf = pl => PLOT_KINDS[pl && pl.k] || PLOT_KINDS.t;   // участки до типов — мусорные
  const cardEl = (r, k) => { const c = h('div', 'rl-card'); c.style.setProperty('--rc', RAR[r].col); const kd = h('div', 'rl-kind', PLOT_KINDS[k].short); kd.style.color = PLOT_KINDS[k].col;
    c.append(plotIcon(r), h('div', '', RAR[r].name), kd); return c };
  const rollKind = () => { let x = Math.random() * 100; for (const [k, w] of KIND_ODDS) if ((x -= w) < 0) return k; return 't' };
  const roll = lucky => { if (GAME.p >= GUAR - 1) return 'p'; let x = Math.random() * 100; for (const [r, w] of plotOdds(lucky)) if ((x -= w) < 0) return r; return 'g' };   // с удачей — свои шансы
  const filler = () => { let x = Math.random() * 100; for (const [r, w] of [['g', 60], ['b', 28], ['p', 12]]) if ((x -= w) < 0) return r; return 'g' };
  function fillStrip(win, wk, at, total) { strip.textContent = ''; for (let k = 0; k < total; k++) strip.append(k === at ? cardEl(win, wk) : cardEl(filler(), rollKind())) }
  const offsetFor = (at, jit) => at * STEP + CW / 2 - rl.clientWidth / 2 + jit;
  function renderOdds() {
    odds.textContent = '';
    const lucky = plotOdds(GAME.lk > 0);
    PLOT_ODDS.forEach(([r, w], k) => { const s = h('span'); const b = h('b'); b.style.background = RAR[r].col; const l = lucky[k][1];
      s.append(b, `${RAR[r].name} ${w}%` + (GAME.lk > 0 ? ` → ${+l.toFixed(1)}%` : '')); odds.append(s) });
    if (GAME.lk > 0) odds.append(h('span', 'rl-luck', `🍀 Удача: ещё ${GAME.lk} ${GAME.lk === 1 ? 'крутка' : 'крутки'}`));
    odds.append(h('span', '', `Гарант фиолетового: через ${Math.max(1, GUAR - GAME.p)}`));
    const ko = h('div', 'rl-kinds'); for (const [k, w] of KIND_ODDS) { const s = h('span', '', `${PLOT_KINDS[k].name} ${w}%`); s.style.color = PLOT_KINDS[k].col; ko.append(s) } odds.append(ko);
  }
  function renderCard() {
    card.textContent = ''; const r = GAME.pl.r, ic = plotIcon(r);
    const info = h('div'), t = h('h3', '', `Участок №${GAME.pl.n}`), chip = h('span', 'pl-chip', RAR[r].name); chip.style.background = RAR[r].col; t.append(chip);
    const kc = h('span', 'pl-chip', kindOf(GAME.pl).name); kc.style.background = kindOf(GAME.pl).col; t.append(kc);
    const s = h('div', 'pl-stats');
    for (const [k, v] of [['Прокопано слоёв', `${Math.min(cur(), DIG)} / ${DIG}`], ['Найдено мусора', GAME.st.f], ['Заработано здесь', GAME.st.e + ' 🪙']]) s.append(h('span', '', k), h('b', '', String(v)));
    info.append(t, s); card.append(ic, info);
  }
  function renderButton() {
    note.textContent = ''; go.classList.remove('star', 'tax'); go.disabled = spinning; rl.classList.toggle('arrest', !GAME.nx && taxDue());
    if (GAME.nx) { go.textContent = 'Перейти к участку'; note.textContent = 'Текущий участок пропадёт навсегда — вернуться на него нельзя'; return }
    if (taxDue()) { go.classList.add('tax'); go.textContent = `Оплатить налог на землю — ${taxAmount()} ⭐`; note.textContent = 'Участок под арестом: крутки откроются после оплаты налога. Копать можно'; return }
    if (done()) { go.textContent = 'Крутить бесплатно'; note.textContent = 'Участок докопан до дна — прокрутка бесплатная'; return }
    go.classList.add('star'); go.textContent = `Крутить за ${SPIN_STARS} ⭐`;
    note.textContent = canPay ? 'Бесплатно — когда докопаешь участок до дна. Уйдёшь — вернуться нельзя' : 'Сейчас — только в Телеграме. Бесплатно — когда докопаешь участок до дна';
    if (!canPay) go.disabled = true;
  }
  function render() {
    renderOdds(); renderCard(); renderButton();
    if (spinning) return;
    if (GAME.nx) { fillStrip(GAME.nx.r, kindOf(GAME.nx) === PLOT_KINDS.t ? 't' : GAME.nx.k, 3, 7); requestAnimationFrame(() => { strip.style.transform = `translateX(${-offsetFor(3, 0)}px)`; strip.children[3].classList.add('win') }); res.textContent = `Выпал: ${RAR[GAME.nx.r].name} ${kindOf(GAME.nx).name.toLowerCase()} участок · ${RAR[GAME.nx.r].layers} слоёв` }
    else { fillStrip(GAME.pl.r, kindOf(GAME.pl) === PLOT_KINDS.t ? 't' : GAME.pl.k, 3, 7); requestAnimationFrame(() => strip.style.transform = `translateX(${-offsetFor(3, 0)}px)`); res.textContent = '' }
  }
  async function spin() {
    if (spinning || GAME.nx || taxDue()) return; spinning = true; renderButton();
    const r = roll(await takeLuck()); GAME.p = r === 'p' ? 0 : GAME.p + 1;   // удачу списывает сервер; каждая крутка — одна удача
    const kind = rollKind(); GAME.nx = { r, s: newSeed(), n: GAME.pl.n + 1, lv: LOOT_V, k: kind }; saveGame(true);          // результат записан до анимации
    const AT = 42, TOTAL = 48, jit = (Math.random() - .5) * CW * .7; fillStrip(r, kind, AT, TOTAL);
    const x1 = offsetFor(AT, jit), T = 5200, t0 = performance.now(); let lastK = -1; res.textContent = '';
    strip.style.transform = 'translateX(0px)';
    await new Promise(fin => {
      const step = now => {
        const k = Math.min(1, (now - t0) / T), e = 1 - Math.pow(1 - k, 4), x = x1 * e;
        strip.style.transform = `translateX(${-x}px)`;
        const under = Math.floor((x + rl.clientWidth / 2) / STEP); if (under !== lastK) { lastK = under; try { tg && tg.HapticFeedback && tg.HapticFeedback.selectionChanged() } catch (_) { } }
        if (k < 1) requestAnimationFrame(step); else fin();
      };
      requestAnimationFrame(step);
    });
    strip.children[AT].classList.add('win'); haptic(r === 'p' ? 'heavy' : 'medium');
    res.textContent = `Выпал: ${RAR[r].name} ${PLOT_KINDS[kind].name.toLowerCase()} участок · ${RAR[r].layers} слоёв`;
    spinning = false; renderOdds(); renderButton();
  }
  async function move() {
    if (!GAME.nx) return; go.disabled = true;
    BOOT.show('Переезжаем на новый участок…');
    GAME.pl = GAME.nx; GAME.nx = null; GAME.moving = true; GAME.ps = null; GAME.u = []; GAME.st = { f: 0, e: 0 }; SPOTS.forEach(s => s.state = 0);
    await saveGame(true, []);                                     // вещи, брошенные на старом участке, остаются там; дом переезжает с Кирью
    BOOT.step(60); try { sessionStorage.setItem('tl_moving', '1') } catch (_) { }
    LOG.add('move', `на участок №${GAME.pl.n} (${RAR[GAME.pl.r].name}, ${(PLOT_KINDS[GAME.pl.k] || PLOT_KINDS.t).name.toLowerCase()})`); await LOG.flush(); lsSet('tl_alive', ''); try { localStorage.removeItem('tl_alive') } catch (_) { }
    location.reload();
  }
  go.addEventListener('click', async () => {
    haptic('light');
    if (GAME.nx) return move();
    if (taxDue()) { go.disabled = true; await payTax(); render(); return }
    if (done()) return spin();
    if (!canPay) return;
    go.disabled = true;
    try {
      const r = await fetch(PAY_API + '/api/invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: tg.initData, product: 'spin' }) }).then(r => r.json());
      if (!r.link) throw new Error(r.error || 'нет ссылки');
      tg.openInvoice(r.link, status => { if (status === 'paid') spin(); else { if (status === 'failed') toast('Оплата не прошла'); renderButton() } });
    } catch (e) { toast('Не получилось открыть оплату — попробуй позже'); renderButton() }
  });
  MAPR.render = render;
  mapbtn.addEventListener('click', () => { mapwrap.hidden = false; render(); mapclose.focus(); haptic('light') });
  mapclose.addEventListener('click', () => { if (spinning) return; mapwrap.hidden = true; mapbtn.focus(); haptic('light') });
}
Object.assign(window.__dbg, { GAME, saveGame, digAll: () => { for (let k = 0; k < 600 && cur() < DIG; k++) digCell(d.indexOf(cur())) } });
// для автопроверок (tests/): создать вещь, мешок, телефон, проверки переноски — игре это ничем не мешает
Object.assign(window.__dbg, { kitHit, crHit, saleItems, sellAll, SELL, inSale, shopHit, SALE, shopRender, CANNON, CR, crA, crLen, crEye, crLabel, crTurn, crAttach, crTakeHook, enterWinch, leaveWinch, crNear, THREE, pick, tap, TOASTS, act, LC, inHouse, saveHouse, houseItems, dragSolve, colById, freeId, ladCands, ladAhead, ladPlace, segOk, freeOk, placeFree, mountSeg, structCascade, structSupport, ladExt, ladWhere, ladFrom, tryLadder, LGH, ladRun, segHas, takeLadder, mountPanel, useRack, dropItem, ladOk, LADS, ladPlaceTap, mountLadder, SIDEPAN, PGH, PANELS, PAN, placePanel, takePanel, panTargets, panOk, panelAhead, KIT, chG, groundAt, ladCol, CUSTOM, SPOTS, code, LOOT_V, LOOTS, lootPick, removeTrash, makeTrash, TYPES, CATS, PRICE, BAG, BC, bagOpen, bagClose, floorY, ACT, holdFreeAt, upFreeAt, trashOverlap, openPhone, closePhone, PH, SMS });
Object.defineProperty(window.__dbg, 'tool', { get: () => tool, configurable: true });
Object.defineProperty(window.__dbg, 'VCAM', { get: () => VCAM });   // живая ссылка: Object.assign скопировал бы только текущее значение

/* ---------- заставка: убираем, когда мир собран — дом загружен, вещи перестали падать и катиться ----------
   не раньше BOOT_MIN (чтобы не мелькала) и не позже BOOT_MAX (что-то вечно качается — всё равно пускаем) */
const BOOT_MIN = 3000, BOOT_MIN_MOVE = 1500, BOOT_MAX = 12000;
Object.assign(BOOT, {
  t0: performance.now(),
  show(text) { const el = this.el; if (!el) return; document.getElementById('boott').textContent = text; this.bar.style.transition = 'none'; this.bar.style.width = '3%';
    el.hidden = false; void el.offsetWidth; this.bar.style.transition = ''; el.classList.remove('out'); this.step(25) },
  done() { if (!this.el || this.el.classList.contains('out')) return; this.step(100); this.left = performance.now();
    setTimeout(() => { this.el.classList.add('out'); setTimeout(() => { if (this.el.classList.contains('out')) this.el.hidden = true }, 500) }, 250) },
});
if (BOOT.el) {
  const move = !!BOOT.el.dataset.move, t0 = performance.now();
  const tick = () => {
    const t = performance.now(), live = trash.filter(x => x.active && x.body && !x.held), calm = live.filter(x => x.body.sleepState === CANNON.Body.SLEEPING || x.body.velocity.lengthSquared() < .004);
    const house = SAVE.loaded || t - t0 > 6000, frac = live.length ? calm.length / live.length : 1;
    BOOT.step(65 + 30 * Math.min(frac, (t - t0) / (move ? BOOT_MIN_MOVE : BOOT_MIN)) * (house ? 1 : .6));
    if (t > BOOT_MAX || (t > (move ? BOOT_MIN_MOVE : BOOT_MIN) && house && frac > .97)) { BOOT.done(); if (GAME.test) setTimeout(() => toast(`Проба участка${CUSTOM.name ? ' «' + CUSTOM.name + '»' : ''} — ничего не сохраняется`, 3), 600); LOG.add('boot', `заставка ${(t / 1000).toFixed(1)} с` + (t > BOOT_MAX ? ' (не дождались, пока всё уляжется)' : '')); return }
    setTimeout(tick, 150);
  };
  tick();
}

/* ---------- магазин за звёзды Telegram: налог на землю, удача на крутки, кирка 2×2 ----------
   налог на землю: раз в 30 дней от первого запуска у каждого игрока (GAME.tx.until — до какого момента оплачено).
   сумма растёт с номером участка, но медленно (корень) и с потолком. через 5 дней после начала периода — письмо налоговой;
   срок прошёл, а не оплачено — крутки участков под арестом (копать и переехать на уже выпавший участок можно).
   вне Телеграма оплатить нечем — там налога нет.
   удача: GAME.lk — сколько круток ещё с удачей; кирка 2×2: GAME.pk (навсегда, см. digHit в src/05_character.js).
   всё купленное и срок налога хранит сервер (server/worker.js): игра лишь спрашивает его (/api/me) и показывает.
   время — по часам сервера (SRV.off — на сколько они расходятся с телефоном). сервер не ответил — налога нет, удача не тратится,
   кирка — как была в прошлый раз */
const DAY = 864e5, TAX_PERIOD = 30 * DAY, TAX_SMS_AFTER = 5 * DAY;
const LUCK_SPINS = 3, LUCK_MUL = 1.5;
const PAY_ON = !!(tg && tg.initData && tg.openInvoice && tg.isVersionAtLeast && tg.isVersionAtLeast('6.1'));
const SHOP_TERMS = `1. Товары магазина — игровые: налог на землю продлевает право крутить участки на 30 дней, удача действует на указанное число круток, кирка 2×2 — навсегда.
2. Оплата — только звёздами Telegram, цена видна в окне оплаты до подтверждения.
3. Платёж прошёл по ошибке или товар не появился — напиши в течение 14 дней через /paysupport в боте, разберёмся или вернём звёзды.
4. Поддержка Telegram с покупками в этом боте не помогает — по оплате пиши через /paysupport.
5. Игра в разработке, возможны ошибки и изменения.`;
const SRV = { ok: false, off: 0, tax: 0 }, srvNow = () => Date.now() + SRV.off;
const taxAmount = () => SRV.tax || Math.min(49, Math.round(15 + 3 * Math.sqrt(GAME.pl.n)));   // считает сервер: 1 участок — 18 ⭐, 10 — 24, 100 — 45, потолок 49
function taxDue() { return PAY_ON && SRV.ok && srvNow() >= GAME.tx.until }
const srvApi = (path, body = {}) => fetch(PAY_API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: tg.initData, plot: GAME.pl.n, ...body }) }).then(r => r.json());
function srvApply(r) {
  if (!r || typeof r.taxUntil !== 'number') return false;
  SRV.ok = true; SRV.off = r.now - Date.now(); SRV.tax = r.tax; GAME.tx.until = r.taxUntil; GAME.lk = r.luck | 0; GAME.pk = r.pick ? 1 : 0;
  if (!document.getElementById('supwrap').hidden) SHOPUI.render(); if (!mapwrap.hidden && MAPR.render) MAPR.render(); SHOPUI.dot(); return true;
}
async function srvSync() { if (!PAY_ON) return false; try { return srvApply(await srvApi('/api/me')) } catch (e) { return false } }
async function takeLuck() {                                      // крутка с удачей: сервер списывает одну; не ответил — крутим без удачи
  if (!(PAY_ON && SRV.ok && GAME.lk > 0)) return false;
  try { const r = await srvApi('/api/luck'); srvApply(r); return !!r.ok } catch (e) { return false }
}
const taxDate = t => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
function plotOdds(lucky) {                                       // шансы редкостей в % — с удачей или без
  const w = PLOT_ODDS.map(([r, p]) => [r, p * (lucky ? LUCK_MUL ** RAR[r].tier : 1)]), s = w.reduce((a, [, p]) => a + p, 0);
  return w.map(([r, p]) => [r, p / s * 100]);
}
/* покупка: сервер выставляет счёт; после оплаты товар выдаёт сервер — ждём, пока он это подтвердит (got — «товар уже у игрока?») */
async function payStars(product, got, done) {
  if (!PAY_ON) { toast('Покупки — только в Телеграме'); return false }
  try {
    const r = await srvApi('/api/invoice', { product });
    if (!r.link) throw new Error(r.error || 'нет ссылки');
    const st = await new Promise(res => tg.openInvoice(r.link, res));
    if (st !== 'paid') { if (st === 'failed') toast('Оплата не прошла'); return false }
    haptic('medium'); toast('Оплата прошла — получаем покупку…', 2);
    for (let k = 0; k < 8; k++) { await new Promise(w => setTimeout(w, k ? 1500 : 600)); if (await srvSync() && got()) { done(); saveGame(true); LOG.add('buy', product); return true } }
    toast('Оплата прошла — покупка появится через минуту', 3); setTimeout(srvSync, 30000); return true;
  } catch (e) { toast('Не получилось открыть оплату — попробуй позже'); return false }
}
function taxLetter(text) { const tx = GAME.tx; tx.L.push([Date.now(), text]); if (tx.L.length > 8) tx.L.splice(0, tx.L.length - 8); tx.nw = true;
  SMS.badge(); SMS.buzz(); SMS.refresh(); toast('СМС от Налоговой службы…', 2) }
function payTax() {
  const amt = taxAmount(), u0 = GAME.tx.until;
  return payStars('tax', () => GAME.tx.until > u0, () => {
    taxLetter(`Налог на землю получен: ${amt} ⭐. Спасибо! Следующий платёж — до ${taxDate(GAME.tx.until)}.`); GAME.tx.nw = false; SMS.badge();
    toast('Налог оплачен — крутки снова доступны', 2); MAPR.render && MAPR.render() });
}
function taxTick() {                                             // письма налоговой: напоминание через 5 дней после начала периода и арест в срок
  if (!PAY_ON || !SRV.ok) return; const tx = GAME.tx, now = srvNow();
  if (now >= tx.until - TAX_PERIOD + TAX_SMS_AFTER && tx.w !== tx.until && now < tx.until) { tx.w = tx.until;
    taxLetter(`Уважаемый владелец участка №${GAME.pl.n}! Налог на землю — ${taxAmount()} ⭐, оплатить до ${taxDate(tx.until)}. Оплатить можно в магазине (⭐). Без оплаты участок будет арестован: новые участки крутить будет нельзя.`) }
  if (now >= tx.until && tx.o !== tx.until) { tx.o = tx.until;
    taxLetter(`Срок уплаты налога на землю истёк. Участок №${GAME.pl.n} под арестом: крутки новых участков закрыты до оплаты (${taxAmount()} ⭐, магазин ⭐). Копать можно.`) }
  SHOPUI.dot();
}
const SHOPUI = { render() { }, dot() { } };
{
  const btn = document.getElementById('supbtn'), wrap = document.getElementById('supwrap'), close = document.getElementById('supclose');
  const list = document.getElementById('supopts'), terms = document.getElementById('supterms');
  icon(XI, { k: '#10141f', x: '#e9f0ee' }, close); terms.textContent = SHOP_TERMS;
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e };
  const row = (name, sub, price, on, cls) => { const b = h('button', 'opt' + (cls ? ' ' + cls : '')); b.type = 'button'; const s = h('span'); s.append(h('span', '', name), h('small', '', sub)); b.append(s, h('b', '', price));
    if (on) b.addEventListener('click', async () => { list.querySelectorAll('.opt').forEach(o => o.disabled = true); await on(); SHOPUI.render() }); else b.disabled = true; list.append(b) };
  SHOPUI.render = () => {
    list.textContent = ''; const tx = GAME.tx, now = srvNow(), open = now >= tx.until - TAX_PERIOD + TAX_SMS_AFTER;
    if (!PAY_ON) row('Налог на землю', 'Платится раз в месяц — только в Телеграме', '—', null);
    else if (!SRV.ok) row('Налог на землю', 'Нет связи с сервером — попробуй позже', '…', null);
    else if (taxDue()) row('Налог на землю', 'Просрочен — крутки участков под арестом', taxAmount() + ' ⭐', payTax, 'due');
    else row('Налог на землю', open ? `Оплатить до ${taxDate(tx.until)}` : `Оплачен до ${taxDate(tx.until)}`, open ? taxAmount() + ' ⭐' : '✓', open ? payTax : null);
    row(`Удача на ${LUCK_SPINS} крутки`, `Синий и фиолетовый участки выпадают чаще` + (GAME.lk > 0 ? ` · осталось ${GAME.lk}` : ''), '59 ⭐',
      () => { const l0 = GAME.lk | 0; return payStars('luck3', () => GAME.lk > l0, () => { toast('🍀 Удача на ' + LUCK_SPINS + ' крутки', 2); MAPR.render && MAPR.render() }) });
    if (GAME.pk) row('Кирка 2×2', 'Куплена — один удар вскрывает квадрат 2×2', '✓', null);
    else row('Кирка 2×2', 'Навсегда: один удар вскрывает квадрат 2×2', '799 ⭐', () => payStars('pick22', () => GAME.pk, () => toast('Кирка 2×2 — твоя! Копай квадратами', 2)));
    SHOPUI.dot();
  };
  SHOPUI.dot = () => { let d = btn.querySelector('.due'); const due = taxDue(); if (due && !d) { d = h('i', 'due'); btn.append(d) } if (!due && d) d.remove() };
  if (PAY_ON) btn.hidden = false;
  btn.addEventListener('click', () => { SHOPUI.render(); wrap.hidden = false; close.focus(); haptic('light') });
  close.addEventListener('click', () => { wrap.hidden = true; btn.focus(); haptic('light') });
  wrap.addEventListener('click', e => { if (e.target === wrap) wrap.hidden = true });
  document.getElementById('suptermsbtn').addEventListener('click', () => { terms.hidden = !terms.hidden });
  srvSync().then(taxTick); setInterval(taxTick, 5000); setInterval(srvSync, 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) srvSync() });   // вернулся в игру — свериться с сервером
}
Object.assign(window.__dbg, { LOG, taxDue, taxAmount, plotOdds, taxTick, srvSync, SRV, SHOPUI, digHit, SMS, d });
