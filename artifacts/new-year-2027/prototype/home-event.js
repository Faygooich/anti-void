/*
 * The home-screen catch. The gift crawls out of the pile under the fir and wanders; the pointer
 * coming near scares it into a dash. Steering: flee + soft walls + wander; stamina runs out after
 * three dashes; every 10 s of chase it gets a little slower, so everyone catches it in the end.
 * Mouse: catch by hovering over it. Touch: no hover, so a tap near it scares it, a tap or a swipe
 * over it catches (with a generous margin). The layer never takes clicks from the page.
 */
(function () {
  const { GiftRig, GiftActor } = window;
  const { seasonAt } = window.Season;
  const P = window.Paper;
  const TUNE = {
    notice: 170, // px from the pointer that scares it (mouse)
    touchScare: 210,
    walk: 70,
    run: 420,
    runTired: 250,
    dashSeconds: 1.1,
    dashesUntilTired: 3,
    tiredSeconds: 2.2,
    slowdownEvery: 10,
    slowdownStep: 0.1,
    hitPad: 10, // mouse
    touchPad: 26, // touch: a finger is fat
    edge: 70,
  };

  const device = document.getElementById('ev-device');
  const status = document.getElementById('home-status');
  let phone = false;
  let parts = null;
  let canvas = null;
  let actor = null;
  let snow = null;
  let pile = null;
  let pointer = null; // {x,y,vx,vy,t}
  let phase = 'off';
  let dashes = 0;
  let dashT = 0;
  let tiredT = 0;
  let chaseT = 0;
  let wanderA = 0;
  let caughtAt = 0;
  let toast = null;
  const SCALE = () => (phone ? 0.8 : 1);

  function setStatus(s) {
    status.textContent = s;
  }

  function build() {
    device.className = 'device st3 st12' + (phone ? ' phone' : '');
    parts = window.CalendarMock.buildHome(device);
    const s = seasonAt(Date.parse('2026-12-31T20:00:00+03:00'));
    const { q } = parts;
    window.CalendarMock.gate(device, s.stage, s.event);
    window.CalendarMock.placeFrost(q('frost'), s.stage, s.event, phone);
    window.CalendarMock.placeTapedFlakes(device, s.stage, phone);
    P.drawDrift(q('drift'), 12);
    P.drawTitleSnow(q('title-snow'));
    const r = device.getBoundingClientRect();
    P.drawSerpentine(Object.assign(q('serp'), {}), r.width, r.height);
    Object.assign(q('serp').style, { left: '0', top: '0', width: '100%', height: '100%' });
    P.drawMandarins(q('mand'));
    P.drawChain(q('chain'), device.clientWidth, 12, phone);
    pile = new P.GiftPile(q('pile'));
    pile.next = 0.4;
    // tear-off sheet on the day itself
    q('tear-lbl').textContent = 'декабря';
    q('tear-num').textContent = '31';
    q('tear-sub').textContent = 'сегодня!';
    snow = new window.Snowfall(q('snow'), { groundAt: () => device.clientHeight * 0.9 });
    snow.phone = phone;
    snow.setMode('heavy');
    canvas = document.createElement('canvas');
    canvas.className = 'layer';
    device.append(canvas);
    toast = document.createElement('div');
    toast.className = 'toast';
    device.append(toast);
    sizeCanvas();
    start();
  }

  function sizeCanvas() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = device.clientWidth * dpr;
    canvas.height = device.clientHeight * dpr;
    canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function start() {
    const rig = new GiftRig({ scale: SCALE(), seed: 7 });
    actor = new GiftActor(rig);
    actor.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // out from under the fir: where the live box of the pile stands
    const pr = parts.q('pile').getBoundingClientRect();
    const dr = device.getBoundingClientRect();
    rig.x = (pr.left - dr.left + pr.width * 0.49) / rig.scale;
    rig.y = (pr.top - dr.top + pr.height * 0.94) / rig.scale;
    rig.plantAll();
    phase = 'wait';
    dashes = 0;
    chaseT = 0;
    tiredT = 0;
    caughtAt = 0;
    setStatus(phone ? 'Тапни по подарку или проведи по нему пальцем.' : 'Наведи мышь на подарок.');
    setTimeout(() => {
      if (phase !== 'wait') return;
      pile.hidden = true;
      actor.play('spawn', { onDone: () => (phase = 'free') });
      phase = 'spawn';
    }, 900);
  }

  function local(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** The gift's hit box in page pixels: the box body plus lid. */
  function hit(p, pad) {
    const r = actor.rig;
    const s = r.scale;
    const cx = r.x * s;
    const top = (r.y - r.hop - r.lift - r.H - 18) * s;
    const bottom = (r.y - r.hop) * s;
    return p.x > cx - (r.W / 2) * s - pad && p.x < cx + (r.W / 2) * s + pad && p.y > top - pad && p.y < bottom + pad;
  }

  function catchIt() {
    phase = 'caught';
    caughtAt = performance.now();
    setStatus('Попался! На сервер уходит «пойман на главной».');
    actor.play('caught', {
      onDone: () =>
        actor.play('joy', {
          onDone: () => {
            const btn = parts.q('surf').getBoundingClientRect();
            const dr = device.getBoundingClientRect();
            const s = actor.rig.scale;
            const to = { x: (btn.left - dr.left + btn.width * 0.5) / s, y: (btn.top - dr.top + 8) / s };
            const dist = Math.hypot(to.x - actor.rig.x, to.y - actor.rig.y) * s;
            actor.play('jump', {
              to,
              height: 60 + dist * 0.25,
              dur: 0.6 + Math.min(0.5, dist / 1400),
              onDone: () => {
                pressButton();
                actor.play('dive', {
                  onDone: () => {
                    phase = 'done';
                    toast.textContent = 'Подарок убежал в сабспейсы... Найди его там!';
                    toast.classList.add('on');
                    setStatus('Готово. Дальше подарок ждёт в любом сабспейсе (вкладка «Ивент: сабспейс»).');
                  },
                });
              },
            });
          },
        }),
    });
  }

  function pressButton() {
    const b = parts.q('surf');
    b.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.94, 0.9)' }, { transform: 'scale(1.02)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(0.2, 1.1, 0.34, 1)' });
    // a small paper gift sticker stays on the button
    const st = document.createElement('canvas');
    st.width = 60;
    st.height = 60;
    Object.assign(st.style, { position: 'absolute', right: '10px', top: '-14px', width: '30px', height: '30px', transform: 'rotate(10deg)' });
    const rig = new GiftRig({ scale: 0.55, seed: 7 });
    rig.legSpread = 0;
    rig.lift = 2;
    rig.x = 30 / 0.55;
    rig.y = 56 / 0.55;
    rig.plantAll();
    rig.draw(st.getContext('2d'));
    b.append(st);
  }

  canvas = null;
  device.addEventListener('pointermove', (e) => {
    if (!canvas) return;
    const p = local(e);
    const now = performance.now();
    if (pointer && e.pointerType === 'mouse') {
      const dt = Math.max(1, now - pointer.t) / 1000;
      pointer = { ...p, vx: (p.x - pointer.x) / dt, vy: (p.y - pointer.y) / dt, t: now, touch: false };
    } else pointer = { ...p, vx: 0, vy: 0, t: now, touch: e.pointerType !== 'mouse' };
    if (phase === 'free' && e.pointerType === 'mouse' && hit(p, TUNE.hitPad)) catchIt();
    if (phase === 'free' && e.pointerType !== 'mouse' && e.buttons && hit(p, TUNE.touchPad)) catchIt();
  });
  device.addEventListener('pointerdown', (e) => {
    if (!canvas || phase !== 'free') return;
    const p = local(e);
    const pad = e.pointerType === 'mouse' ? TUNE.hitPad : TUNE.touchPad;
    if (hit(p, pad)) return catchIt();
    pointer = { ...p, vx: 0, vy: 0, t: performance.now(), touch: e.pointerType !== 'mouse', tap: true };
    // a near miss on a phone: it jumps
    const r = actor.rig;
    if (pointer.touch && Math.hypot(p.x - r.x * r.scale, p.y - r.y * r.scale) < TUNE.touchScare) scare();
  });
  device.addEventListener('pointerleave', () => (pointer = null));

  function scare() {
    if (actor.busy || actor.state === 'tired') return;
    actor.play('notice', { onDone: () => {} });
    dashT = TUNE.dashSeconds;
    dashes++;
  }

  function steer(dt) {
    const r = actor.rig;
    const s = r.scale;
    const W = device.clientWidth / s;
    const H = device.clientHeight / s;
    const slow = Math.max(0.55, 1 - Math.floor(chaseT / TUNE.slowdownEvery) * TUNE.slowdownStep);
    let ax = 0;
    let ay = 0;
    let want = TUNE.walk;
    if (actor.state === 'tired') {
      tiredT -= dt;
      if (tiredT <= 0) {
        actor.state = 'move';
        dashes = 0;
      }
      return [0, 0];
    }
    if (pointer && !actor.busy) {
      const px = pointer.x / s;
      const py = pointer.y / s;
      const dx = r.x - px;
      const dy = r.y - 30 - py;
      const d = Math.hypot(dx, dy) || 1;
      const reach = (pointer.touch ? 0 : TUNE.notice) / s;
      // A fast mouse heading its way is seen coming: it scares from further off.
      const speedTo = -(pointer.vx * dx + pointer.vy * dy) / d;
      const sees = d < reach + Math.max(0, speedTo) * 0.12;
      if (sees && dashT <= 0) scare();
      if (dashT > 0 || sees) {
        chaseT += dt;
        ax += (dx / d) * 2.2;
        ay += (dy / d) * 2.2;
        // dodge sideways when the pointer comes straight at it
        if (speedTo > 300) {
          ax += (-dy / d) * 1.4;
          ay += (dx / d) * 1.4;
        }
        want = (dashes >= TUNE.dashesUntilTired ? TUNE.runTired : TUNE.run) * slow;
      }
    }
    if (dashT > 0) {
      dashT -= dt;
      if (dashT <= 0 && dashes >= TUNE.dashesUntilTired) {
        actor.state = 'tired';
        tiredT = TUNE.tiredSeconds;
        actor.rig.vx = actor.rig.vy = 0;
        return [0, 0];
      }
    }
    if (want === TUNE.walk) {
      wanderA += (Math.random() - 0.5) * dt * 3;
      ax += Math.cos(wanderA) * 0.6;
      ay += Math.sin(wanderA) * 0.35;
      if (Math.random() < dt * 0.25) return [0, 0];
    }
    // soft walls: the whole gift stays on screen
    const e = TUNE.edge / s;
    if (r.x < e) ax += (e - r.x) / e * 3;
    if (r.x > W - e) ax -= (r.x - (W - e)) / e * 3;
    if (r.y < e + 60) ay += (e + 60 - r.y) / e * 3;
    if (r.y > H - 12) ay -= (r.y - (H - 12)) / 12 * 3;
    const m = Math.hypot(ax, ay) || 1;
    return [(ax / m) * want, (ay / m) * want];
  }

  let vx = 0;
  let vy = 0;
  let active = false;
  window.addEventListener('view', (e) => {
    active = e.detail === 'home-event';
    if (active) build();
  });
  document.querySelectorAll('[data-hdevice]').forEach((b) =>
    b.addEventListener('click', () => {
      phone = b.dataset.hdevice === 'phone';
      document.querySelectorAll('[data-hdevice]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      build();
    }),
  );
  document.getElementById('home-restart').addEventListener('click', build);

  let last = performance.now();
  let time = 0;
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (active && canvas && !document.hidden) {
      snow.step(dt, time);
      pile.step(dt);
      const tr = parts.q('tree');
      P.drawTree(tr, 12, time, 0);
      P.drawMatia(parts.q('matia'), time);
      const g = canvas.getContext('2d');
      g.clearRect(0, 0, canvas.width, canvas.height);
      if (phase !== 'wait' && phase !== 'off') {
        if (phase === 'free') {
          const [tx, ty] = steer(dt);
          const k = Math.min(1, dt * 6);
          vx += (tx - vx) * k;
          vy += (ty - vy) * k;
        } else {
          vx = vy = 0;
        }
        actor.update(dt, vx, vy);
        if (phase !== 'done') actor.rig.draw(g);
      }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  window.addEventListener('resize', () => active && canvas && sizeCanvas());
})();
