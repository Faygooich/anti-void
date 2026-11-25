/*
 * The room catch, in three.js like the game. Snow on surfaces is a shader-only change: the floor
 * gets an uneven cover with drifts along the walls, the walls' feet a drift, and every cut-out
 * picture a cap on its top edge (where an opaque pixel has transparency just above it). Falling
 * snow is one Points field. The gift is a billboard whose canvas is the same rig as on the home
 * screen; its feet step by the on-screen motion, so the legs keep time in 3D too.
 */
(function () {
  if (!window.THREE) return;
  const THREE = window.THREE;
  const { GiftRig, GiftActor } = window;
  const host = document.getElementById('room-device');
  const statusEl = document.getElementById('room-status');
  const SIZES = { small: 4, mid: 8, big: 18 };
  const TUNE = { catchRadius: 1.6, notice: 3.0, walk: 0.8, run: 3.9, runTired: 2.6, matia: 3.2, dash: 1.3, dashes: 3, tired: 2.6, leash: 7, comeTo: 4.5, minAge: 3 };

  let renderer, scene, camera, clock;
  let N = 8;
  let snowOn = 1;
  let phone = false;
  let active = false;
  let uniforms = { uSnow: { value: 1 }, uTime: { value: 0 }, uHalf: { value: 4 } };
  let objects = [];
  let matia, gift, giftTex, giftCanvas, actor, points;
  let keys = {};
  let joy = { x: 0, y: 0 };
  let phase = 'chase';
  let giftState = { x: 2, z: 2, vx: 0, vz: 0, mode: 'idle', dashT: 0, dashes: 0, tiredT: 0, chaseT: 0, born: 0, hopT: -1, hopFrom: null, hopTo: null };
  let toastEl, awardEl;

  const NOISE = /* glsl */ `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
  float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5; } return s; }`;

  function floorMaterial() {
    return new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE}
      uniform float uSnow; uniform float uTime; uniform float uHalf; varying vec3 vW;
      void main(){
        vec3 paper = vec3(0.93,0.925,0.91);
        // faint tile lines of a drawn floor
        vec2 g = abs(fract(vW.xz) - 0.5);
        paper *= 1.0 - 0.05 * (1.0 - smoothstep(0.47, 0.5, max(g.x, g.y)) * 0.0) * step(0.485, max(g.x, g.y));
        float n = fbm(vW.xz * 1.1);
        // drifts gather along the two far walls and in the corner
        float dWall = min(vW.x + uHalf, vW.z + uHalf);
        float drift = smoothstep(1.6, 0.0, dWall) * 0.55;
        float cover = smoothstep(0.42, 0.62, n + drift + 0.08);
        float edge = smoothstep(0.42, 0.5, n + drift + 0.08) - cover;
        vec3 snow = mix(vec3(0.87,0.9,0.94), vec3(1.0), smoothstep(0.0, 1.0, n + drift));
        // a few glints that come and go
        float tw = step(0.996, h21(floor(vW.xz * 40.0))) * (0.5 + 0.5 * sin(uTime * 3.0 + h21(floor(vW.xz * 40.0)) * 40.0));
        snow += tw * 0.15;
        vec3 c = mix(paper, snow, cover * uSnow);
        c = mix(c, vec3(0.74,0.76,0.79), edge * uSnow * 0.6);
        gl_FragColor = vec4(c, 1.0);
      }`,
    });
  }

  function wallMaterial(shade) {
    return new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uShade: { value: shade } },
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE}
      uniform float uSnow; uniform float uShade; varying vec3 vW;
      void main(){
        vec3 c = vec3(0.95,0.945,0.935) * uShade;
        float along = vW.x + vW.z;
        float h = 0.18 + 0.22 * fbm(vec2(along * 0.9, 1.7));
        float s = smoothstep(h + 0.02, h - 0.02, vW.y);
        float line = smoothstep(h + 0.035, h + 0.015, vW.y) - s;
        c = mix(c, vec3(1.0), s * uSnow);
        c = mix(c, vec3(0.72,0.72,0.72), line * uSnow * 0.7);
        gl_FragColor = vec4(c, 1.0);
      }`,
    });
  }

  /** A cut-out picture: its colours, and snow capping its top edges. */
  function pictureMaterial(tex, w, h) {
    return new THREE.ShaderMaterial({
      uniforms: { ...uniforms, map: { value: tex }, uTexel: { value: new THREE.Vector2(1 / w, 1 / h) } },
      transparent: true,
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `${NOISE}
      uniform sampler2D map; uniform vec2 uTexel; uniform float uSnow; varying vec2 vUv; varying vec3 vW;
      void main(){
        vec4 c = texture2D(map, vUv);
        if (c.a < 0.5) discard;
        // cap thickness wanders along the edge: 4..11 texels
        float k = mix(4.0, 11.0, fbm(vec2(vUv.x * 9.0, 3.1)));
        float open = 0.0;
        float under = 0.0;
        for (int i = 1; i <= 12; i++) {
          float fi = float(i);
          float a = texture2D(map, vUv + vec2(0.0, fi * uTexel.y)).a;
          if (fi <= k && a < 0.5) open = 1.0;
          if (fi > k && fi <= k + 1.6 && a < 0.5) under = 1.0;
        }
        vec3 col = c.rgb;
        col = mix(col, vec3(0.6), under * (1.0 - open) * uSnow * 0.8);
        col = mix(col, mix(vec3(0.88,0.91,0.95), vec3(1.0), vUv.y), open * uSnow);
        gl_FragColor = vec4(col, 1.0);
      }`,
    });
  }

  function drawThing(kind) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.lineWidth = 5;
    g.strokeStyle = '#2c2a27';
    g.lineJoin = 'round';
    const P = window.Paper.COLORS;
    if (kind === 'chair') {
      g.fillStyle = '#c9894f';
      g.beginPath();
      g.roundRect(48, 40, 160, 120, 24);
      g.fill();
      g.stroke();
      g.fillStyle = '#e1a86c';
      g.beginPath();
      g.roundRect(30, 140, 196, 56, 18);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(52, 196);
      g.lineTo(46, 250);
      g.moveTo(204, 196);
      g.lineTo(210, 250);
      g.stroke();
    } else if (kind === 'lamp') {
      g.fillStyle = P.lav;
      g.beginPath();
      g.moveTo(80, 30);
      g.lineTo(176, 30);
      g.lineTo(206, 100);
      g.lineTo(50, 100);
      g.closePath();
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(128, 100);
      g.lineTo(128, 236);
      g.stroke();
      g.beginPath();
      g.ellipse(128, 240, 50, 12, 0, 0, Math.PI * 2);
      g.fillStyle = '#55524d';
      g.fill();
      g.stroke();
    } else if (kind === 'crate') {
      g.fillStyle = '#d8b48a';
      g.fillRect(40, 70, 176, 180);
      g.strokeRect(40, 70, 176, 180);
      g.beginPath();
      g.moveTo(40, 70);
      g.lineTo(216, 250);
      g.moveTo(216, 70);
      g.lineTo(40, 250);
      g.lineWidth = 3;
      g.stroke();
    } else if (kind === 'shelf') {
      g.fillStyle = '#ffffff';
      g.fillRect(36, 8, 184, 244);
      g.strokeRect(36, 8, 184, 244);
      for (const y of [70, 132, 194]) {
        g.beginPath();
        g.moveTo(36, y);
        g.lineTo(220, y);
        g.stroke();
      }
      const books = [P.cranberry, P.pine, P.tangerine, P.lav, '#55524d'];
      let x = 48;
      for (let i = 0; i < 8; i++) {
        const w = 14 + (i % 3) * 6;
        g.fillStyle = books[i % 5];
        g.fillRect(x, 70 - 44 - (i % 2) * 6, w, 44 + (i % 2) * 6);
        g.lineWidth = 2;
        g.strokeRect(x, 70 - 44 - (i % 2) * 6, w, 44 + (i % 2) * 6);
        x += w + 4;
      }
      g.lineWidth = 5;
    } else if (kind === 'frame') {
      g.fillStyle = '#ffffff';
      g.fillRect(20, 50, 216, 156);
      g.strokeRect(20, 50, 216, 156);
      g.fillStyle = P.lav;
      g.fillRect(40, 70, 176, 116);
      g.fillStyle = P.pine;
      g.beginPath();
      g.moveTo(40, 186);
      g.lineTo(110, 110);
      g.lineTo(160, 160);
      g.lineTo(190, 130);
      g.lineTo(216, 186);
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    return t;
  }

  function billboard(kind, x, z, w, h, r) {
    const tex = drawThing(kind);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), pictureMaterial(tex, 256, 256));
    m.position.set(x, h / 2, z);
    m.userData.r = r;
    m.userData.kind = kind;
    scene.add(m);
    objects.push(m);
    return m;
  }

  function build() {
    host.querySelectorAll('canvas, .toast, .award').forEach((n) => n.remove());
    host.className = 'device' + (phone ? ' phone touch' : '');
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setClearColor(0xf4f3f0);
    host.prepend(renderer.domElement);
    Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none' });
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    clock = new THREE.Clock();
    objects = [];
    uniforms.uHalf.value = N / 2;
    const half = N / 2;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(N, N), floorMaterial());
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const wallH = 3;
    const w1 = new THREE.Mesh(new THREE.PlaneGeometry(N, wallH), wallMaterial(1.0));
    w1.position.set(0, wallH / 2, -half);
    scene.add(w1);
    const w2 = new THREE.Mesh(new THREE.PlaneGeometry(N, wallH), wallMaterial(0.93));
    w2.rotation.y = Math.PI / 2;
    w2.position.set(-half, wallH / 2, 0);
    scene.add(w2);
    // things, spread by room size
    const k = N / 8;
    billboard('chair', -1.6 * k, -1.2 * k, 1.1, 1.1, 0.5);
    billboard('lamp', 1.9 * k, -2.3 * k, 0.8, 1.6, 0.3);
    billboard('crate', 1.2 * k, 1.4 * k, 0.9, 0.9, 0.45);
    billboard('shelf', -2.6 * k, 2.0 * k, 1.1, 1.8, 0.5);
    if (N >= 8) billboard('crate', -0.5 * k, 2.9 * k, 0.7, 0.7, 0.35);
    const fr = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), pictureMaterial(drawThing('frame'), 256, 256));
    fr.position.set(0.4 * k, 1.8, -half + 0.01);
    scene.add(fr);
    // falling snow: one Points field over the room
    const count = Math.min(phone ? 500 : 1500, Math.round(N * N * 3 * 3 * 0.6));
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos.set([Math.random() * N - half, Math.random() * 3, Math.random() * N - half], i * 3);
      seed[i] = Math.random();
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    pg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    points = new THREE.Points(
      pg,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uScale: { value: 600 } },
        transparent: true,
        depthWrite: false,
        vertexShader: `uniform float uTime; uniform float uHalf; uniform float uScale; attribute float seed; varying float vS;
          void main(){ vec3 p = position; p.y = mod(p.y - uTime * (0.7 + 0.5*seed), 3.0);
            p.x += sin(uTime*(0.6+seed)+seed*6.28)*0.3; p.z += cos(uTime*(0.5+seed)+seed*9.0)*0.3;
            vS = seed; vec4 mv = viewMatrix*modelMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = (0.05+0.06*seed)*uScale/max(0.1,-mv.z); }`,
        fragmentShader: `uniform float uSnow; varying float vS; void main(){ vec2 q = gl_PointCoord*2.0-1.0; float r = length(q); if (r>1.0) discard;
          float a = 1.0 - smoothstep(0.55, 1.0, r); vec3 c = mix(vec3(1.0), vec3(0.75), smoothstep(0.6, 0.95, r)); gl_FragColor = vec4(c, a * uSnow); }`,
      }),
    );
    scene.add(points);
    // the Матия
    const mc = document.createElement('canvas');
    mc.width = 128;
    mc.height = 184;
    window.Paper.drawMatia(mc, 0);
    const mt = new THREE.CanvasTexture(mc);
    matia = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.08), new THREE.MeshBasicMaterial({ map: mt, transparent: true, alphaTest: 0.5 }));
    matia.position.set(-0.5 * k, 0.54, 0.4 * k);
    scene.add(matia);
    // the gift: a canvas taller than the box, so the badge can rise out of it
    giftCanvas = document.createElement('canvas');
    giftCanvas.width = 256;
    giftCanvas.height = 384;
    giftTex = new THREE.CanvasTexture(giftCanvas);
    gift = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.35), new THREE.MeshBasicMaterial({ map: giftTex, transparent: true, depthWrite: false }));
    scene.add(gift);
    const rig = new GiftRig({ scale: 1.5, seed: 7 });
    actor = new GiftActor(rig);
    rig.plantAll();
    giftState = { x: 1.6 * k, z: -0.6 * k, vx: 0, vz: 0, mode: 'idle', dashT: 0, dashes: 0, tiredT: 0, chaseT: 0, born: performance.now(), hopT: -1 };
    actor.play('spawn');
    phase = 'chase';
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    host.append(toastEl);
    awardEl = document.createElement('div');
    awardEl.className = 'award';
    awardEl.innerHTML = '<div class="card"><canvas width="140" height="140" style="width:84px;height:84px"></canvas><b>2027</b><span>С новым годом d;)</span><span class="tiny">Значок прилетит на твою табличку профиля.</span></div>';
    host.append(awardEl);
    window.drawBadge2027(awardEl.querySelector('canvas').getContext('2d'), 70, 70, 1, 2.4);
    statusEl.textContent = phone ? 'Джойстик слева внизу, тап по подарку, когда Матия рядом.' : 'Иди к подарку: WASD или стрелки, клик по подарку, когда Матия рядом.';
    resize();
    renderer.domElement.addEventListener('pointerdown', onTap);
  }

  function resize() {
    if (!renderer) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const dist = N * 1.55 + 4;
    camera.position.set(dist * 0.62, dist * 0.78, dist * 0.62);
    camera.lookAt(0, 0.4, 0);
    camera.updateProjectionMatrix();
    points.material.uniforms.uScale.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('on');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.remove('on'), 1600);
  }

  function onTap(e) {
    if (phase !== 'chase') return;
    const r = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, camera);
    const hitBox = ray.intersectObject(gift)[0];
    // the box only, not the empty canvas above it; a finger gets a bigger target
    if (!hitBox || hitBox.uv.y < 0.06 || hitBox.uv.y > (e.pointerType === 'mouse' ? 0.56 : 0.64)) return;
    const d = Math.hypot(matia.position.x - giftState.x, matia.position.z - giftState.z);
    if (d > TUNE.catchRadius) {
      toast('Подойди ближе');
      if (!actor.busy) actor.play('notice');
      return;
    }
    if (performance.now() - giftState.born < TUNE.minAge * 1000) return;
    phase = 'caught';
    statusEl.textContent = 'Пойман! Сервер проверил время, шаг и расстояние, выдаёт значок.';
    actor.play('caught', {
      onDone: () =>
        actor.play('joy', {
          onDone: () =>
            actor.play('finale', {
              onDone: () => {
                phase = 'done';
                awardEl.classList.add('on');
                statusEl.textContent = 'Значок «2027» выдан. Дальше обычная сцена награды игры.';
              },
            }),
        }),
    });
  }

  // ── input ──
  window.addEventListener('keydown', (e) => {
    if (!active) return;
    keys[e.key.toLowerCase()] = true;
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => (keys[e.key.toLowerCase()] = false));
  const joyEl = document.getElementById('joy');
  joyEl.addEventListener('pointerdown', (e) => {
    joyEl.setPointerCapture(e.pointerId);
    moveJoy(e);
  });
  joyEl.addEventListener('pointermove', (e) => e.buttons && moveJoy(e));
  joyEl.addEventListener('pointerup', () => {
    joy = { x: 0, y: 0 };
    joyEl.firstElementChild.style.transform = '';
  });
  function moveJoy(e) {
    const r = joyEl.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    joy = { x, y };
    joyEl.firstElementChild.style.transform = `translate(${x * 33}px, ${y * 33}px)`;
  }

  function collide(p, rad) {
    const half = N / 2 - 0.35;
    for (const o of objects) {
      const dx = p.x - o.position.x;
      const dz = p.z - o.position.z;
      const d = Math.hypot(dx, dz);
      const min = o.userData.r + rad;
      if (d < min && d > 1e-4) {
        p.x = o.position.x + (dx / d) * min;
        p.z = o.position.z + (dz / d) * min;
      }
    }
    p.x = Math.max(-half, Math.min(half, p.x));
    p.z = Math.max(-half, Math.min(half, p.z));
  }

  function free(x, z) {
    const half = N / 2 - 0.45;
    if (Math.abs(x) > half || Math.abs(z) > half) return false;
    return objects.every((o) => Math.hypot(x - o.position.x, z - o.position.z) > o.userData.r + 0.35);
  }

  /** The gift's brain: flee along the best free direction, tire, come back if left alone, hop over when cornered. */
  function brain(dt) {
    const G = giftState;
    const m = matia.position;
    const dx = G.x - m.x;
    const dz = G.z - m.z;
    const d = Math.hypot(dx, dz) || 1;
    const notice = Math.min(TUNE.notice, N * 0.45);
    if (G.hopT >= 0) {
      G.hopT += dt;
      const k = Math.min(1, G.hopT / 0.8);
      G.x = G.hopFrom.x + (G.hopTo.x - G.hopFrom.x) * k;
      G.z = G.hopFrom.z + (G.hopTo.z - G.hopFrom.z) * k;
      G.vx = (G.hopTo.x - G.hopFrom.x) / 0.8;
      G.vz = (G.hopTo.z - G.hopFrom.z) / 0.8;
      if (k >= 1) G.hopT = -1;
      return;
    }
    if (actor.busy && actor.state !== 'notice') {
      G.vx = G.vz = 0;
      return;
    }
    if (G.mode === 'tired') {
      G.tiredT -= dt;
      G.vx = G.vz = 0;
      if (G.tiredT <= 0) {
        G.mode = 'idle';
        G.dashes = 0;
        actor.state = 'move';
      }
      return;
    }
    const slow = Math.max(0.6, 1 - Math.floor(G.chaseT / 10) * 0.08);
    let speed = 0;
    let dir = null;
    if (d < notice) {
      if (G.mode !== 'flee') {
        G.mode = 'flee';
        G.dashT = TUNE.dash;
        G.dashes++;
        actor.play('notice');
      }
      G.chaseT += dt;
      // score twelve directions: away from the Матия, room to run, not a sharp turn
      let best = null;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const cx = Math.cos(a);
        const cz = Math.sin(a);
        let room = 0;
        for (let s = 0.4; s <= 2.4; s += 0.4) {
          if (!free(G.x + cx * s, G.z + cz * s)) break;
          room = s;
        }
        const away = (cx * dx + cz * dz) / d;
        const score = away * 1.4 + room * 0.7 + (G.vx * cx + G.vz * cz) * 0.05;
        if (room > 0.3 && (!best || score > best.score)) best = { cx, cz, score, room };
      }
      if (!best || (best.room < 0.9 && d < 1.7)) {
        // cornered: hop over the Матия to the other side
        const tx = m.x - (dx / d) * 1.4;
        const tz = m.z - (dz / d) * 1.4;
        if (free(tx, tz)) {
          G.hopT = 0;
          G.hopFrom = { x: G.x, z: G.z };
          G.hopTo = { x: tx, z: tz };
          actor.play('jump', { to: { x: actor.rig.x, y: actor.rig.y }, height: 70, dur: 0.8 });
          return;
        }
      }
      dir = best ?? { cx: dx / d, cz: dz / d };
      G.dashT -= dt;
      speed = (G.dashes > TUNE.dashes ? TUNE.runTired : TUNE.run) * slow;
      if (G.dashT <= 0) {
        if (G.dashes >= TUNE.dashes) {
          G.mode = 'tired';
          G.tiredT = TUNE.tired;
          actor.state = 'tired';
          G.vx = G.vz = 0;
          return;
        }
        G.dashT = TUNE.dash;
        G.dashes++;
      }
    } else {
      if (G.mode === 'flee') G.mode = 'idle';
      if (d > TUNE.leash) {
        // left alone too long: curious, it comes closer
        dir = { cx: -dx / d, cz: -dz / d };
        speed = TUNE.walk * 1.4;
      } else if (Math.random() < dt * 0.4) {
        G.wander = Math.random() * Math.PI * 2;
        G.wanderT = 1 + Math.random();
      }
      if (G.wanderT > 0) {
        G.wanderT -= dt;
        dir = { cx: Math.cos(G.wander), cz: Math.sin(G.wander) };
        speed = TUNE.walk;
      }
    }
    const tx = dir ? dir.cx * speed : 0;
    const tz = dir ? dir.cz * speed : 0;
    const k = Math.min(1, dt * 7);
    G.vx += (tx - G.vx) * k;
    G.vz += (tz - G.vz) * k;
    G.x += G.vx * dt;
    G.z += G.vz * dt;
    const p = { x: G.x, z: G.z };
    collide(p, 0.3);
    G.x = p.x;
    G.z = p.z;
  }

  const right = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  function step(dt) {
    uniforms.uTime.value += dt;
    uniforms.uSnow.value += ((snowOn ? 1 : 0) - uniforms.uSnow.value) * Math.min(1, dt * 2);
    // camera-relative movement
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    right.crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    let ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + joy.x;
    let iy = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) - joy.y;
    const im = Math.hypot(ix, iy);
    if (im > 1) {
      ix /= im;
      iy /= im;
    }
    if (phase === 'chase' || phase === 'done') {
      const p = { x: matia.position.x + (right.x * ix + fwd.x * iy) * TUNE.matia * dt, z: matia.position.z + (right.z * ix + fwd.z * iy) * TUNE.matia * dt };
      collide(p, 0.3);
      matia.position.x = p.x;
      matia.position.z = p.z;
      if (Math.abs(ix) > 0.1) matia.scale.x = Math.sign(ix);
    }
    if (phase === 'chase') brain(dt);
    // the rig: move it by the on-screen motion of the gift, in canvas units
    const G = giftState;
    const k = 256 / 0.9 / actor.rig.scale;
    const sx = (G.vx * right.x + G.vz * right.z) * k;
    const sy = -(G.vx * fwd.x + G.vz * fwd.z) * k * 0.55;
    actor.update(dt, sx, sy);
    if (G.hopT >= 0) actor.rig.hop = Math.sin(Math.PI * Math.min(1, G.hopT / 0.8)) * 70;
    gift.position.set(G.x, 0.675 - 0.16, G.z);
    gift.quaternion.copy(camera.quaternion);
    matia.quaternion.copy(camera.quaternion);
    for (const o of objects) {
      o.rotation.set(0, Math.atan2(camera.position.x - o.position.x, camera.position.z - o.position.z), 0);
    }
    // draw the rig, its body kept at the canvas centre
    const g = giftCanvas.getContext('2d');
    g.clearRect(0, 0, 256, 384);
    const r = actor.rig;
    r.draw(g, 128 - r.x * r.scale, 338 - r.y * r.scale);
    if (actor.state === 'finale') {
      const t = actor.t;
      window.drawBadge2027(g, 128, 338 - 90 - 150 * Math.min(1, Math.max(0, (t - 1.2) / 0.8)), Math.min(1, Math.max(0, (t - 1.2) / 0.5)), 1.4);
    }
    giftTex.needsUpdate = true;
    const near = Math.hypot(matia.position.x - G.x, matia.position.z - G.z) <= TUNE.catchRadius;
    renderer.domElement.style.cursor = near && phase === 'chase' ? 'pointer' : 'default';
  }

  function loop() {
    requestAnimationFrame(loop);
    if (!active || !renderer || document.hidden) return;
    const dt = Math.min(0.05, clock.getDelta());
    step(dt);
    renderer.render(scene, camera);
  }

  window.addEventListener('view', (e) => {
    active = e.detail === 'room-event';
    if (active && !renderer) build();
    if (active) resize();
  });
  new ResizeObserver(resize).observe(host);
  document.querySelectorAll('[data-rsize]').forEach((b) =>
    b.addEventListener('click', () => {
      N = SIZES[b.dataset.rsize];
      document.querySelectorAll('[data-rsize]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      rebuild();
    }),
  );
  document.querySelectorAll('[data-rdevice]').forEach((b) =>
    b.addEventListener('click', () => {
      phone = b.dataset.rdevice === 'phone';
      document.querySelectorAll('[data-rdevice]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      rebuild();
    }),
  );
  document.getElementById('room-snow').addEventListener('click', (e) => {
    snowOn = snowOn ? 0 : 1;
    e.target.textContent = snowOn ? 'Снег: вкл' : 'Снег: выкл (после ивента)';
  });
  document.getElementById('room-restart').addEventListener('click', rebuild);
  function rebuild() {
    if (renderer) {
      renderer.dispose();
      renderer.domElement.remove();
      renderer = null;
    }
    build();
  }
  requestAnimationFrame(loop);
})();
