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
