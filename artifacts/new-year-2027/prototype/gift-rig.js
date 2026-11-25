/*
 * The spider-legged gift: one procedural rig drawn on a 2D canvas, used on the home screen, on a
 * billboard in the room and on the storyboard. The body is a hand-drawn box (fixed wobble per seed),
 * six thin ink legs step on their own: each foot stays planted until it is too far from where it
 * wants to be, then swings over in an arc while its tripod partner group stands. So the feet never
 * slide, and the legs keep time with the body whatever speed it moves at.
 *
 * Units are pixels at scale 1; the rig's origin is the ground point under the body's centre.
 */
(function () {
  const INK = '#2c2a27';

  const COLORWAYS = {
    cranberry: { wrap: '#c4473d', wrapDark: '#a83a32', ribbon: '#f7f1e6', pattern: 'rgba(247,241,230,0.55)' },
    pine: { wrap: '#4f7a5e', wrapDark: '#41664e', ribbon: '#e8893a', pattern: 'rgba(244,243,240,0.4)' },
    paper: { wrap: '#fbfaf8', wrapDark: '#ebe8e2', ribbon: '#c4473d', pattern: 'rgba(44,42,39,0.35)' },
  };

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** A wobbly closed outline through the corners of a rectangle, the pen wandering a little. */
  function wobblyRect(r, w, h, amp) {
    const pts = [];
    const corners = [
      [-w / 2, -h],
      [w / 2, -h],
      [w / 2, 0],
      [-w / 2, 0],
    ];
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = corners[i];
      const [bx, by] = corners[(i + 1) % 4];
      const n = 5;
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const j = k === 0 ? 0.35 : 1;
        pts.push([ax + (bx - ax) * t + (r() - 0.5) * amp * j, ay + (by - ay) * t + (r() - 0.5) * amp * j]);
      }
    }
    return pts;
  }

  function smoothClosed(ctx, pts) {
    const n = pts.length;
    ctx.beginPath();
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let m = mid(pts[n - 1], pts[0]);
    ctx.moveTo(m[0], m[1]);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const q = mid(p, pts[(i + 1) % n]);
      ctx.quadraticCurveTo(p[0], p[1], q[0], q[1]);
    }
    ctx.closePath();
  }

  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /**
   * Six legs: three in the back row (drawn behind the box), three in the front row. `hip` is along
   * the box's bottom, `reach` how far out the foot rests, `depth` its vertical offset on screen
   * (front feet a little lower: nearer the viewer). Tripods: A = f0 b1 f2, B = b0 f1 b2.
   */
  const LEGS = [
    { row: 'b', hip: -16, reach: -40, depth: -5, group: 1 },
    { row: 'b', hip: 0, reach: -6, depth: -7, group: 0 },
    { row: 'b', hip: 16, reach: 34, depth: -5, group: 1 },
    { row: 'f', hip: -20, reach: -34, depth: 4, group: 0 },
    { row: 'f', hip: -2, reach: 4, depth: 6, group: 1 },
    { row: 'f', hip: 18, reach: 40, depth: 4, group: 0 },
  ];

  class GiftRig {
    constructor(opts = {}) {
      this.scale = opts.scale ?? 1;
      this.colors = COLORWAYS[opts.colorway ?? 'cranberry'];
      const r = rng(opts.seed ?? 7);
      this.W = 58;
      this.H = 44;
      this.bodyShape = wobblyRect(r, this.W, this.H, 2.4);
      this.lidShape = wobblyRect(r, this.W + 8, 12, 1.8);
      this.dots = Array.from({ length: 9 }, () => [(r() - 0.5) * (this.W - 14), -4 - r() * (this.H - 10), 1.3 + r() * 1.4]);
      // Pose: everything a state animates; the walker fills feet in.
      this.x = 0;
      this.y = 0;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1;
      this.turn = 1; // −1..1 squashes through 0 when the gift turns round
      this.lift = 30; // box bottom above the ground
      this.bob = 0;
      this.lean = 0;
      this.squash = 1;
      this.lid = 0; // 0 shut .. 1 open
      this.lidTilt = 0;
      this.eyes = 0;
      this.look = 0; // eyes left/right, −1..1
      this.blink = 0;
      this.bowSpin = 0;
      this.bowLag = 0;
      this.bowUp = 0; // bow loops stand up (alarm)
      this.legSpread = 1; // 0 = legs folded under the box
      this.legCurl = 0; // 1 = legs curled up (caught, dead-bug)
      this.hop = 0; // height off the ground
      this.alpha = 1;
      this.pant = 0;
      this.tremble = 0;
      this.lidFly = 0;
      this.lidSpin = 0;
      this.wave = 0; // one front leg raised and waving
      this.flat = 0; // folds flat like an empty paper box
      this.feet = LEGS.map((l) => ({ x: l.reach, y: l.depth, lift: 0, from: null, to: null, t: 1, dur: 0.16 }));
      this.planted = true;
      this.time = 0;
      this.stepSound = null;
    }

    /** Where a foot wants to be, given the velocity (it reaches ahead in the direction of travel). */
    footTarget(i, lead) {
      const l = LEGS[i];
      const s = this.legSpread;
      const reachX = l.reach * this.turn * s + this.vx * lead;
      return { x: this.x + reachX, y: this.y + l.depth * s + this.vy * lead };
    }

    /** Advances the walk: feet step in tripods, the body bobs with the number of feet in the air. */
    update(dt) {
      this.time += dt;
      const speed = Math.hypot(this.vx, this.vy);
      const lead = clamp(0.09 + speed / 4000, 0.09, 0.16);
      const stride = clamp(10 + speed * 0.05, 10, 34);
      const dur = clamp(0.2 - speed / 3000, 0.075, 0.2);
      const swinging = [0, 0];
      this.feet.forEach((f, i) => {
        if (f.t < 1) swinging[LEGS[i].group]++;
      });
      const airborne = this.hop > 0.5 || this.legSpread < 0.3 || this.legCurl > 0.3;
      this.feet.forEach((f, i) => {
        const g = LEGS[i].group;
        if (f.t < 1) {
          f.t = Math.min(1, f.t + dt / f.dur);
          const k = smooth(f.t);
          f.x = lerp(f.from.x, f.to.x, k);
          f.y = lerp(f.from.y, f.to.y, k);
          f.lift = Math.sin(Math.PI * f.t) * (6 + stride * 0.35);
          return;
        }
        const want = this.footTarget(i, lead);
        if (airborne) {
          // In the air the feet follow the body (tucked by the drawer).
          f.x = want.x;
          f.y = want.y;
          f.lift = 0;
          return;
        }
        const d = Math.hypot(want.x - f.x, want.y - f.y);
        const other = g === 0 ? 1 : 0;
        // A foot left far behind steps even out of turn: at a sprint the tripods overlap a little.
        if ((d > stride && swinging[other] === 0) || d > stride * 2.2) {
          f.from = { x: f.x, y: f.y };
          f.to = want;
          f.t = 0;
          f.dur = dur;
          swinging[g]++;
          if (this.stepSound) this.stepSound(i);
        }
      });
      const inAir = this.feet.filter((f) => f.t < 1).length;
      const target = inAir ? -1.8 - speed * 0.004 : 0;
      this.bob = lerp(this.bob, target, Math.min(1, dt * 22));
      // The bow trails the motion and settles (follow-through), wobbling once.
      const wantLag = clamp(-this.vx * 0.0016 * this.turn, -0.7, 0.7);
      this.bowLag = lerp(this.bowLag, wantLag, Math.min(1, dt * 8));
      if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * 7);
      else if (Math.random() < dt * 0.35) this.blink = 1;
    }

    /** Snaps every foot under the body (after a teleport, a jump landing). */
    plantAll() {
      this.feet.forEach((f, i) => {
        const w = this.footTarget(i, 0);
        f.x = w.x;
        f.y = w.y;
        f.t = 1;
        f.lift = 0;
      });
    }

    draw(ctx, ox = 0, oy = 0) {
      const s = this.scale;
      ctx.save();
      ctx.globalAlpha = this.alpha;
      ctx.translate(ox, oy);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const tremble = this.tremble ? Math.sin(this.time * 70) * this.tremble * 1.2 : 0;
      const bx = this.x + tremble;
      const by = this.y - this.hop;
      const bottom = -(this.lift * (0.35 + 0.65 * this.legSpread) + this.bob) * this.squash;

      // shadow
      ctx.save();
      ctx.globalAlpha = this.alpha * 0.13 * clamp(1 - this.hop / 140, 0.3, 1);
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(this.x * s, this.y * s, 40 * s * (1 - this.hop / 400), 8 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const hipOf = (i) => {
        const l = LEGS[i];
        const hx = l.hip * this.turn;
        const c = Math.cos(this.lean);
        const sn = Math.sin(this.lean);
        const px = hx * c;
        const py = hx * sn;
        return { x: bx + px, y: by + bottom + py - 2 };
      };
      const drawLeg = (i, back) => {
        if (this.legSpread < 0.04 && this.legCurl < 0.05) return;
        const l = LEGS[i];
        const f = this.feet[i];
        const hip = hipOf(i);
        let fx = f.x;
        let fy = f.y - f.lift;
        if (i === 5 && this.wave > 0) {
          const w = this.wave;
          fx = lerp(fx, hip.x + 22 * this.turn + Math.sin(this.time * 14) * 6, w);
          fy = lerp(fy, hip.y - 34, w);
        }
        if (this.hop > 0.5 || this.legSpread < 1 || this.legCurl > 0) {
          // tuck towards the hip when airborne / folded / curled
          const tuck = Math.max(clamp(this.hop / 30, 0, 0.6), 1 - this.legSpread, this.legCurl * 0.85);
          const hang = { x: hip.x + l.reach * 0.55 * this.turn, y: hip.y + 16 };
          const curl = { x: hip.x + l.reach * 0.5 * this.turn, y: hip.y - 34 };
          const tgt = this.legCurl > 0 ? curl : hang;
          fx = lerp(fx, tgt.x, tuck);
          fy = lerp(fy, tgt.y, tuck);
        }
        // the knee rises high and outward: the spider's silhouette
        const mx = (hip.x + fx) / 2;
        const out = Math.sign(fx - hip.x || l.reach * this.turn) * 6;
        const kneeH = 22 + Math.abs(fx - hip.x) * 0.15 - this.legCurl * 10;
        const kx = mx + out;
        const ky = Math.min(hip.y, fy) - kneeH * (0.6 + 0.4 * this.legSpread);
        ctx.strokeStyle = INK;
        ctx.globalAlpha = this.alpha * (back ? 0.75 : 1);
        ctx.lineWidth = (back ? 1.7 : 2.1) * s;
        ctx.beginPath();
        ctx.moveTo(hip.x * s, hip.y * s);
        ctx.quadraticCurveTo((hip.x + (kx - hip.x) * 1.15) * s, (ky - 3) * s, kx * s, ky * s);
        ctx.quadraticCurveTo((kx + (fx - kx) * 0.2) * s, (ky + (fy - ky) * 0.1) * s, fx * s, fy * s);
        ctx.stroke();
        // a tiny pointed tip
        ctx.lineWidth = 1.2 * s;
        ctx.beginPath();
        ctx.moveTo(fx * s, fy * s);
        ctx.lineTo((fx + out * 0.25) * s, (fy + 2.5) * s);
        ctx.stroke();
        // knee joint: a dot, so it reads as jointed at a glance
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(kx * s, ky * s, 1.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = this.alpha;
      };

      for (let i = 0; i < 3; i++) drawLeg(i, true);

      // body
      ctx.save();
      ctx.translate(bx * s, (by + bottom) * s);
      ctx.rotate(this.lean);
      ctx.scale(s * Math.max(0.12, Math.abs(this.turn)) * (2 - this.squash) * (1 + this.flat * 0.4), s * this.squash * (1 - this.flat * 0.85));
      const c = this.colors;
      smoothClosed(ctx, this.bodyShape);
      ctx.fillStyle = c.wrap;
      ctx.fill();
      // shading on the far side: flat, one tone darker
      ctx.save();
      ctx.clip();
      ctx.fillStyle = c.wrapDark;
      ctx.fillRect(this.W / 2 - 10, -this.H - 4, 14, this.H + 8);
      ctx.fillStyle = c.pattern;
      for (const [dx, dy, r] of this.dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // ribbon band
      ctx.fillStyle = c.ribbon;
      ctx.fillRect(-5, -this.H - 2, 10, this.H + 4);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      smoothClosed(ctx, this.bodyShape);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-5, -this.H + 1);
      ctx.lineTo(-5, -1);
      ctx.moveTo(5, -this.H + 1);
      ctx.lineTo(5, -1);
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // the gap under the lid: dark, with the two glints of eyes
      const open = this.lid * 12 + this.pant * (0.5 + 0.5 * Math.sin(this.time * 26)) * 5;
      if (open > 0.5) {
        ctx.fillStyle = '#1d1b19';
        ctx.beginPath();
        ctx.moveTo(-this.W / 2 + 2, -this.H);
        ctx.lineTo(this.W / 2 - 2, -this.H);
        ctx.lineTo(this.W / 2 - 4 + this.lidTilt * 4, -this.H - open);
        ctx.lineTo(-this.W / 2 + 4, -this.H - open * (1 - this.lidTilt * 0.6));
        ctx.closePath();
        ctx.fill();
        const eyeOpen = clamp(this.eyes, 0, 1) * (1 - this.blink);
        if (eyeOpen > 0.05 && open > 3) {
          ctx.fillStyle = '#fbfaf8';
          for (const ex of [-9, 9]) {
            ctx.beginPath();
            ctx.ellipse(ex + this.look * 5, -this.H - open * 0.5, 2.6, Math.max(0.3, 2.6 * eyeOpen * Math.min(1, open / 8)), 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // lid
      ctx.save();
      ctx.translate(this.lidFly * 0.25, -this.H - open - this.lidFly);
      ctx.rotate(-this.lidTilt * 0.25 + this.lidSpin);
      smoothClosed(ctx, this.lidShape);
      ctx.fillStyle = c.wrap;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = c.ribbon;
      ctx.fillRect(-5, -14, 10, 16);
      ctx.restore();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      smoothClosed(ctx, this.lidShape);
      ctx.stroke();

      // bow: two loops and two tails, trailing behind the motion, spinning on joy
      ctx.translate(0, -12);
      ctx.rotate(this.bowLag + Math.sin(this.bowSpin) * 0.4);
      const up = this.bowUp;
      const loop = (side) => {
        ctx.save();
        ctx.scale(side, 1);
        ctx.rotate(-0.15 - up * 0.7 + Math.sin(this.time * 3 + side) * 0.04);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(6, -14, 22, -16, 20, -4);
        ctx.bezierCurveTo(18, 4, 6, 2, 0, 0);
        ctx.fillStyle = c.ribbon;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = INK;
      const tail = (side) => {
        ctx.save();
        ctx.scale(side, 1);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(7, 6 + this.bowLag * 6 * side, 6 + up * 2, 12);
        ctx.lineTo(10 + up * 2, 10);
        ctx.quadraticCurveTo(8, 4, 2, 0);
        ctx.fillStyle = c.ribbon;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };
      tail(-1);
      tail(1);
      loop(-1);
      loop(1);
      ctx.beginPath();
      ctx.ellipse(0, -1, 4.2, 3.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = c.ribbon;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.restore();

      for (let i = 3; i < 6; i++) drawLeg(i, false);
      ctx.restore();
    }
  }

  window.GiftRig = GiftRig;
  window.GIFT_COLORWAYS = COLORWAYS;
  window.giftEase = { smooth, lerp, clamp };
})();
