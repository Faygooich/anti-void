/*
 * The gift tab: live cells of every state (each a small looping scene) and storyboards, frames of a
 * state sampled evenly through its beat sheet, the way anim-lab's sheet.png shows a Матия emote.
 */
(function () {
  const { GiftRig, GiftActor, GIFT_BEATS } = window;
  let colorway = 'cranberry';
  const sheet = document.getElementById('gift-sheet');
  const boards = document.getElementById('gift-boards');

  /** A looping scene: setup(actor) once, then tick(actor, t) every frame; restarts after `loop` s. */
  const CELLS = [
    { name: 'Ожидание', note: 'дышит, выглядывает', loop: 6, tick: (a) => a.update(1 / 60, 0, 0) },
    {
      name: 'Шаг',
      note: 'тройки ножек, 70 px/с',
      loop: 4,
      tick: (a, t) => {
        a.update(1 / 60, 70 * Math.sign(Math.sin(t * 0.8) || 1), 0);
        if (Math.abs(a.rig.x) > 40) a.rig.x = Math.sign(a.rig.x) * 40;
      },
    },
    {
      name: 'Бег',
      note: 'шаг длиннее, корпус ниже, бант назад',
      loop: 4,
      tick: (a) => {
        a.update(1 / 60, 340, 0);
        if (a.rig.x > 60) {
          a.rig.x -= 120;
          a.rig.plantAll();
        }
      },
    },
    { name: 'Испуг', note: 'подскок, бант дыбом', loop: 1.6, start: (a) => a.play('notice'), tick: (a) => a.update(1 / 60, 0, 0) },
    {
      name: 'Разворот с заносом',
      note: 'упирается и сплющивается в ребро',
      loop: 2.4,
      tick: (a, t) => {
        const v = t < 1.1 ? 260 : -260;
        if (t >= 1.1 && t < 1.12 && a.state === 'move') a.play('skid');
        a.update(1 / 60, a.state === 'skid' ? 0 : v, 0);
        a.rig.x = Math.max(-60, Math.min(60, a.rig.x));
      },
    },
    { name: 'Устал', note: 'пыхтит крышкой, ножки проседают', loop: 4, start: (a) => (a.state = 'tired'), tick: (a) => a.update(1 / 60, 0, 0) },
    { name: 'Пойман', note: '«дохлый жучок»', loop: 1.6, start: (a) => a.play('caught'), tick: (a) => a.update(1 / 60, 0, 0) },
    { name: 'Радость', note: 'три подскока, бант крутится', loop: 2, start: (a) => a.play('joy'), tick: (a) => a.update(1 / 60, 0, 0) },
    { name: 'Появление', note: 'ножки раскладываются', loop: 2.6, start: (a) => a.play('spawn'), tick: (a) => a.update(1 / 60, 0, 0) },
    { name: 'Финал', note: 'значок 2027 из коробки', loop: 4.6, start: (a) => a.play('finale'), tick: (a) => a.update(1 / 60, 0, 0), badge: true },
  ];

  const live = [];

  function drawBadge(g, x, y, k, scale = 1) {
    if (k <= 0) return;
    g.save();
    g.translate(x, y);
    g.scale(scale * (0.4 + 0.6 * k), scale * (0.4 + 0.6 * k));
    g.globalAlpha = Math.min(1, k * 2);
    g.beginPath();
    g.arc(0, 0, 26, 0, Math.PI * 2);
    g.fillStyle = '#c4473d';
    g.fill();
    g.lineWidth = 2.4;
    g.strokeStyle = '#2c2a27';
    g.stroke();
    g.beginPath();
    g.arc(0, 0, 20, 0, Math.PI * 2);
    g.strokeStyle = '#fbfaf8';
    g.lineWidth = 1;
    g.setLineDash([2, 3]);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#fbfaf8';
    g.font = '19px "Buccaneer Cyr", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('2027', 0, 1);
    g.restore();
  }
  window.drawBadge2027 = drawBadge;

  function build() {
    sheet.innerHTML = '';
    live.length = 0;
    for (const cell of CELLS) {
      const div = document.createElement('div');
      div.className = 'cell';
      div.innerHTML = `<canvas width="340" height="340"></canvas><b>${cell.name}</b><span>${cell.note}</span>`;
      sheet.append(div);
      const rig = new GiftRig({ scale: 1.6, colorway, seed: 7 });
      const actor = new GiftActor(rig);
      actor.state = 'move';
      live.push({ cell, actor, canvas: div.querySelector('canvas'), t: 0 });
    }
    buildBoards();
  }

  function restart(l) {
    const rig = new GiftRig({ scale: 1.6, colorway, seed: 7 });
    l.actor = new GiftActor(rig);
    l.actor.state = 'move';
    rig.plantAll();
    l.t = 0;
    l.cell.start?.(l.actor);
  }

  function buildBoards() {
    boards.innerHTML = '';
    const list = [
      ['spawn', 'Появление'],
      ['notice', 'Испуг'],
      ['caught', 'Поимка'],
      ['joy', 'Радость'],
      ['jump', 'Прыжок в кнопку'],
      ['dive', 'Нырок в кнопку'],
      ['finale', 'Финал и значок'],
      ['vanish', 'Уход (ивент кончился)'],
    ];
    for (const [state, name] of list) {
      const frames = state === 'finale' ? 10 : 8;
      const W = 120;
      const H = 140;
      const wrap = document.createElement('div');
      wrap.className = 'boardrow';
      const dur = state === 'jump' ? 0.8 : GIFT_BEATS[state].dur;
      wrap.innerHTML = `<b>${name} · ${dur.toFixed(2)} с</b><span class="beats">${GIFT_BEATS[state].beats}</span><div class="scroller"><canvas class="strip" width="${W * frames}" height="${H}" style="min-width:${W * frames * 0.75}px"></canvas></div>`;
      boards.append(wrap);
      const cv = wrap.querySelector('canvas');
      const g = cv.getContext('2d');
      g.fillStyle = '#f4f3f0';
      g.fillRect(0, 0, cv.width, cv.height);
      const rig = new GiftRig({ scale: 0.95, colorway, seed: 7 });
      const actor = new GiftActor(rig);
      actor.state = 'move';
      rig.plantAll();
      for (let i = 0; i < 30; i++) actor.update(1 / 60, 0, 0);
      if (state === 'jump') actor.play('jump', { to: { x: 0, y: 0 }, height: 40, dur: 0.8 });
      else actor.play(state);
      let t = 0;
      for (let f = 0; f < frames; f++) {
        const at = (f / (frames - 1)) * dur;
        while (t < at - 1e-6) {
          actor.update(1 / 60, 0, 0);
          t += 1 / 60;
        }
        g.save();
        g.beginPath();
        g.rect(f * W, 0, W, H);
        g.clip();
        g.strokeStyle = '#dedbd6';
        g.beginPath();
        g.moveTo(f * W + 8, H - 22);
        g.lineTo(f * W + W - 8, H - 22);
        g.stroke();
        const ox = f * W + W / 2 - rig.x * rig.scale;
        rig.draw(g, ox, H - 22 - rig.y * rig.scale);
        if (state === 'finale') drawBadge(g, f * W + W / 2, H - 22 - 40 - 70 * Math.min(1, Math.max(0, (at - 1.2) / 0.8)), Math.min(1, Math.max(0, (at - 1.2) / 0.5)), 0.8);
        g.fillStyle = '#6e6e6e';
        g.font = '11px Inter, sans-serif';
        g.fillText(at.toFixed(2) + ' с', f * W + 6, H - 6);
        if (f) {
          g.strokeStyle = '#ece9e3';
          g.beginPath();
          g.moveTo(f * W + 0.5, 6);
          g.lineTo(f * W + 0.5, H - 6);
          g.stroke();
        }
        g.restore();
      }
    }
  }

  document.querySelectorAll('[data-color]').forEach((b) =>
    b.addEventListener('click', () => {
      colorway = b.dataset.color;
      document.querySelectorAll('[data-color]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      build();
    }),
  );

  let active = false;
  window.addEventListener('view', (e) => {
    active = e.detail === 'gift';
    if (active && !live.length) build();
  });

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (active && !document.hidden) {
      for (const l of live) {
        if (l.t === 0) restart(l);
        l.t += dt;
        const steps = Math.max(1, Math.round(dt * 60));
        for (let i = 0; i < steps; i++) l.cell.tick(l.actor, l.t);
        const g = l.canvas.getContext('2d');
        g.clearRect(0, 0, 340, 340);
        g.strokeStyle = '#dedbd6';
        g.beginPath();
        g.moveTo(20, 270);
        g.lineTo(320, 270);
        g.stroke();
        const rig = l.actor.rig;
        rig.draw(g, 170 - (l.cell.name === 'Бег' || l.cell.name === 'Шаг' || l.cell.name.startsWith('Разворот') ? 0 : rig.x * rig.scale), 270 - rig.y * rig.scale);
        if (l.cell.badge) {
          const t = l.actor.t;
          const k = l.actor.state === 'finale' ? Math.min(1, Math.max(0, (t - 1.2) / 0.5)) : 1;
          const rise = l.actor.state === 'finale' ? Math.min(1, Math.max(0, (t - 1.2) / 0.8)) : 1;
          drawBadge(g, 170, 270 - 60 - 110 * rise, k, 1.3);
        }
        if (l.t > l.cell.loop) l.t = 0;
      }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
