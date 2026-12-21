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
