(() => {
'use strict';

/* ---------- utils ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => new Intl.NumberFormat('uk-UA').format(Number(n) || 0) + ' ₴';
const app = $('#app');
const VAULT = 'para-admin-vault', REPO = 'para-admin-repo';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } }
};
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), bad ? 5000 : 2600);
}
const toB64 = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const fromB64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
const utf8b64 = text => toB64(new TextEncoder().encode(text));
const b64utf8 = b64 => new TextDecoder().decode(fromB64(b64.replace(/\s/g, '')));

/* ---------- vault: password encrypts the GitHub token on this device ---------- */
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function createVault(pass, token) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  store.set(VAULT, { salt: toB64(salt), iv: toB64(iv), data: toB64(data) });
}
async function openVault(pass) {
  const v = store.get(VAULT);
  const key = await deriveKey(pass, fromB64(v.salt));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(v.iv) }, key, fromB64(v.data));
  return new TextDecoder().decode(plain);
}

/* ---------- GitHub API ---------- */
let token = null, repo = store.get(REPO) || guessRepo();
function guessRepo() {
  const host = location.hostname, parts = location.pathname.split('/').filter(Boolean);
  if (host.endsWith('.github.io')) return { owner: host.split('.')[0], repo: parts[0] || host, branch: 'main' };
  return { owner: '', repo: '', branch: 'main' };
}
async function gh(path, opts = {}) {
  const res = await fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}${path}`, {
    ...opts,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) }
  });
  if (res.status === 401) throw new Error('GitHub не прийняв токен (401). Перевірте токен у налаштуваннях доступу.');
  if (res.status === 403) throw new Error('Немає прав (403). Токену потрібен доступ Contents: Read and write до цього репозиторію.');
  return res;
}
async function getFile(path) {
  const res = await gh(`/contents/${path}?ref=${encodeURIComponent(repo.branch)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Не вдалося прочитати ' + path + ' (' + res.status + ')');
  const j = await res.json();
  return { sha: j.sha, text: b64utf8(j.content) };
}
async function putFile(path, b64, message, sha) {
  const body = { message, content: b64, branch: repo.branch };
  if (sha) body.sha = sha;
  const res = await gh('/contents/' + path, { method: 'PUT', body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) { const e = new Error('conflict'); e.conflict = true; throw e; }
  if (!res.ok) throw new Error('Не вдалося зберегти ' + path + ' (' + res.status + ')');
  return res.json();
}
async function saveJSON(path, obj, message) {
  const b64 = utf8b64(JSON.stringify(obj, null, 2) + '\n');
  for (let attempt = 0; attempt < 2; attempt++) {
    const cur = await getFile(path);
    try { return await putFile(path, b64, message, cur?.sha); }
    catch (e) { if (!e.conflict || attempt) throw e; }
  }
}
async function deleteFile(path) {
  try {
    const cur = await getFile(path); if (!cur) return;
    await gh('/contents/' + path, { method: 'DELETE', body: JSON.stringify({ message: 'Видалено фото ' + path, sha: cur.sha, branch: repo.branch }) });
  } catch { /* ignore */ }
}

/* ---------- images ---------- */
function resizeImage(file, max = 1400) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(async b => { URL.revokeObjectURL(url); b ? resolve({ blob: b, b64: toB64(await b.arrayBuffer()) }) : reject(new Error('Не вдалося обробити фото')); }, 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Це не схоже на зображення: ' + file.name)); };
    img.src = url;
  });
}

/* ---------- state ---------- */
let products = [], config = {}, tab = 'products', q = '';
const CATS = ['Кросівки', 'Кеди', 'Черевики', 'Туфлі', 'Лофери', 'Сандалі', 'Чоботи', 'Інше'];
const slug = s => s.toLowerCase().replace(/[^a-z0-9а-яіїєґ]+/gi, '-').replace(/^-|-$/g, '').slice(0, 30);
const busy = on => $$('button').forEach(b => { if (on) { b.dataset.was = b.disabled ? '1' : ''; b.disabled = true; } else b.disabled = b.dataset.was === '1'; });

/* ---------- screens ---------- */
function screenAuth() {
  const has = !!store.get(VAULT);
  if (!has) {
    app.innerHTML = `<div class="box"><h1>Перший запуск</h1>
<p class="small">Токен GitHub і пароль потрібні один раз. Пароль шифрує токен у цьому браузері, далі входите лише з паролем. Інструкція в README.</p>
<form id="f" novalidate>
<div class="row"><div class="fld"><label for="o">Власник (GitHub)</label><input id="o" value="${esc(repo.owner)}" autocomplete="off"></div>
<div class="fld"><label for="r">Репозиторій</label><input id="r" value="${esc(repo.repo)}" autocomplete="off"></div></div>
<div class="fld"><label for="b">Гілка</label><input id="b" value="${esc(repo.branch)}"></div>
<div class="fld"><label for="t">Токен GitHub (fine-grained)</label><input id="t" type="password" autocomplete="off"></div>
<div class="fld"><label for="p">Придумайте пароль адмінки</label><input id="p" type="password" autocomplete="new-password"></div>
<div class="fld"><label for="p2">Пароль ще раз</label><input id="p2" type="password" autocomplete="new-password"></div>
<p class="err" id="err" role="alert"></p>
<button class="btn" type="submit">Зберегти й увійти</button></form></div>`;
    $('#f').addEventListener('submit', async e => {
      e.preventDefault();
      const v = id => $('#' + id).value.trim(), err = $('#err');
      if (!v('o') || !v('r') || !v('b') || !v('t')) { err.textContent = 'Заповніть усі поля'; return; }
      if (v('p').length < 8) { err.textContent = 'Пароль має містити щонайменше 8 символів'; return; }
      if (v('p') !== v('p2')) { err.textContent = 'Паролі не збігаються'; return; }
      repo = { owner: v('o'), repo: v('r'), branch: v('b') }; token = v('t');
      err.textContent = 'Перевіряємо доступ…';
      try {
        const res = await gh(''); if (!res.ok) throw new Error('Репозиторій не знайдено або немає доступу (' + res.status + ')');
        await createVault(v('p'), token); store.set(REPO, repo);
        await enter();
      } catch (ex) { token = null; err.textContent = ex.message; }
    });
  } else {
    app.innerHTML = `<div class="box"><h1>Вхід</h1><p class="small">${esc(repo.owner)}/${esc(repo.repo)}</p>
<form id="f"><div class="fld"><label for="p">Пароль</label><input id="p" type="password" autocomplete="current-password" autofocus></div>
<p class="err" id="err" role="alert"></p><button class="btn" type="submit">Увійти</button></form>
<p class="small" style="margin-top:18px"><button class="link" id="reset" type="button">Забув пароль / змінити токен</button></p></div>`;
    $('#f').addEventListener('submit', async e => {
      e.preventDefault(); const err = $('#err'); err.textContent = '';
      try { token = await openVault($('#p').value); } catch { err.textContent = 'Невірний пароль'; return; }
      await enter();
    });
    $('#reset').addEventListener('click', () => {
      if (confirm('Видалити збережений токен і пароль з цього браузера? Сайт і товари не зміняться.')) { store.del(VAULT); screenAuth(); }
    });
  }
}

async function enter() {
  app.innerHTML = '<div class="box"><h1>Завантажуємо…</h1></div>';
  try {
    const [p, c] = await Promise.all([getFile('products.json'), getFile('config.json')]);
    products = p ? (JSON.parse(p.text).products || []) : [];
    config = c ? JSON.parse(c.text) : {};
    screenMain();
  } catch (e) {
    token = null; app.innerHTML = `<div class="box"><h1>Помилка</h1><p class="err">${esc(e.message)}</p><button class="btn" id="back">Назад</button></div>`;
    $('#back').addEventListener('click', screenAuth);
  }
}

function screenMain() {
  app.innerHTML = `<div class="top"><h1>${esc(config.shopName || 'ПАРА')} · адмінка</h1><nav>
<button class="tab ${tab === 'products' ? 'on' : ''}" data-tab="products">Товари</button>
<button class="tab ${tab === 'settings' ? 'on' : ''}" data-tab="settings">Налаштування</button>
<button class="tab" id="out">Вийти</button></nav></div><div class="wrap" id="body"></div>`;
  $$('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; screenMain(); }));
  $('#out').addEventListener('click', () => { token = null; products = []; screenAuth(); });
  tab === 'products' ? viewProducts() : viewSettings();
}

function viewProducts() {
  const body = $('#body');
  body.innerHTML = `<div class="bar"><input id="q" type="search" placeholder="Пошук за назвою" aria-label="Пошук" value="${esc(q)}"><button class="btn" id="add">+ Додати товар</button></div>
<p class="small">Усього: ${products.length}. Після збереження сайт оновиться приблизно за 1 хвилину.</p><div class="list" id="list"></div>`;
  const draw = () => {
    const term = q.trim().toLowerCase();
    const list = products.filter(p => !term || (p.name + ' ' + (p.brand || '')).toLowerCase().includes(term));
    $('#list').innerHTML = list.length ? list.map(p => `<div class="item"><div class="item__img">${p.images?.[0] ? `<img src="${esc(p.images[0])}" alt="">` : 'без фото'}</div>
<div class="item__info"><div class="item__name">${esc(p.name)}</div>
<div><span class="badge ${p.type === 'second' ? 'badge--2' : ''}">${p.type === 'second' ? 'Секонд' : 'Сток'}</span>${p.sold ? '<span class="badge badge--off">Продано</span>' : ''}<span class="small">${esc((p.sizes || []).join(', '))} · ${fmt(p.price)}</span></div></div>
<div class="item__act"><button class="btn btn--sm" data-edit="${esc(p.id)}">Змінити</button><button class="btn btn--sm btn--pink" data-del="${esc(p.id)}">Видалити</button></div></div>`).join('')
      : '<p class="small">Нічого немає. Натисніть «Додати товар».</p>';
    $$('[data-edit]').forEach(b => b.addEventListener('click', () => openForm(products.find(p => p.id === b.dataset.edit))));
    $$('[data-del]').forEach(b => b.addEventListener('click', () => removeProduct(b.dataset.del)));
  };
  draw();
  $('#q').addEventListener('input', e => { q = e.target.value; draw(); });
  $('#add').addEventListener('click', () => openForm(null));
}

async function removeProduct(id) {
  const p = products.find(x => x.id === id);
  if (!p || !confirm(`Видалити «${p.name}»? Дію не можна скасувати.`)) return;
  busy(true);
  try {
    const next = products.filter(x => x.id !== id);
    await saveJSON('products.json', { products: next }, 'Видалено товар: ' + p.name);
    for (const img of p.images || []) await deleteFile(img);
    products = next; toast('Товар видалено'); viewProducts();
  } catch (e) { toast(e.message, true); }
  busy(false);
}

function openForm(p) {
  const isNew = !p;
  const d = p ? JSON.parse(JSON.stringify(p)) : { id: '', name: '', brand: '', type: 'stock', gender: 'unisex', category: 'Кросівки', sizes: [], price: '', condition: null, description: '', images: [], palette: 0, sold: false };
  let photos = (d.images || []).map(path => ({ path, url: path })); // existing: {path,url}; new: {file,url,b64}
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="modal__in" role="dialog" aria-modal="true" aria-label="Товар"><h2>${isNew ? 'Новий товар' : 'Змінити товар'}</h2><form id="pf" novalidate>
<div class="fld"><label for="n">Назва *</label><input id="n" value="${esc(d.name)}"></div>
<div class="row"><div class="fld"><label for="br">Бренд</label><input id="br" value="${esc(d.brand)}"></div>
<div class="fld"><label for="ty">Тип *</label><select id="ty"><option value="stock">Сток (нове)</option><option value="second">Секонд</option></select></div></div>
<div class="row"><div class="fld"><label for="ge">Для кого</label><select id="ge"><option value="women">Жіноче</option><option value="men">Чоловіче</option><option value="unisex">Унісекс</option></select></div>
<div class="fld"><label for="ca">Категорія</label><select id="ca">${CATS.map(c => `<option>${c}</option>`).join('')}</select></div></div>
<div class="row"><div class="fld"><label for="sz">Розміри через кому *</label><input id="sz" placeholder="41, 42" value="${esc((d.sizes || []).join(', '))}"></div>
<div class="fld"><label for="pr">Ціна, ₴ *</label><input id="pr" type="number" min="0" inputmode="numeric" value="${esc(d.price)}"></div></div>
<div class="fld" id="cw"><label for="co">Стан (для секонду)</label><select id="co">${[10, 9, 8, 7].map(n => `<option value="${n}">${n}/10</option>`).join('')}</select></div>
<div class="fld"><label for="de">Опис</label><textarea id="de">${esc(d.description)}</textarea></div>
<div class="fld"><label>Фото (перше буде головним)</label><div class="photos" id="photos"></div>
<input id="fi" type="file" accept="image/*" multiple><span class="small">Фото автоматично стискаються до 1400 пікселів.</span></div>
<div class="fld"><label for="pa">Колір заглушки (якщо немає фото)</label><select id="pa"><option value="0">Рожевий</option><option value="1">Лайм</option><option value="2">Синій</option><option value="3">Світлий</option></select></div>
<label class="chk"><input type="checkbox" id="so"> Продано</label>
<p class="err" id="err" role="alert"></p>
<div class="actions"><button class="btn" type="submit">Зберегти</button><button class="btn btn--dark" type="button" id="cx">Скасувати</button></div></form></div>`;
  document.body.appendChild(m);
  $('#ty', m).value = d.type; $('#ge', m).value = d.gender || 'unisex'; $('#ca', m).value = CATS.includes(d.category) ? d.category : 'Кросівки';
  $('#co', m).value = d.condition || 9; $('#pa', m).value = d.palette ?? 0; $('#so', m).checked = !!d.sold;
  const syncCond = () => { $('#cw', m).style.display = $('#ty', m).value === 'second' ? '' : 'none'; };
  $('#ty', m).addEventListener('change', syncCond); syncCond();
  const drawPhotos = () => {
    $('#photos', m).innerHTML = photos.map((ph, i) => `<div class="ph">${i === 0 ? '<b>головне</b>' : ''}<img src="${esc(ph.url)}" alt=""><div>${i ? `<button type="button" data-first="${i}">в початок</button>` : '<span></span>'}<button type="button" data-rm="${i}">×</button></div></div>`).join('');
    $$('[data-first]', m).forEach(b => b.addEventListener('click', () => { const [x] = photos.splice(+b.dataset.first, 1); photos.unshift(x); drawPhotos(); }));
    $$('[data-rm]', m).forEach(b => b.addEventListener('click', () => { photos.splice(+b.dataset.rm, 1); drawPhotos(); }));
  };
  drawPhotos();
  $('#fi', m).addEventListener('change', async e => {
    const err = $('#err', m); err.textContent = '';
    for (const f of e.target.files) {
      try { const r = await resizeImage(f); photos.push({ file: f, b64: r.b64, url: URL.createObjectURL(r.blob) }); }
      catch (ex) { err.textContent = ex.message; }
    }
    e.target.value = ''; drawPhotos();
  });
  const close = () => m.remove();
  $('#cx', m).addEventListener('click', close);
  m.addEventListener('mousedown', e => { if (e.target === m) close(); });
  $('#pf', m).addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('#err', m), v = id => $('#' + id, m).value.trim();
    const sizes = v('sz').split(',').map(s => s.trim()).filter(Boolean);
    if (!v('n')) { err.textContent = 'Вкажіть назву'; return; }
    if (!sizes.length) { err.textContent = 'Вкажіть хоча б один розмір'; return; }
    if (!(Number(v('pr')) >= 0) || v('pr') === '') { err.textContent = 'Вкажіть ціну'; return; }
    busy(true); err.textContent = 'Зберігаємо…';
    try {
      const stamp = Date.now(), images = [];
      let n = 0;
      for (const ph of photos) {
        if (ph.path) { images.push(ph.path); continue; }
        const path = `images/p-${stamp}-${n++}.jpg`;
        await putFile(path, ph.b64, 'Фото товару: ' + v('n'));
        images.push(path);
      }
      const removed = (d.images || []).filter(x => !images.includes(x));
      const item = {
        id: d.id || `${slug(v('n')) || 'item'}-${stamp.toString(36)}`, name: v('n'), brand: v('br'), type: v('ty'), gender: v('ge'), category: v('ca'),
        sizes, price: Number(v('pr')), condition: v('ty') === 'second' ? Number(v('co')) : null, description: $('#de', m).value.trim(),
        images, palette: Number(v('pa')), sold: $('#so', m).checked, createdAt: d.createdAt || new Date().toISOString()
      };
      const next = isNew ? [item, ...products] : products.map(x => x.id === item.id ? item : x);
      await saveJSON('products.json', { products: next }, (isNew ? 'Новий товар: ' : 'Оновлено товар: ') + item.name);
      for (const r of removed) await deleteFile(r);
      products = next; close(); toast('Збережено. Сайт оновиться за ~1 хв'); viewProducts();
    } catch (ex) { err.textContent = ex.message; }
    busy(false);
  });
}

function viewSettings() {
  $('#body').innerHTML = `<div class="box" style="margin-top:0;max-width:560px"><h1>Налаштування</h1><p class="small">Контакти магазину. Telegram використовується для замовлень.</p><form id="sf" novalidate>
<div class="fld"><label for="sn">Назва магазину</label><input id="sn" value="${esc(config.shopName)}"></div>
<div class="fld"><label for="st">Telegram (імʼя користувача без @)</label><input id="st" value="${esc(config.telegram)}"></div>
<div class="fld"><label for="si">Instagram (без @)</label><input id="si" value="${esc(config.instagram)}"></div>
<div class="fld"><label for="sp">Телефон</label><input id="sp" value="${esc(config.phone)}"></div>
<div class="fld"><label for="sd">Текст про доставку</label><textarea id="sd">${esc(config.delivery)}</textarea></div>
<p class="err" id="err" role="alert"></p><button class="btn" type="submit">Зберегти</button></form></div>
<div class="box" style="max-width:560px"><h1>Безпека</h1><p class="small">Видалити токен і пароль з цього браузера. Знадобиться ввести токен знову.</p><button class="btn btn--dark" id="forget">Забути цей браузер</button></div>`;
  $('#sf').addEventListener('submit', async e => {
    e.preventDefault(); busy(true); const err = $('#err'); err.textContent = 'Зберігаємо…';
    try {
      const next = { shopName: $('#sn').value.trim() || 'ПАРА', telegram: $('#st').value.trim().replace(/^@/, ''), instagram: $('#si').value.trim().replace(/^@/, ''), phone: $('#sp').value.trim(), delivery: $('#sd').value.trim() };
      await saveJSON('config.json', next, 'Оновлено налаштування');
      config = next; err.textContent = ''; toast('Збережено'); screenMain();
    } catch (ex) { err.textContent = ex.message; }
    busy(false);
  });
  $('#forget').addEventListener('click', () => { if (confirm('Забути токен і пароль у цьому браузері?')) { store.del(VAULT); token = null; screenAuth(); } });
}

if (!window.crypto?.subtle) app.innerHTML = '<div class="box"><h1>Потрібен HTTPS</h1><p>Адмінка працює на https:// (GitHub Pages) або на localhost.</p></div>';
else screenAuth();
})();
