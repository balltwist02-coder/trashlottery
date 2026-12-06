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
