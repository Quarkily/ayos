(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => new Intl.NumberFormat('uk-UA').format(Number(n) || 0) + ' ₴';
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }
};
const PAL = [
  { bg: '#FF3D81', sole: '#FFFFFF', upper: '#0B0B0B' },
  { bg: '#CFFF2E', sole: '#0B0B0B', upper: '#FFFFFF' },
  { bg: '#2B3BFF', sole: '#CFFF2E', upper: '#FFFFFF' },
  { bg: '#F4F4F0', sole: '#0B0B0B', upper: '#FF3D81' }
];
const GENDER = { women: 'Жіноче', men: 'Чоловіче', unisex: 'Унісекс' };
const TYPE = { stock: 'Сток', second: 'Секонд' };
const state = { products: [], config: {}, cart: store.get('para-cart', []) };

const palOf = p => {
  if (Number.isInteger(p.palette) && PAL[p.palette]) return PAL[p.palette];
  let h = 0; for (const ch of String(p.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PAL[h % PAL.length];
};
const sneaker = pal => `<svg viewBox="0 0 400 220" aria-hidden="true">
<path d="M18 160 H382 Q392 160 390 174 Q386 192 366 192 H40 Q18 192 18 172 Z" fill="${pal.sole}"/>
<path d="M28 160 C26 120 36 84 66 74 L118 66 C140 84 168 100 204 104 C246 108 296 116 338 134 C368 146 384 150 384 160 Z" fill="${pal.upper}"/>
<path d="M60 132 C140 142 230 132 300 142" stroke="#0B0B0B" stroke-width="8" fill="none" stroke-linecap="round"/>
<path d="M150 86 l22 -14 M170 96 l22 -14 M192 104 l20 -12" stroke="#0B0B0B" stroke-width="5" stroke-linecap="round"/></svg>`;
const hasImg = p => Array.isArray(p.images) && p.images.length > 0;
const cover = p => hasImg(p) ? `<img src="${esc(p.images[0])}" alt="${esc(p.name)}" loading="lazy">` : sneaker(palOf(p));
const coverBg = p => hasImg(p) ? '#fff' : palOf(p).bg;
const byNew = (a, b) => (a.sold - b.sold) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
const sizesText = p => (p.sizes || []).join(', ');

function cardHTML(p) {
  const meta = [p.brand, p.sizes?.length ? 'Розмір ' + sizesText(p) : ''].filter(Boolean).join(' · ');
  return `<div data-reveal><a class="card ${p.sold ? 'is-sold' : ''}" href="product.html?id=${encodeURIComponent(p.id)}">
<div class="card__img" style="background:${coverBg(p)}">${cover(p)}<span class="tag">${TYPE[p.type] || 'Сток'}</span>${p.sold ? '<span class="tag tag--sold">Продано</span>' : ''}</div>
<div class="card__body"><div><div class="card__name">${esc(p.name)}</div><div class="card__meta">${esc(meta)}</div></div><div class="price">${fmt(p.price)}</div></div></a></div>`;
}

function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- data ---------- */
async function load() {
  const v = Date.now();
  try {
    const [p, c] = await Promise.all([
      fetch('products.json?v=' + v).then(r => r.json()),
      fetch('config.json?v=' + v).then(r => r.json())
    ]);
    state.products = (p.products || []).map(x => ({ ...x, sold: !!x.sold }));
    state.config = c || {};
  } catch (e) {
    console.error(e);
    state.config = {};
  }
}

/* ---------- chrome (header, footer, cart) ---------- */
function mountChrome() {
  const c = state.config, name = esc(c.shopName || 'ПАРА');
  const tick = ['Сток', 'Секонд', 'Нова пошта по Україні', 'Огляд перед оплатою'].map(t => `<span>${t} ✦</span>`).join('');
  $('#chrome-top').innerHTML = `<div class="ticker" aria-hidden="true"><div class="ticker__track">${tick.repeat(6)}</div></div>
<header class="hdr" id="hdr"><a class="logo" href="index.html">${name}</a>
<div class="nav"><nav class="nav__links" id="nav-links" aria-label="Меню">
<a href="catalog.html?type=stock">Сток</a><a href="catalog.html?type=second">Секонд</a><a href="catalog.html?gender=women">Жінкам</a><a href="catalog.html?gender=men">Чоловікам</a></nav>
<button class="pill cart-btn" id="cart-open" type="button">Кошик · <b id="cart-count">0</b></button>
<button class="burger" id="burger" type="button" aria-expanded="false" aria-controls="nav-links">Меню</button></div></header>`;
  const tg = c.telegram ? `<a href="https://t.me/${esc(c.telegram)}" target="_blank" rel="noopener">Telegram</a>` : '';
  const ig = c.instagram ? `<a href="https://instagram.com/${esc(c.instagram)}" target="_blank" rel="noopener">Instagram</a>` : '';
  $('#chrome-bottom').innerHTML = `<footer class="ftr"><div class="disp ftr__logo">${name}</div><div class="ftr__cols">
<div><a href="catalog.html">Каталог</a><a href="catalog.html?type=stock">Сток</a><a href="catalog.html?type=second">Секонд</a></div>
<div>${tg}${ig}<span>${esc(c.phone || '')}</span></div></div></footer>
<div class="ov" id="ov"></div>
<aside class="drawer" id="drawer" aria-label="Кошик" aria-hidden="true">
<div class="drawer__head"><h2 class="disp">Кошик</h2><button type="button" id="cart-close">Закрити</button></div>
<div class="drawer__body" id="cart-items"></div>
<form id="cart-form" novalidate>
<div class="total"><span>Разом</span><span id="cart-total">0 ₴</span></div>
<input name="name" placeholder="Ваше імʼя" autocomplete="name" aria-label="Ваше імʼя">
<input name="phone" placeholder="Телефон" autocomplete="tel" inputmode="tel" aria-label="Телефон">
<input name="np" placeholder="Місто та відділення Нової пошти" aria-label="Місто та відділення Нової пошти">
<p class="err" id="cart-err" role="alert"></p>
<button class="btn btn--block" type="submit">Оформити в Telegram</button>
<p class="small">${esc(c.delivery || '')}</p></form></aside>`;

  $('#burger').addEventListener('click', e => {
    const open = $('#nav-links').classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', open);
  });
  $('#cart-open').addEventListener('click', openCart);
  $('#cart-close').addEventListener('click', closeCart);
  $('#ov').addEventListener('click', closeCart);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeCart(); });
  $('#cart-form').addEventListener('submit', checkout);
  renderCart();
}

/* ---------- cart ---------- */
const findP = id => state.products.find(p => p.id === id);
function cartItems() {
  const list = state.cart.map((it, i) => ({ ...it, i, p: findP(it.id) })).filter(x => x.p && !x.p.sold);
  return list;
}
function saveCart() { store.set('para-cart', state.cart); renderCart(); }
function addToCart(id, size) {
  if (state.cart.some(x => x.id === id && x.size === size)) { toast('Ця пара вже в кошику'); openCart(); return; }
  state.cart.push({ id, size }); saveCart(); openCart();
}
function renderCart() {
  const items = cartItems();
  state.cart = items.map(({ id, size }) => ({ id, size }));
  store.set('para-cart', state.cart);
  const cnt = $('#cart-count'); if (cnt) cnt.textContent = items.length;
  const box = $('#cart-items'); if (!box) return;
  const sum = items.reduce((s, x) => s + Number(x.p.price || 0), 0);
  $('#cart-total').textContent = fmt(sum);
  $('#cart-form').style.display = items.length ? '' : 'none';
  box.innerHTML = items.length ? items.map((x, idx) => `<div class="ci">
<div class="ci__img" style="background:${coverBg(x.p)}">${cover(x.p)}</div>
<div class="ci__info"><div class="ci__name">${esc(x.p.name)}</div><div class="small">${x.size ? 'Розмір ' + esc(x.size) + ' · ' : ''}${fmt(x.p.price)}</div>
<button type="button" data-rm="${idx}">Прибрати</button></div></div>`).join('')
    : '<p class="empty" style="padding:40px 0">Кошик порожній</p>';
  $$('[data-rm]', box).forEach(b => b.addEventListener('click', () => { state.cart.splice(Number(b.dataset.rm), 1); saveCart(); }));
}
function openCart() { $('#drawer').classList.add('open'); $('#ov').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false'); }
function closeCart() { const d = $('#drawer'); if (!d) return; d.classList.remove('open'); $('#ov').classList.remove('open'); d.setAttribute('aria-hidden', 'true'); }
function checkout(e) {
  e.preventDefault();
  const f = e.currentTarget, v = n => f.elements[n].value.trim(), err = $('#cart-err');
  if (!v('name') || !v('phone') || !v('np')) { err.textContent = 'Заповніть імʼя, телефон і відділення'; return; }
  err.textContent = '';
  const items = cartItems();
  if (!items.length) return;
  const sum = items.reduce((s, x) => s + Number(x.p.price || 0), 0);
  const base = location.href.replace(/[^/]*([?#].*)?$/, '');
  const lines = items.map((x, i) => `${i + 1}. ${x.p.name}${x.size ? ' (розмір ' + x.size + ')' : ''} — ${fmt(x.p.price)}\n${base}product.html?id=${encodeURIComponent(x.p.id)}`);
  const text = `Нове замовлення\n\n${lines.join('\n')}\n\nРазом: ${fmt(sum)}\n\nІмʼя: ${v('name')}\nТелефон: ${v('phone')}\nНова пошта: ${v('np')}`;
  const tg = (state.config.telegram || '').replace(/^@/, '');
  try { navigator.clipboard?.writeText(text).catch(() => {}); } catch { /* ignore */ }
  if (tg) { window.open(`https://t.me/${encodeURIComponent(tg)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); toast('Відкриваємо Telegram. Текст замовлення скопійовано'); }
  else toast('Текст замовлення скопійовано. Вкажіть Telegram у налаштуваннях адмінки');
}

/* ---------- motion ---------- */
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let io;
function splitWords(el) {
  let n = 0;
  const walk = node => {
    Array.from(node.childNodes).forEach(ch => {
      if (ch.nodeType === 3) {
        const frag = document.createDocumentFragment();
        ch.textContent.split(/(\s+)/).forEach(part => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
          const w = document.createElement('span'); w.className = 'w';
          const i = document.createElement('i'); i.textContent = part; i.style.setProperty('--d', (n++ * 0.09) + 's');
          w.appendChild(i); frag.appendChild(w);
        });
        ch.replaceWith(frag);
      } else if (ch.nodeType === 1 && ch.tagName !== 'BR') walk(ch);
    });
  };
  walk(el);
}
function observe(root = document) {
  $$('[data-split]:not([data-done])', root).forEach(el => { el.dataset.done = '1'; splitWords(el); });
  $$('[data-stagger]:not([data-done])', root).forEach(el => {
    el.dataset.done = '1';
    Array.from(el.children).forEach((c, i) => c.style.setProperty('--d', Math.min(i, 8) * 0.09 + 's'));
  });
  if (!io) return;
  $$('[data-reveal],[data-split]', root).forEach(el => { if (!el.classList.contains('is-in')) io.observe(el); });
}
function initMotion() {
  if (reduce || !('IntersectionObserver' in window)) {
    $$('[data-split]').forEach(el => splitWords(el));
    $$('[data-reveal],[data-split]').forEach(el => el.classList.add('is-in'));
    return;
  }
  io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { threshold: .12, rootMargin: '0px 0px -6% 0px' });
  observe();

  const hdr = $('#hdr'), bar = $('#progress');
  let lastY = scrollY, tick = false;
  const frame = () => {
    tick = false;
    const y = scrollY, vh = innerHeight;
    bar.style.width = (y / Math.max(1, document.documentElement.scrollHeight - vh) * 100) + '%';
    if (hdr) hdr.classList.toggle('is-hidden', y > lastY && y > 240 && !$('#nav-links').classList.contains('open'));
    lastY = y;
    $$('[data-speed],[data-xspeed]').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return;
      const off = r.top + r.height / 2 - vh / 2;
      if (el.dataset.speed) el.style.setProperty('--py', (-off * parseFloat(el.dataset.speed)).toFixed(1) + 'px');
      if (el.dataset.xspeed) el.style.setProperty('--px', (off * parseFloat(el.dataset.xspeed)).toFixed(1) + 'px');
      if (el.dataset.spin) el.style.setProperty('--rot', ((parseFloat(el.dataset.rot) || 0) + y * parseFloat(el.dataset.spin)).toFixed(1) + 'deg');
    });
  };
  addEventListener('scroll', () => { if (!tick) { tick = true; requestAnimationFrame(frame); } }, { passive: true });
  addEventListener('resize', frame);
  frame();
}

/* ---------- pages ---------- */
function pageHome() {
  const list = state.products.slice().sort(byNew).slice(0, 4);
  const g = $('#new-grid');
  g.innerHTML = list.length ? list.map(cardHTML).join('') : '<p class="empty">Скоро тут зʼявляться нові пари</p>';
  g.setAttribute('data-stagger', '');
}
function pageCatalog() {
  const q = new URLSearchParams(location.search);
  const f = { type: $('#f-type'), gender: $('#f-gender'), cat: $('#f-cat'), size: $('#f-size'), sort: $('#f-sort'), q: $('#f-q') };
  const cats = [...new Set(state.products.map(p => p.category).filter(Boolean))].sort();
  f.cat.innerHTML += cats.map(c => `<option>${esc(c)}</option>`).join('');
  const sizes = [...new Set(state.products.flatMap(p => p.sizes || []))].sort((a, b) => parseFloat(a) - parseFloat(b));
  f.size.innerHTML += sizes.map(s => `<option>${esc(s)}</option>`).join('');
  ['type', 'gender', 'cat', 'size', 'q'].forEach(k => { if (q.get(k)) f[k].value = q.get(k); });
  const render = () => {
    const term = f.q.value.trim().toLowerCase();
    let list = state.products.filter(p =>
      (!f.type.value || p.type === f.type.value) &&
      (!f.gender.value || p.gender === f.gender.value || p.gender === 'unisex') &&
      (!f.cat.value || p.category === f.cat.value) &&
      (!f.size.value || (p.sizes || []).includes(f.size.value)) &&
      (!term || (p.name + ' ' + (p.brand || '')).toLowerCase().includes(term)));
    const s = f.sort.value;
    list.sort((a, b) => (a.sold - b.sold) || (s === 'cheap' ? a.price - b.price : s === 'exp' ? b.price - a.price : String(b.createdAt || '').localeCompare(String(a.createdAt || ''))));
    $('#count').textContent = list.length ? `Знайдено: ${list.length}` : '';
    const g = $('#grid');
    g.innerHTML = list.length ? list.map(cardHTML).join('') : '<p class="empty" style="grid-column:1/-1">Нічого не знайшли. Спробуйте змінити фільтри</p>';
    observe(g);
    const sp = new URLSearchParams();
    ['type', 'gender', 'cat', 'size', 'q'].forEach(k => f[k].value && sp.set(k, f[k].value));
    history.replaceState(null, '', sp.toString() ? '?' + sp : location.pathname);
  };
  Object.values(f).forEach(el => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', render));
  render();
}
function pageProduct() {
  const id = new URLSearchParams(location.search).get('id');
  const p = findP(id), root = $('#pdp');
  if (!p) { root.innerHTML = '<p class="empty" style="width:100%">Товар не знайдено. <a class="more" href="catalog.html">До каталогу</a></p>'; return; }
  document.title = `${p.name} — ${state.config.shopName || 'ПАРА'}`;
  const imgs = hasImg(p) ? p.images : [];
  const cond = p.type === 'second' ? (p.condition ? `Стан ${p.condition}/10` : 'Секонд') : 'Нові, у коробці';
  const facts = [cond, p.brand, GENDER[p.gender], p.category].filter(Boolean).map(t => `<span class="fact">${esc(t)}</span>`).join('');
  const sizes = p.sizes || [];
  root.innerHTML = `<div class="pdp__gal" data-reveal="left"><div class="pdp__main" id="pdp-main" style="background:${coverBg(p)}">${cover(p)}</div>
${imgs.length > 1 ? `<div class="pdp__thumbs">${imgs.map((s, i) => `<button type="button" class="${i ? '' : 'on'}" data-i="${i}" aria-label="Фото ${i + 1}"><img src="${esc(s)}" alt=""></button>`).join('')}</div>` : ''}</div>
<div class="pdp__info" data-reveal="right"><div class="crumbs"><a href="catalog.html">Каталог</a> / ${TYPE[p.type] || ''}</div>
<h1 class="disp">${esc(p.name)}</h1><div class="facts">${facts}</div>
<div class="pdp__price">${fmt(p.price)}</div>
${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
${sizes.length ? `<div><div class="small" style="margin-bottom:8px">Розмір (EU)</div><div class="sizes" id="sizes">${sizes.map(s => `<button type="button" class="sz${sizes.length === 1 ? ' on' : ''}" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>` : ''}
<p class="err" id="pdp-err" role="alert"></p>
${p.sold ? '<span class="btn btn--dark" style="pointer-events:none">Продано</span>' : '<button class="btn" id="add" type="button">Додати в кошик</button>'}
<p class="small">${esc(state.config.delivery || '')}</p></div>`;
  let size = sizes.length === 1 ? sizes[0] : '';
  $$('.sz', root).forEach(b => b.addEventListener('click', () => { size = b.dataset.s; $$('.sz', root).forEach(x => x.classList.toggle('on', x === b)); $('#pdp-err').textContent = ''; }));
  $$('.pdp__thumbs button', root).forEach(b => b.addEventListener('click', () => {
    $('#pdp-main').innerHTML = `<img src="${esc(imgs[b.dataset.i])}" alt="${esc(p.name)}">`;
    $$('.pdp__thumbs button', root).forEach(x => x.classList.toggle('on', x === b));
  }));
  const add = $('#add');
  if (add) add.addEventListener('click', () => { if (sizes.length && !size) { $('#pdp-err').textContent = 'Оберіть розмір'; return; } addToCart(p.id, size); });
  const rel = state.products.filter(x => x.id !== p.id && !x.sold && x.type === p.type).slice(0, 4);
  $('#related').innerHTML = rel.map(cardHTML).join('');
  $('#related-sec').style.display = rel.length ? '' : 'none';
  observe();
}

/* ---------- init ---------- */
(async () => {
  await load();
  mountChrome();
  const page = document.body.dataset.page || $('[data-page]')?.dataset.page;
  if (page === 'home') pageHome();
  if (page === 'catalog') pageCatalog();
  if (page === 'product') pageProduct();
  initMotion();
})();
})();
