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
