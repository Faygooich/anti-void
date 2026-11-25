/*
 * The calendar tab: a date slider (the test clock) drives one `seasonAt`, and every mock asks only
 * the stage number. The same function will run in the game; here it only paints the mock.
 */
(function () {
  const { STAGES, seasonAt, daysLeft, mskParts, day } = window.Season;
  const P = window.Paper;
  const D = window.Decor;
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const START = day('2026-11-15') + 12 * 3600_000;

  /** Builds the home mock into `host` and returns its parts. */
  function buildHome(host) {
    host.innerHTML = '';
    host.append(document.getElementById('tpl-home').content.cloneNode(true));
    const q = (k) => host.querySelector(`[data-k="${k}"]`);
    host.querySelectorAll('[data-sk]').forEach((el) => {
      const kind = el.dataset.sk;
      D.sketch(el, kind === 'ink' ? { fill: '#2c2a27', stroke: '#2c2a27' } : kind === 'circle' ? { radius: 18, capThick: 5 } : kind === 'card' ? { radius: 10, capThick: 6 } : {});
    });
    return { host, q };
  }

  function placeFrost(layer, stage, event, compact) {
    layer.innerHTML = '';
    const corners = event ? ['tl', 'tr', 'bl', 'br'] : stage >= 10 ? ['tl', 'br'] : stage >= 5 ? ['tl'] : [];
    const amount = event ? 0.7 : stage >= 10 ? 0.4 : 0.25;
    corners.forEach((c, i) => {
      const cv = document.createElement('canvas');
      cv.className = 'frost';
      cv.width = 420;
      cv.height = 360;
      cv.style[c.includes('t') ? 'top' : 'bottom'] = '0';
      cv.style[c.includes('l') ? 'left' : 'right'] = '0';
      if (compact) cv.style.width = '55%';
      D.frost(cv, c, 100 + i, amount);
      layer.append(cv);
    });
  }

  function placeTapedFlakes(host, stage, compact) {
    host.querySelectorAll('.flake-taped').forEach((n) => n.remove());
    if (stage < 6) return;
    const spots = compact
      ? [{ right: '9%', top: '44%', size: 34, rot: 14 }]
      : [{ left: '19%', top: '17%', size: 52, rot: -10 }, { right: '22%', top: '56%', size: 40, rot: 14 }];
    spots.forEach((s, i) => {
      const d = document.createElement('div');
      d.className = 'flake-taped';
      Object.assign(d.style, { left: s.left ?? '', right: s.right ?? '', top: s.top, width: s.size + 'px', transform: `rotate(${s.rot}deg)` });
      d.innerHTML = `<img alt="" src="${D.paperFlake(s.size, 40 + i)}"><span class="tape"></span>`;
      host.append(d);
    });
  }

  /** Shows `[data-from]` parts the stage has reached. */
  function gate(host, stage, event) {
    host.querySelectorAll('[data-from]').forEach((el) => {
      el.style.display = stage >= Number(el.dataset.from) ? 'block' : 'none';
    });
    for (let n = 1; n <= 12; n++) host.classList.toggle('st' + n, stage >= n);
    host.classList.toggle('ev', event);
  }

  // ── state ──
  const device = document.getElementById('cal-device');
  let screen = 'home';
  let phone = false;
  let ms = day('2026-12-01') + 12 * 3600_000;
  let parts = null;
  let snow = null;
  let pile = null;
  let tree = { shake: 0 };
  let roomSnow = null;
  let lastKey = '';

  function snowMode(s) {
    if (s.event) return 'heavy';
    if (s.stage >= 7) return 'steady';
    if (s.stage >= 5) return 'sparse';
    return 'off';
  }

  function render(force) {
    const s = seasonAt(ms);
    const key = `${screen}|${phone}|${s.stage}|${s.event}`;
    if (key !== lastKey || force) {
      lastKey = key;
      device.className = 'device' + (phone ? ' phone' : '');
      device.innerHTML = '';
      snow = null;
      pile = null;
      roomSnow = null;
      if (screen === 'home') renderHome(s);
      else if (screen === 'worlds') renderWorlds(s);
      else renderRoom(s);
    }
    // the parts that follow the minute, not the stage
    if (screen === 'home' && parts) {
      const left = daysLeft(ms);
      const p = mskParts(ms);
      const lbl = parts.q('tear-lbl');
      const num = parts.q('tear-num');
      const sub = parts.q('tear-sub');
      if (lbl) {
        if (left > 0 && !s.event) {
          lbl.textContent = 'до Нового года';
          num.textContent = String(left);
          sub.textContent = left % 10 === 1 && left !== 11 ? 'день' : [2, 3, 4].includes(left % 10) && ![12, 13, 14].includes(left) ? 'дня' : 'дней';
        } else {
          lbl.textContent = s.event && p.y === 2026 ? 'сегодня!' : p.y === 2027 && s.event ? 'с Новым годом!' : '';
          num.textContent = s.event || p.d <= 1 ? String(p.d) : '2027';
          sub.textContent = s.event ? `${MONTHS[p.m]}${p.y === 2027 ? ' 2027' : ''}` : '';
        }
      }
    }
    // the side panel
    const p = mskParts(ms);
    document.getElementById('cal-date').textContent = `${p.d} ${MONTHS[p.m]} ${p.y}, ${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`;
    const cur = STAGES.find((x) => x.n === s.stage);
    const card = document.getElementById('cal-stage');
    card.innerHTML = s.event
      ? `<strong>Ивент 2027</strong>Поверх полного оформления: во всех сабспейсах снег вместо любых частиц и снег на поверхностях, на главной подарок на паучьих ножках, у Церетэла везде новогодний колпак вместо кепки (и в значке сайта). Кончается 2 января в 00:00.`
      : cur
        ? `<strong>${cur.n}. ${cur.name}${s.quiet ? ' · затишье' : ''}</strong>${s.quiet ? 'С 25 по 28 декабря ничего нового не появляется, оформление 24.12 просто живёт. ' : ''}${cur.short}`
        : '<strong>До 19 ноября</strong>Обычная Анти-пустота, никакого оформления.';
    const list = document.getElementById('cal-list');
    list.innerHTML = STAGES.filter((x) => x.n <= s.stage)
      .map((x) => `<li><b>${x.from.slice(8)}.${x.from.slice(5, 7)}</b> ${x.name}</li>`)
      .join('') + (s.event ? '<li><b>31.12</b> Ивент: снег везде, подарок</li>' : '') || '<li>пока ничего</li>';
  }

  function renderHome(s) {
    parts = buildHome(device);
    const { q } = parts;
    gate(device, s.stage, s.event);
    placeFrost(q('frost'), s.stage, s.event, phone);
    placeTapedFlakes(device, s.stage, phone);
    if (s.stage >= 8) P.drawDrift(q('drift'), s.event ? 12 : s.stage);
    if (s.stage >= 4) P.drawTitleSnow(q('title-snow'));
    if (s.stage >= 12) {
      P.drawTitleSnow(q('title-snow'));
      const serp = q('serp');
      const r = device.getBoundingClientRect();
      Object.assign(serp.style, { left: '0', top: '0', width: '100%', height: '100%' });
      P.drawSerpentine(serp, r.width, r.height);
    }
    if (s.stage >= 9) P.drawMandarins(q('mand'));
    if (s.stage >= 7) P.drawChain(q('chain'), device.clientWidth, s.stage, phone);
    if (s.stage >= 11) pile = new P.GiftPile(q('pile'));
    const tr = q('tree');
    tr.onpointermove = () => (tree.shake = Math.min(1, tree.shake + 0.08));
    const title = q('title');
    snow = new window.Snowfall(q('snow'), {
      groundAt: (x) => device.clientHeight * (s.stage >= 8 ? 0.9 : 1),
      firstTarget: () => {
        const a = title.getBoundingClientRect();
        const b = device.getBoundingClientRect();
        return { x: a.left - b.left + 22, y: a.top - b.top + 8 };
      },
    });
    snow.phone = phone;
    snow.setMode(s.stage === 4 ? 'first' : snowMode(s));
  }

  function renderWorlds(s) {
    parts = null;
    device.innerHTML = `<div class="layer" data-k="frost"></div><canvas class="layer" data-k="snow"></canvas>
      <div class="worlds sk-host" data-sk="card"><svg class="chain" data-from="12" data-k="chain" style="top:-6px"></svg><div class="layer" data-k="wfrost" style="border-radius:16px;overflow:hidden"></div>
        <div class="head"><span style="font-size:13px">Назад</span><h3>Сабспейсы</h3><div class="search sk-host" data-sk="pill">@ Название, @id или ник хозяина</div><span style="font-size:13px">Обновить</span></div>
        <div class="tabsm"><span><u>Все</u> 5</span><span>Мои 2</span><span>Доступные мне 0</span><span>Публичные 3</span></div>
        <div class="cards">${['Создать новый', 'Сон хозяйки', 'Сноудин', 'Грилбиз', 'Комната босса'].map((n, i) => `<div class="rc sk-host" data-sk="card"><h4>${n}</h4><div class="pic">${i ? n[0] : '+'}</div><div class="meta">${i ? '@room' + i + ' · публичный' : 'Импорт .subspace'}</div></div>`).join('')}</div>
      </div>`;
    const q = (k) => device.querySelector(`[data-k="${k}"]`);
    device.querySelectorAll('[data-sk]').forEach((el) => D.sketch(el, el.dataset.sk === 'card' ? { radius: 16, capThick: 8 } : {}));
    gate(device, s.stage, s.event);
    if (s.stage >= 12) {
      const w = device.querySelector('.worlds');
      P.drawChain(q('chain'), w.clientWidth, s.stage, true);
    }
    if (s.stage >= 10) placeFrost(q('wfrost'), 2, s.event, true);
    snow = new window.Snowfall(q('snow'), {});
    snow.phone = phone;
    snow.setMode(snowMode(s));
  }

  function renderRoom(s) {
    parts = null;
    device.innerHTML = `<div class="roombg"><div class="floor" data-k="floor"></div><div class="wallL"></div><div class="wallR"></div></div>
      <canvas class="layer" data-k="snow"></canvas>
      <canvas class="blob" data-k="blob" width="108" height="180"></canvas>
      <div class="nametag sk-host" data-sk="pill" data-k="tag">Фейга</div>
      <div class="layer roomvig" data-k="frost"></div>
      <svg class="chain" data-from="12" data-k="chain"></svg>
      <div class="hud sk-host" data-sk="pill" style="left:14px;top:14px">Ваша Матия: <b style="font-family:var(--head);font-weight:400">Фейга</b> ›</div>
      <div class="hud sk-host" data-sk="pill" style="left:14px;top:50px">@rm_dzvk</div>
      <div class="hud sk-host" data-sk="pill" style="right:14px;top:14px"><b style="font-family:var(--head);font-weight:400">Комната</b> · вы · владелец</div>
      <div class="hud sk-host" data-sk="pill" style="left:14px;bottom:14px;width:min(320px,60%);color:#6e6e6e">Нажмите /, чтобы написать.</div>
      <div class="hud sk-host" data-sk="pill" style="right:14px;bottom:14px">Меню</div>
      <div class="hud sk-host" data-sk="pill" style="right:84px;bottom:14px">Редактор</div>`;
    const q = (k) => device.querySelector(`[data-k="${k}"]`);
    device.querySelectorAll('[data-sk]').forEach((el) => D.sketch(el, { fill: 'rgba(255,255,255,0.86)', capThick: 6, cap: el.dataset.k === 'tag' ? s.stage >= 10 && s.stage >= 6 : undefined }));
    gate(device, s.stage, s.event);
    if (s.stage >= 12) P.drawChain(q('chain'), device.clientWidth, s.stage, phone);
    // In the room the frost is only a breath at the very edges, so it never sits on the HUD.
    if (s.stage >= 10) placeFrost(q('frost'), 2, false, true);
    if (s.event) q('floor').style.background = '#eef1f4';
    const blob = q('blob').getContext('2d');
    P.drawMatia(q('blob'), 0);
    snow = new window.Snowfall(q('snow'), {});
    snow.phone = phone;
    snow.setMode(s.event ? 'heavy' : s.stage >= 10 ? 'steady' : 'off');
    void blob;
  }

  // ── controls ──
  const range = document.getElementById('cal-range');
  range.max = String(49);
  range.value = String(Math.round((ms - START) / 86_400_000));
  range.addEventListener('input', () => {
    ms = START + Number(range.value) * 86_400_000;
    render();
  });
  const ticks = document.getElementById('cal-ticks');
  for (const s of STAGES) {
    const i = document.createElement('i');
    i.style.left = `${(((s.at + 12 * 3600_000 - START) / 86_400_000) / 49) * 100}%`;
    i.title = `${s.from.slice(8)}.${s.from.slice(5, 7)} ${s.name}`;
    ticks.append(i);
  }
  const ev = document.createElement('i');
  ev.className = 'ev';
  ev.style.left = `${(((day('2026-12-31') + 12 * 3600_000 - START) / 86_400_000) / 49) * 100}%`;
  ticks.append(ev);
  document.querySelectorAll('[data-jump]').forEach((b) =>
    b.addEventListener('click', () => {
      ms = Date.parse(b.dataset.jump + ':00+03:00');
      range.value = String(Math.round((ms - START) / 86_400_000));
      render();
    }),
  );
  document.querySelectorAll('[data-screen]').forEach((b) =>
    b.addEventListener('click', () => {
      screen = b.dataset.screen;
      document.querySelectorAll('[data-screen]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      render();
    }),
  );
  document.querySelectorAll('[data-device]').forEach((b) =>
    b.addEventListener('click', () => {
      phone = b.dataset.device === 'phone';
      document.querySelectorAll('[data-device]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      render(true);
    }),
  );
  let active = true;
  window.addEventListener('view', (e) => {
    active = e.detail === 'calendar';
    if (active) render(true);
  });
  new ResizeObserver(() => active && render(true)).observe(device.parentElement);

  let last = performance.now();
  let time = 0;
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (active && !document.hidden) {
      snow?.step(dt, time);
      if (parts) {
        const s = seasonAt(ms);
        const tr = parts.q('tree');
        if (tr && s.stage >= 8) {
          tree.shake = Math.max(0, tree.shake - dt * 0.8);
          P.drawTree(tr, s.event ? 12 : s.stage, time, tree.shake);
        }
        P.drawMatia(parts.q('matia'), time);
        pile?.step(dt);
      }
    }
    requestAnimationFrame(loop);
  }
  render(true);
  requestAnimationFrame(loop);
  window.CalendarMock = { buildHome, gate, placeFrost, placeTapedFlakes };
})();
