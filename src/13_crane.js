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
