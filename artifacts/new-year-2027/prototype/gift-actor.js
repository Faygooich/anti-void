/*
 * The gift's states over the rig: each state is a short beat sheet that sets the pose over time.
 * Moving states (idle/walk/run/tired) take their velocity from the world (home steering or the
 * room's flee brain); one-shot states (spawn, notice, caught, joy, jump, dive, finale) play
 * through and hand back with `onDone`. Transitions blend: every pose channel eases towards the
 * state's wish, so switching never snaps.
 */
(function () {
  const { smooth, lerp, clamp } = window.giftEase;
  const seg = (t, a, b) => smooth((t - a) / (b - a));
  const bump = (t, a, b) => Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1));

  /** Beat sheets, seconds. Kept next to the code so the storyboard and the docs agree. */
  const BEATS = {
    spawn: { dur: 1.5, beats: '0.00-0.30 коробка сидит без ножек · 0.30-0.50 дрожит · 0.50-0.95 ножки раскладываются по одной, корпус встаёт с перелётом · 0.95-1.25 крышка приподнимается, глазки смотрят влево-вправо · 1.25-1.50 крышка прикрывается' },
    notice: { dur: 0.5, beats: '0.00-0.12 присед (squash 0.88) · 0.12-0.28 подскок 14 px, бант дыбом, крышка хлопает, глаза широко · 0.28-0.50 приземление с осадкой и сразу в бег' },
    skid: { dur: 0.3, beats: '0.00-0.12 откидывается назад, ножки упираются · 0.12-0.30 выпрямляется, бант догоняет' },
    caught: { dur: 0.7, beats: '0.00-0.12 замирает, ножки поджаты «дохлым жучком», маленький подскок · 0.12-0.70 дрожит, крышка закрыта' },
    joy: { dur: 1.3, beats: '0.00-0.15 ножки расправляются · 0.15-0.45 / 0.45-0.75 / 0.75-1.0 три подскока, всё ниже · бант делает оборот · крышка хлопает на каждом' },
    jump: { dur: 0.8, beats: '0.00-0.18 присед-предвкушение · 0.18-0.68 полёт по дуге, ножки поджаты, наклон по ходу · 0.68-0.80 приземление с осадкой' },
    dive: { dur: 0.55, beats: '0.00-0.15 осадка на кнопке · 0.15-0.55 ныряет внутрь: сжимается и тает' },
    finale: { dur: 3.6, beats: '0.0-0.6 садится, тянет ленту передней ножкой · 0.6-0.9 бант развязывается · 0.9-1.2 крышка слетает с вращением · 1.2-2.0 изнутри поднимается значок 2027 и бумажные снежинки · 2.0-2.8 машет ножкой · 2.8-3.6 складывается плоско и улетает снежинкой' },
    vanish: { dur: 0.9, beats: '0.00-0.25 присед · 0.25-0.90 закапывается в снег: опускается и тает' },
  };

  class GiftActor {
    constructor(rig) {
      this.rig = rig;
      this.state = 'idle';
      this.t = 0;
      this.onDone = null;
      this.jumpFrom = null;
      this.jumpTo = null;
      this.gag = 0;
      this.gagT = 4;
      this.reduced = false;
    }

    play(state, opts = {}) {
      this.state = state;
      this.t = 0;
      this.onDone = opts.onDone ?? null;
      if (state === 'jump') {
        this.jumpFrom = { x: this.rig.x, y: this.rig.y };
        this.jumpTo = opts.to;
        this.jumpH = opts.height ?? 80;
        BEATS.jump.dur = opts.dur ?? 0.8;
      }
    }

    get busy() {
      return !['idle', 'move', 'tired'].includes(this.state);
    }

    /** `vx, vy`: wanted velocity from the world (px/s); ignored by one-shot states. */
    update(dt, vx = 0, vy = 0) {
      const r = this.rig;
      this.t += dt;
      const t = this.t;
      const ease = (ch, v, k = 12) => (r[ch] = lerp(r[ch], v, Math.min(1, dt * k)));
      const def = BEATS[this.state];
      let moving = false;

      switch (this.state) {
        case 'spawn': {
          r.vx = r.vy = 0;
          r.legSpread = seg(t, 0.5, 0.95);
          r.tremble = bump(t, 0.3, 0.5) * 1;
          r.lift = 30 * (seg(t, 0.5, 0.95) + 0.12 * bump(t, 0.8, 1.15));
          r.lid = 0.7 * seg(t, 0.95, 1.1) * (1 - 0.6 * seg(t, 1.25, 1.5));
          r.eyes = seg(t, 1.0, 1.1);
          r.look = t > 1.05 && t < 1.25 ? Math.sin((t - 1.05) * 30) : 0;
          break;
        }
        case 'idle':
        case 'move':
        case 'tired': {
          moving = true;
          const speed = Math.hypot(vx, vy);
          r.vx = vx;
          r.vy = vy;
          r.x += vx * dt;
          r.y += vy * dt;
          if (Math.abs(vx) > 18 && Math.sign(vx) !== r.facing) r.facing = Math.sign(vx);
          ease('turn', r.facing, 16);
          const tired = this.state === 'tired';
          ease('lean', clamp(vx * 0.0005, -0.22, 0.22), 10);
          ease('lift', tired ? 20 : speed > 260 ? 26 : 30, 6);
          ease('pant', tired ? 1 : 0, 4);
          ease('legSpread', 1, 8);
          ease('legCurl', 0, 10);
          ease('bowUp', speed > 300 ? 0.25 : 0, 5);
          ease('squash', 1 + Math.sin(r.time * 3.1) * (speed < 20 ? 0.015 : 0), 10);
          // Lid: peeks when standing (breathing), half-open and watchful when running.
          let lid = speed < 20 ? 0.18 + Math.sin(r.time * 2.2) * 0.06 : 0.3;
          let eyes = 1;
          let look = clamp(vx / 300, -1, 1);
          // Idle gags: a peek round, a nervous tap.
          if (speed < 20 && !tired && !this.reduced) {
            this.gagT -= dt;
            if (this.gagT <= 0) {
              this.gag = 1.4;
              this.gagT = 4 + Math.random() * 4;
            }
            if (this.gag > 0) {
              this.gag -= dt;
              const g = 1.4 - this.gag;
              lid = 0.2 + 0.6 * bump(g, 0, 1.4);
              look = Math.sin(g * 5);
            }
          }
          ease('lid', tired ? 0.15 : lid, 8);
          ease('eyes', eyes, 8);
          ease('look', look, 10);
          ease('hop', 0, 12);
          ease('alpha', 1, 6);
          ease('tremble', 0, 8);
          break;
        }
        case 'notice': {
          r.vx = r.vy = 0;
          r.squash = 1 - 0.12 * bump(t, 0, 0.24) + 0.06 * bump(t, 0.12, 0.28) - 0.08 * bump(t, 0.28, 0.5);
          r.hop = 14 * bump(t, 0.12, 0.34);
          r.bowUp = bump(t, 0.1, 0.5);
          r.lid = 0.9 * bump(t, 0.1, 0.4);
          r.eyes = 1;
          r.look = 0;
          break;
        }
        case 'skid': {
          r.vx = r.vx * Math.max(0, 1 - dt * 8);
          r.x += r.vx * dt;
          r.lean = -r.facing * 0.25 * bump(t, 0, 0.3);
          r.squash = 1 - 0.05 * bump(t, 0, 0.3);
          break;
        }
        case 'caught': {
          r.vx = r.vy = 0;
          r.legCurl = seg(t, 0, 0.12);
          r.hop = 8 * bump(t, 0, 0.2);
          r.lid = 0;
          r.eyes = 0;
          r.tremble = t > 0.12 ? 0.8 : 0;
          r.bowUp = 1 * seg(t, 0, 0.12);
          r.lean = 0;
          break;
        }
        case 'joy': {
          r.vx = r.vy = 0;
          r.legCurl = 1 - seg(t, 0, 0.15);
          r.tremble = 0;
          r.hop = 16 * bump(t, 0.15, 0.45) + 11 * bump(t, 0.45, 0.75) + 6 * bump(t, 0.75, 1.0);
          r.squash = 1 - 0.1 * (bump(t, 0.4, 0.5) + bump(t, 0.7, 0.8) + bump(t, 0.95, 1.05));
          r.bowSpin = Math.PI * 2 * seg(t, 0.15, 1.0);
          r.bowUp = 0.6 * (1 - seg(t, 0.9, 1.3));
          r.lid = 0.25 + 0.5 * Math.abs(Math.sin(t * 10));
          r.eyes = 1;
          r.look = Math.sin(t * 6) * 0.6;
          break;
        }
        case 'jump': {
          const d = BEATS.jump.dur;
          const a = 0.18;
          const land = d - 0.12;
          r.squash = 1 - 0.15 * bump(t, 0, a + 0.04) - 0.13 * bump(t, land - 0.02, d);
          const k = seg(t, a, land);
          const f = this.jumpFrom;
          const to = this.jumpTo;
          r.x = lerp(f.x, to.x, k);
          r.y = lerp(f.y, to.y, k);
          r.hop = Math.sin(Math.PI * clamp((t - a) / (land - a), 0, 1)) * this.jumpH;
          r.vx = (to.x - f.x) / d;
          if (Math.abs(r.vx) > 5) r.facing = Math.sign(r.vx);
          r.turn = r.facing;
          r.lean = r.facing * 0.3 * bump(t, a, land);
          r.bowUp = 0.5 * bump(t, a, land);
          r.lid = 0.3;
          if (t >= land && t - dt < land) r.plantAll();
          break;
        }
        case 'dive': {
          r.squash = 1 - 0.25 * bump(t, 0, 0.3);
          r.flat = 0;
          r.alpha = 1 - seg(t, 0.2, 0.55);
          r.hop = -14 * seg(t, 0.15, 0.55);
          r.legSpread = 1 - seg(t, 0.05, 0.3);
          break;
        }
        case 'vanish': {
          r.vx = r.vy = 0;
          r.squash = 1 - 0.12 * bump(t, 0, 0.25);
          r.hop = -24 * seg(t, 0.25, 0.9);
          r.alpha = 1 - seg(t, 0.35, 0.9);
          r.legSpread = 1 - seg(t, 0.2, 0.6);
          break;
        }
        case 'finale': {
          r.vx = r.vy = 0;
          r.legCurl = 0;
          r.tremble = 0;
          r.lift = lerp(30, 20, seg(t, 0, 0.4));
          r.wave = bump(t, 0.2, 0.9) * 0.7 + bump(t, 2.0, 2.8);
          r.bowUp = seg(t, 0.6, 0.9);
          r.bowSpin = 4 * seg(t, 0.6, 0.9);
          r.lidFly = 220 * seg(t, 0.9, 1.5);
          r.lidSpin = 3 * seg(t, 0.9, 1.5);
          r.lid = seg(t, 0.85, 0.95);
          r.eyes = 1;
          r.look = t > 1.2 && t < 2.0 ? -0.3 : 0;
          r.legSpread = 1 - seg(t, 2.7, 3.0);
          r.flat = seg(t, 2.8, 3.2);
          r.hop = 60 * seg(t, 3.0, 3.6);
          r.alpha = 1 - seg(t, 3.0, 3.6);
          break;
        }
      }
      if (!moving) {
        r.x += 0;
      }
      r.update(dt);
      if (def && t >= def.dur && this.state !== 'idle') {
        const done = this.onDone;
        this.onDone = null;
        this.state = 'move';
        this.t = 0;
        if (done) done();
      }
    }
  }

  window.GiftActor = GiftActor;
  window.GIFT_BEATS = BEATS;
})();
