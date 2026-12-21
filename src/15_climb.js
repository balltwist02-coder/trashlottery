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
