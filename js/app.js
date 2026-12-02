/* ЭМАЛЬ — публичная страница. Без зависимостей. */
(() => {
  'use strict';

  const DEMO = document.documentElement.dataset.demo === 'static';
  const API = String(window.EMAL_API_URL || '').replace(/\/+$/, '');
  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (name, extra = '') => `<svg class="i ${extra}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const pad = (n) => String(n).padStart(2, '0');
  const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
  const money = new Intl.NumberFormat('ru-RU');

  function moscowToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // ---------- API (в демо-режиме — локальные данные) ----------
  async function request(path, { method = 'GET', body, signal } = {}) {
    if (DEMO) return demoRequest(path, method, body);
    const res = await fetch(API + path, {
      method, signal, headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || `HTTP ${res.status}`); e.status = res.status; e.data = data; throw e; }
    return data;
  }
  async function demoRequest(path, method, body) {
    await new Promise((r) => setTimeout(r, 250));
    if (path === '/api/catalog') return window.EMAL_DEMO.catalog;
    if (path === '/api/doctors') return { items: window.EMAL_DEMO.doctors };
    if (path === '/api/appointments' && method === 'POST') {
      let store = {};
      try { store = JSON.parse(localStorage.getItem('emal-demo-appointments') || '{}'); } catch { /* storage недоступен */ }
      store[body.requestId] = { ...body, createdAt: new Date().toISOString() };
      try { localStorage.setItem('emal-demo-appointments', JSON.stringify(store)); } catch { /* ignore */ }
      return { id: body.requestId, status: 'received' };
    }
    throw new Error('Not found');
  }

  // =====================================================================
  // HERO
  // =====================================================================
  function initHero() {
    const section = $('#top');
    const title = $('#hero-title');
    const slogan = $('#slogan');
    const line = $('#progress-line');
    const cue = $('#cue-text');
    const items = [...document.querySelectorAll('.inst-move')];
    // порядок: spatula, tweezers, braces, clamp, impression-tray
    const cfg = [
      { x: -1, y: -0.35, rot: 28, op: 0.85 },
      { x: 1, y: -0.25, rot: 28, op: 0.9 },
      { x: -0.8, y: 0.9, rot: -18, op: 1 },
      { x: -0.6, y: -0.8, rot: -24, op: 0.9 },
      { x: 0.9, y: 0.85, rot: 22, op: 1 },
    ];
    let raf = 0;
    let lastCue = '';

    function apply(p) {
      title.style.transform = `translateY(calc(-50% - ${p * 30}svh)) scale(${1 - p * 0.34})`;
      const fade = 1 - clamp((p - 0.45) / 0.35);
      for (const el of items) {
        const c = cfg[Number(el.dataset.i)];
        el.style.transform = `translate3d(${c.x * p * 130}vw, ${c.y * p * 75}vh, 0) scale(${1 + p * 3.5}) rotate(${c.rot + p * 12}deg)`;
        el.style.opacity = String(c.op * fade);
      }
      const r = clamp((p - 0.4) / 0.35);
      slogan.style.opacity = String(r);
      slogan.style.transform = `translateY(${(1 - r) * 40}px)`;
      slogan.style.visibility = r === 0 ? 'hidden' : 'visible';
      line.style.transform = `scaleX(${p})`;
      const text = p >= 0.5 ? 'Найдём вашу улыбку' : 'Листайте. Улыбайтесь.';
      if (text !== lastCue) { cue.textContent = text; lastCue = text; }
    }
    function update() {
      raf = 0;
      if (reduceMQ.matches) { apply(0); return; }
      const rect = section.getBoundingClientRect();
      apply(clamp(-rect.top / Math.max(1, rect.height - window.innerHeight)));
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    reduceMQ.addEventListener?.('change', schedule);
    update();
  }

  // =====================================================================
  // КАТАЛОГ
  // =====================================================================
  const UNITS = { implant: 'за установку имплантата', braces: 'за одну челюсть' };
  const state = { catalog: window.EMAL_OFFLINE_CATALOG, cat: 0, srv: 0, offline: false };

  function validCatalog(c) {
    return c && Array.isArray(c.categories) && c.categories.length === 7 &&
      c.categories.every((x) => x && typeof x.id === 'string' && Array.isArray(x.services) && x.services.length > 0);
  }

  function initCatalog() {
    const tabs = $('#tabs');
    const list = $('#wheel-list');
    const dial = $('#dial');
    const wheel = $('#wheel');
    const detail = $('#detail');
    const prev = $('#w-prev');
    const next = $('#w-next');

    // 72 деления через 5°
    dial.innerHTML = Array.from({ length: 72 }, (_, i) =>
      `<span class="tick${i % 3 === 0 ? ' long' : ''}" style="transform:rotate(${i * 5}deg)"></span>`).join('');

    const category = () => state.catalog.categories[state.cat];

    function renderTabs() {
      tabs.innerHTML = state.catalog.categories.map((c, i) => `
        <button class="tab" role="tab" id="tab-${c.id}" type="button" aria-controls="panel"
          aria-selected="${i === state.cat}" tabindex="${i === state.cat ? 0 : -1}" data-i="${i}">
          <span class="n">${pad(i + 1)}</span>${esc(c.name)}<sup>${c.services.length}</sup>
        </button>`).join('');
      $('#panel').setAttribute('aria-labelledby', `tab-${category().id}`);
    }

    function renderList() {
      const c = category();
      list.innerHTML = c.services.map((s, i) => `
        <div class="wheel-opt" role="option" id="opt-${s.id}" data-i="${i}">
          <span class="n">${pad(i + 1)}</span><span class="t">${esc(s.shortName)}</span>${icon('arrow-up-right')}
        </div>`).join('');
      $('#w-hint').textContent = c.services.length === 1 ? 'Одна цель — гармоничная улыбка' : 'Прокрутите, чтобы выбрать услугу';
      positionList();
    }

    function positionList() {
      const c = category();
      [...list.children].forEach((el, i) => {
        const off = i - state.srv;
        const a = Math.abs(off);
        el.style.transform = `translate3d(${-a * 28}px, calc(-50% + ${off * 92}px), 0) rotate(${off * 4}deg)`;
        el.style.opacity = a > 2 ? '0' : a === 2 ? '.38' : '1';
        el.style.visibility = a > 2 ? 'hidden' : 'visible';
        el.setAttribute('aria-selected', String(off === 0));
      });
      dial.style.transform = `rotate(${-state.srv * 24}deg)`;
      list.setAttribute('aria-activedescendant', `opt-${c.services[state.srv].id}`);
      wheel.setAttribute('aria-activedescendant', `opt-${c.services[state.srv].id}`);
      prev.disabled = state.srv === 0;
      next.disabled = state.srv === c.services.length - 1;
      $('#w-count').innerHTML = `${pad(state.srv + 1)} <span class="muted">/ ${pad(c.services.length)}</span>`;
    }

    function renderDetail() {
      const c = category();
      const s = c.services[state.srv];
      detail.innerHTML = `
        <div class="detail-in" data-key="${s.id}">
          <div class="media">
            <span class="corner tl"></span><span class="corner br"></span>
            <img src="${encodeURI(s.image)}" alt="${esc(s.name)}" decoding="async">
          </div>
          <p class="media-cap">Эмаль / ${pad(state.cat + 1)}.${pad(state.srv + 1)}</p>
          <div class="detail-body">
            <div class="detail-meta"><span>${esc(c.title)}</span><span>${pad(state.srv + 1)} — ${pad(c.services.length)}</span></div>
            <h3 class="detail-title">${esc(s.name)}</h3>
            <p class="detail-desc">${esc(s.description)}</p>
            <div class="price-row">
              <p class="price">от ${money.format(s.price)} <span class="rub">₽</span></p>
              <p class="price-unit">${UNITS[s.id] || 'за услугу'}</p>
            </div>
          </div>
        </div>`;
    }

    function selectCat(i, focus = false) {
      state.cat = i; state.srv = 0;
      renderTabs(); renderList(); renderDetail();
      if (focus) tabs.children[i].focus();
    }
    function selectSrv(i) {
      const n = category().services.length;
      const v = clamp(i, 0, n - 1);
      if (v === state.srv) return false;
      state.srv = v; positionList(); renderDetail();
      return true;
    }

    tabs.addEventListener('click', (e) => {
      const b = e.target.closest('.tab'); if (b) selectCat(Number(b.dataset.i));
    });
    tabs.addEventListener('keydown', (e) => {
      const n = state.catalog.categories.length;
      const map = { ArrowRight: (state.cat + 1) % n, ArrowLeft: (state.cat - 1 + n) % n, Home: 0, End: n - 1 };
      if (e.key in map) { e.preventDefault(); selectCat(map[e.key], true); }
    });

    prev.addEventListener('click', () => selectSrv(state.srv - 1));
    next.addEventListener('click', () => selectSrv(state.srv + 1));

    let suppressClick = false;
    list.addEventListener('click', (e) => {
      if (suppressClick) return;
      const o = e.target.closest('.wheel-opt'); if (o) selectSrv(Number(o.dataset.i));
    });

    wheel.addEventListener('keydown', (e) => {
      if (e.target !== wheel) return;
      const n = category().services.length;
      const map = { ArrowDown: state.srv + 1, ArrowUp: state.srv - 1, Home: 0, End: n - 1 };
      if (e.key in map) { e.preventDefault(); selectSrv(map[e.key]); }
    });

    // колёсико: шаг при накоплении |deltaY| > 36, пауза 320 мс, на границах — отдаём прокрутку странице
    let acc = 0, lockUntil = 0;
    wheel.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const dir = Math.sign(e.deltaY);
      const n = category().services.length;
      const atEdge = (dir < 0 && state.srv === 0) || (dir > 0 && state.srv === n - 1);
      if (atEdge || dir === 0) { acc = 0; return; }
      e.preventDefault();
      const now = performance.now();
      if (now < lockUntil) return;
      acc += e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      if (Math.abs(acc) > 36) {
        selectSrv(state.srv + Math.sign(acc));
        acc = 0; lockUntil = now + 320;
      }
    }, { passive: false });

    // свайп
    let startY = null;
    wheel.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) startY = e.clientY; });
    wheel.addEventListener('pointerup', (e) => {
      if (startY === null) return;
      const dy = e.clientY - startY; startY = null;
      if (Math.abs(dy) > 32) {
        selectSrv(state.srv + (dy < 0 ? 1 : -1));
        suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
      }
    });
    wheel.addEventListener('pointercancel', () => { startY = null; });

    selectCat(0);

    // загрузка актуального каталога
    let ctrl = null;
    async function load() {
      ctrl?.abort(); ctrl = new AbortController();
      try {
        const data = await request('/api/catalog', { signal: ctrl.signal });
        if (!validCatalog(data)) throw new Error('invalid catalog');
        if (JSON.stringify(data) === JSON.stringify(state.catalog)) { state.offline = false; $('#offline-note').hidden = true; return; }
        const cat = Math.min(state.cat, 6), srvId = category().services[state.srv]?.id;
        state.catalog = data; state.offline = false; state.cat = cat;
        const idx = category().services.findIndex((s) => s.id === srvId);
        state.srv = idx >= 0 ? idx : 0;
        renderTabs(); renderList(); renderDetail();
      } catch (e) {
        if (e.name === 'AbortError') return;
        state.offline = true;
      }
      $('#offline-note').hidden = !state.offline;
    }
    return load;
  }

  // =====================================================================
  // ДОКУМЕНТЫ
  // =====================================================================
  function initDocs() {
    const docs = [
      ['Дипломы специалистов', 'Базовое образование'],
      ['Повышение квалификации', 'Обучение и профессиональный рост'],
      ['Грамоты и награды', 'Профессиональное признание'],
    ];
    $('#docs').innerHTML = docs.map(([t, d], i) => `
      <figure class="doc">
        <div class="sheet"><div class="sheet-in">
          <span class="top">Эмаль / ${pad(i + 1)}</span>
          ${icon('file-badge')}
          <p class="ph">Здесь будет<br>документ</p>
          <div class="lines" aria-hidden="true"><span></span><span></span><span></span></div>
          <span class="cap">Изображение-заглушка</span>
        </div></div>
        <figcaption><h3>${t}</h3><p>${d}</p></figcaption>
      </figure>`).join('');
  }

  // =====================================================================
  // ВРАЧИ
  // =====================================================================
  const plural = new Intl.PluralRules('ru-RU');
  const years = (n) => `${n} ${{ one: 'год', few: 'года', many: 'лет', other: 'года' }[plural.select(n)]}`;

  function portrait(d, i) {
    const initials = (d.firstName[0] || '') + (d.lastName[0] || '');
    return `<svg class="portrait" viewBox="0 0 320 400" role="img" aria-label="Фото врача — заглушка">
      <rect width="320" height="400" fill="#E5E7E9"/>
      <text x="20" y="32" font-size="10" fill="#626262" font-family="Manrope, Arial, sans-serif">Эмаль / ${pad(i + 1)}</text>
      <text x="306" y="146" font-size="92" fill="#ffffff" fill-opacity=".45" text-anchor="end" letter-spacing="-6" font-family="Manrope, Arial, sans-serif">${esc(initials.toUpperCase())}</text>
      <ellipse cx="160" cy="146" rx="53" ry="62" fill="#CBD0D5"/>
      <rect x="133" y="196" width="54" height="42" fill="#CBD0D5"/>
      <path d="M44 400V322C44 262 98 226 160 226S276 262 276 322V400Z" fill="#CBD0D5"/>
      <g fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round">
        <path d="M130 228 104 258 142 294 160 252 178 294 216 258 190 228"/>
        <path d="M160 252V400"/>
        <path d="M222 324h32M238 308v32"/>
      </g>
      <text x="300" y="370" font-size="9" fill="#626262" text-anchor="end" font-family="Manrope, Arial, sans-serif">Фото врача</text>
    </svg>`;
  }

  function initDoctors() {
    const body = $('#doctors-body');
    let ctrl = null;
    body.addEventListener('click', (e) => {
      if (e.target.closest('[data-retry]')) load();
      const book = e.target.closest('.book');
      if (book) {
        e.preventDefault();
        $('#appointment').scrollIntoView({ behavior: reduceMQ.matches ? 'auto' : 'smooth', block: 'start' });
      }
    });
    async function load(silent = false) {
      ctrl?.abort(); ctrl = new AbortController();
      if (!silent) body.innerHTML = '<p class="state" role="status">Знакомимся с командой…</p>';
      try {
        const { items } = await request('/api/doctors', { signal: ctrl.signal });
        if (!Array.isArray(items) || items.length === 0) {
          body.innerHTML = '<p class="state">Информация о специалистах скоро появится</p>';
          return;
        }
        body.innerHTML = `<div class="docs-grid">${items.map((d, i) => `
          <article class="doctor">
            ${portrait(d, i)}
            <div class="row"><span>${esc(d.specialty)}</span><span>Стаж ${years(d.experience)}</span></div>
            <h3>${esc(d.firstName)}<br>${esc(d.lastName)}</h3>
            ${d.note ? `<p class="note">${esc(d.note)}</p>` : ''}
            <a class="book" href="#appointment">Записаться ${icon('arrow-up-right')}</a>
          </article>`).join('')}</div>
          <p class="small-note">Вместо фотографий используются изображения-заглушки.</p>`;
      } catch (e) {
        if (e.name === 'AbortError') return;
        body.innerHTML = '<p class="state" role="alert">Не удалось загрузить врачей. <button type="button" data-retry>Повторить</button></p>';
      }
    }
    load();
    return () => load(true);
  }

  // =====================================================================
  // ФОРМА
  // =====================================================================
  function initForm() {
    const wrap = $('#form-wrap');
    let requestId = null, lastKey = null, busy = false;
    const values = { name: '', phone: '', directionId: '', preferredDate: '', consent: false };

    function renderForm(errors = {}, formError = '') {
      const cats = state.catalog.categories;
      const err = (f) => errors[f] ? `<p class="err" id="err-${f}" role="alert">${esc(errors[f])}</p>` : '';
      const aria = (f) => errors[f] ? `aria-invalid="true" aria-describedby="err-${f}"` : '';
      wrap.innerHTML = `
        <h2>Давайте начнём</h2>
        <p class="sub">Достаточно пары слов о себе</p>
        <form class="form" id="ap-form" novalidate>
          <fieldset>
            <div class="fields">
              <div class="field"><label for="f-name">Ваше имя</label>
                <input class="ctl" id="f-name" name="name" autocomplete="given-name" placeholder="Как к вам обращаться" required maxlength="80" value="${esc(values.name)}" ${aria('name')}>${err('name')}</div>
              <div class="field"><label for="f-phone">Телефон</label>
                <input class="ctl" id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+7 (999) 123-45-67" required maxlength="25" value="${esc(values.phone)}" ${aria('phone')}>${err('phone')}</div>
              <div class="field"><label for="f-dir">Что вас интересует <small>Необязательно</small></label>
                <select class="ctl" id="f-dir" name="directionId">
                  <option value="">Нужна консультация</option>
                  ${cats.map((c) => `<option value="${c.id}"${values.directionId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}
                </select></div>
              <div class="field"><label for="f-date">Удобная дата <small>Необязательно</small></label>
                <input class="ctl" id="f-date" name="preferredDate" type="date" min="${moscowToday()}" value="${esc(values.preferredDate)}" ${aria('preferredDate')}>${err('preferredDate')}</div>
            </div>
            <label class="check"><input type="checkbox" id="f-consent" name="consent"${values.consent ? ' checked' : ''} ${aria('consent')}>
              <span>Согласен на обработку имени и телефона для связи по заявке</span></label>${err('consent')}
            <button class="submit" type="submit">Оставить заявку ${icon('arrow-up-right')}</button>
            ${formError ? `<p class="form-err" role="alert">${esc(formError)}</p>` : ''}
          </fieldset>
        </form>`;
      const order = ['name', 'phone', 'preferredDate', 'consent'];
      const first = order.find((f) => errors[f]);
      if (first) ({ name: $('#f-name'), phone: $('#f-phone'), preferredDate: $('#f-date'), consent: $('#f-consent') })[first].focus();
    }

    function readForm() {
      values.name = $('#f-name').value;
      values.phone = $('#f-phone').value;
      values.directionId = $('#f-dir').value;
      values.preferredDate = $('#f-date').value;
      values.consent = $('#f-consent').checked;
    }

    function validate() {
      const errors = {};
      const name = values.name.trim();
      if (name.length < 2) errors.name = 'Укажите имя — не меньше двух букв';
      const digits = values.phone.replace(/\D/g, '');
      if (digits.length !== 11 || !/^[78]/.test(digits)) errors.phone = 'Введите телефон в формате +7 (999) 123-45-67';
      const d = values.preferredDate;
      if (d) {
        let ok = /^\d{4}-\d{2}-\d{2}$/.test(d);
        if (ok) {
          const [y, m, day] = d.split('-').map(Number);
          const dt = new Date(Date.UTC(y, m - 1, day));
          ok = dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day && d >= moscowToday();
        }
        if (!ok) errors.preferredDate = 'Выберите сегодняшнюю или будущую дату';
      }
      if (!values.consent) errors.consent = 'Подтвердите согласие, чтобы оставить заявку';
      return { errors, normalized: { name, phone: '+7' + digits.slice(1), directionId: values.directionId, preferredDate: d } };
    }

    async function submit(e) {
      e.preventDefault();
      if (busy) return;
      readForm();
      const { errors, normalized } = validate();
      if (Object.keys(errors).length) { renderForm(errors); return; }
      const key = JSON.stringify(normalized);
      if (key !== lastKey || !requestId) { requestId = uuid(); lastKey = key; }

      busy = true;
      const fs = $('#ap-form fieldset');
      fs.disabled = true; $('#ap-form').setAttribute('aria-busy', 'true');
      $('#ap-form .submit').innerHTML = `Сохраняем заявку… ${icon('arrow-up-right')}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const res = await request('/api/appointments', { method: 'POST', signal: ctrl.signal, body: { requestId, ...normalized, consent: true } });
        if (!res || res.status !== 'received' || !res.id) throw new Error('bad response');
        renderSuccess(res.id);
      } catch (err) {
        const fieldErr = err.data?.field && err.data?.error ? { [err.data.field]: err.data.error } : {};
        const msg = Object.keys(fieldErr).length ? '' :
          err.status === 409 ? 'Эта заявка уже сохранена с другими данными. Попробуйте отправить ещё раз.' :
          err.status === 429 ? 'Слишком много запросов. Попробуйте позже.' :
          'Не удалось сохранить заявку. Проверьте соединение и попробуйте ещё раз.';
        if (err.status === 409) { requestId = null; lastKey = null; }
        renderForm(fieldErr, msg);
      } finally {
        clearTimeout(timer); busy = false;
      }
    }

    function renderSuccess(id) {
      wrap.innerHTML = `
        <div class="success" tabindex="-1" id="ap-success">
          <span class="ok">${icon('check')}</span>
          <h2>Заявка сохранена</h2>
          <p class="num">Номер заявки<b>${esc(String(id).slice(0, 8).toUpperCase())}</b></p>
          <p class="d">Это демонстрационная запись. Реальный приём и звонок администратора не назначены.</p>
          <button class="again" type="button" id="again">Оставить ещё одну заявку</button>
        </div>`;
      $('#ap-success').focus({ preventScroll: true });
    }

    wrap.addEventListener('submit', submit);
    wrap.addEventListener('click', (e) => {
      if (e.target.closest('#again')) {
        Object.assign(values, { name: '', phone: '', directionId: '', preferredDate: '', consent: false });
        requestId = null; lastKey = null; renderForm(); $('#f-name').focus();
      }
    });
    renderForm();
  }

  // =====================================================================
  // FAQ
  // =====================================================================
  function initFaq() {
    const list = $('#faq-list');
    let open = 0;
    function render() {
      list.innerHTML = window.EMAL_FAQ.map((q, i) => `
        <div class="faq-item">
          <h3><button class="faq-q" type="button" id="faq-q-${i}" aria-expanded="${open === i}" aria-controls="faq-a-${i}" data-i="${i}">
            <span class="n">${pad(i + 1)}</span><span>${esc(q.question)}</span>${icon(open === i ? 'minus' : 'plus')}
          </button></h3>
          <div class="faq-a" id="faq-a-${i}" role="region" aria-labelledby="faq-q-${i}"${open === i ? '' : ' hidden'}>${esc(q.answer)}</div>
        </div>`).join('');
    }
    list.addEventListener('click', (e) => {
      const b = e.target.closest('.faq-q'); if (!b) return;
      const i = Number(b.dataset.i);
      open = open === i ? -1 : i;
      render();
      list.querySelector(`#faq-q-${i}`).focus();
    });
    render();
  }

  // =====================================================================
  initHero();
  const reloadCatalog = initCatalog();
  initDocs();
  const reloadDoctors = initDoctors();
  initForm();
  initFaq();
  $('#ymaps').href = 'https://yandex.ru/maps/?text=' + encodeURIComponent('Москва, ул. Усачёва, 18, стр. 2');

  reloadCatalog();
  if (!DEMO) {
    const refresh = () => { reloadCatalog(); reloadDoctors(); };
    if ('BroadcastChannel' in window) {
      const ch = new BroadcastChannel('emal-content');
      ch.onmessage = (e) => { if (e.data === 'updated' || e.data?.type === 'updated') refresh(); };
      window.addEventListener('pagehide', () => ch.close());
    }
    window.addEventListener('focus', refresh);
  }
})();
