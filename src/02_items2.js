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
});
/* укрупнить вещь целиком (модель и физику) — когда в игре она оказалась мелковата. Физика — только из коробок (CBOX) */
function grow(type, k) {
  const T = TYPES[type], b = T.build, sh = T.shapes;
  T.build = g => { const s = new THREE.Group(); s.scale.setScalar(k); g.add(s); b(s) };
  T.shapes = () => sh().map(([s, o, q]) => [CBOX(s.halfExtents.x * 2 * k, s.halfExtents.y * 2 * k, s.halfExtents.z * 2 * k), o.map(v => v * k), q]);
}
grow('cushion', 1.3);                                          // 55 см и толще
grow('cleaver', 1.45);                                         // лезвие ~38 см
