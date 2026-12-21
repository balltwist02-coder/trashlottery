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
