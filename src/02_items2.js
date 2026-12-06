/* ---------- мусор, часть 2: новые предметы ----------
   правило размеров: вещь должна читаться издалека (не тонкая, не мелкая), но рядом с Кирью (рост ~1,7) выглядеть правдоподобно —
   берём настоящий размер и укрупняем примерно в 1,2–1,4 раза. Низ модели — на y = 0, центр — над началом координат.
   Чтобы вещь попадалась в земле — строка в LOOTS (02_items.js), цена — в PRICE (05_character.js) */
Object.assign(CATS, {
  stroy: 'Стройматериалы',    // доски, бруски, кирпичи
  odezhda: 'Одежда и обувь',  // тапки, сапоги
  iskop: 'Ископаемые',        // уголь, золото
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
});
