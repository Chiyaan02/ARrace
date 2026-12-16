import * as THREE from 'three';
import { MindARThree } from './lib/mindar-image-three.prod.js';
import * as R from './race-core.js';

window.__gameLoaded = true;

/* =====================  SOUND (WebAudio synth, no files)  ===================== */
const Sound = (() => {
  let ctx, master, muted = false, noiseBuf, eng = null, lastSkid = 0;
  const init = () => {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };
  const ok = () => ctx && !muted;
  const tone = (type, f0, f1, dur, peak, delay = 0) => {
    if (!ok()) return; const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  };
  const noise = (dur, f0, f1, peak, type = 'bandpass') => {
    if (!ok()) return; const t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = 1.5; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + dur + 0.05);
  };
  return {
    init, resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); },
    toggle() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.8; return muted; },
    beep() { tone('square', 520, 520, 0.18, 0.3); },
    go() { tone('square', 1040, 1040, 0.55, 0.35); tone('sawtooth', 260, 260, 0.55, 0.2); },
    lap() { [660, 880, 1100].forEach((f, i) => tone('triangle', f, f, 0.14, 0.3, i * 0.09)); },
    finish() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone('square', f, f, 0.2, 0.25, i * 0.13)); },
    bump() { noise(0.15, 500, 120, 0.7, 'lowpass'); tone('sine', 140, 50, 0.15, 0.5); },
    nitro() { noise(0.9, 400, 3500, 0.5); tone('sawtooth', 120, 600, 0.8, 0.22); },
    skid() { const n = performance.now(); if (n - lastSkid > 180) { lastSkid = n; noise(0.2, 2500, 1800, 0.22, 'highpass'); } },
    join() { tone('triangle', 600, 900, 0.15, 0.25); },
    engineStart() {
      if (!ctx || eng) return;
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = 0.0001;
      o.connect(f); o2.connect(f); f.connect(g).connect(master); o.start(); o2.start(); eng = { o, o2, g, f };
    },
    engine(v, gas, boost) {
      if (!eng) return; const t = ctx.currentTime, r = Math.abs(v) / R.MAX_SPEED;
      const base = 55 + r * 150 + (boost ? 40 : 0);
      eng.o.frequency.setTargetAtTime(base, t, 0.05); eng.o2.frequency.setTargetAtTime(base * 1.5, t, 0.05);
      eng.f.frequency.setTargetAtTime(500 + r * 1400, t, 0.05);
      eng.g.gain.setTargetAtTime(muted ? 0.0001 : 0.035 + 0.045 * (gas ? 1 : 0.3) * (0.4 + r), t, 0.08);
    },
    engineStop() { if (!eng) return; try { eng.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1); const e = eng; eng = null; setTimeout(() => { e.o.stop(); e.o2.stop(); }, 600); } catch (x) {} }
  };
})();

/* =====================  GLOBALS  ===================== */
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const COLORS = [0xff2d55, 0x00b0ff, 0x00e676, 0xffd600, 0xd500f9, 0xff6d00];
const CSS = c => '#' + c.toString(16).padStart(6, '0');
const BOT_NAMES = ['Zoom', 'Blaze', 'Turbo', 'Nitro', 'Drift'];
const T = R.buildTrack();

const G = { mode: 'menu', solo: false, isHost: false, me: 0, name: '', code: '', net: null, players: [], raceStart: 0,
  everFound: false, tracking: false, held: {}, keys: {}, sentAt: 0, lastLap: 1, lastCount: 99, resultsAt: 0, particles: [] };
let mindar, renderer, scene, camera, anchor, world, arReady = false;
const clock = new THREE.Clock();

/* =====================  3D BUILDERS  ===================== */
const mat = (c, o = {}) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, o));
const box = (w, h, d, c, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y, z); return m; };

// flat ribbon along the track from lateral offset o0..o1 (+ = towards the card)
function ribbon(o0, o1, z, colorFn, opacity, order, skip) {
  const pos = [], col = [], idx = []; let v = 0;
  for (let i = 0; i < R.N; i++) {
    if (skip && skip(i)) continue;
    const a = T.pts[i], b = T.pts[(i + 1) % R.N], c = new THREE.Color(colorFn(i));
    [[a, o0], [a, o1], [b, o1], [b, o0]].forEach(([p, o]) => { pos.push(p.x + p.nx * o, p.y + p.ny * o, z); col.push(c.r, c.g, c.b); });
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3); v += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = order; return m;
}

function checkerTexture(cols, rows, cell = 16) {
  const c = document.createElement('canvas'); c.width = cols * cell; c.height = rows * cell; const x = c.getContext('2d');
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { x.fillStyle = (r + q) % 2 ? '#111' : '#fff'; x.fillRect(q * cell, r * cell, cell, cell); }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; return t;
}

function buildWorld() {
  // grass strips (off-road) + asphalt + curbs + centre dashes
  world.add(ribbon(R.HALF_W + 0.05, R.HALF_W + 0.42, 0.001, () => 0x2e9e4a, 0.45, 0));
  world.add(ribbon(-R.HALF_W - 0.05, -R.HALF_W - 0.5, 0.001, () => 0x2e9e4a, 0.45, 0));
  world.add(ribbon(-R.HALF_W, R.HALF_W, 0.002, i => (i % 2 ? 0x3b4066 : 0x363b5e), 0.92, 1));
  world.add(ribbon(R.HALF_W, R.HALF_W + 0.06, 0.003, i => ((i >> 2) & 1 ? 0xff1744 : 0xffffff), 1, 2));
  world.add(ribbon(-R.HALF_W - 0.06, -R.HALF_W, 0.003, i => ((i >> 2) & 1 ? 0xffffff : 0xff1744), 1, 2));
  world.add(ribbon(-0.012, 0.012, 0.004, () => 0xffeb3b, 1, 3, i => (i % 12) > 5));
  // start/finish checker line + gate
  const p0 = T.pts[0], ang = Math.atan2(p0.ty, p0.tx);
  const sl = new THREE.Mesh(new THREE.PlaneGeometry(0.12, R.HALF_W * 2), new THREE.MeshBasicMaterial({ map: checkerTexture(2, 10), transparent: true, depthWrite: false }));
  sl.position.set(p0.x, p0.y, 0.005); sl.rotation.z = ang; sl.renderOrder = 4; world.add(sl);
  const gate = new THREE.Group(); gate.position.set(p0.x, p0.y, 0); gate.rotation.z = ang;
  gate.add(box(0.035, 0.035, 0.34, 0xff1744, 0, R.HALF_W + 0.12, 0.17), box(0.035, 0.035, 0.34, 0x2979ff, 0, -R.HALF_W - 0.12, 0.17));
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.05, (R.HALF_W + 0.12) * 2 + 0.04, 0.08), new THREE.MeshBasicMaterial({ map: checkerTexture(2, 14, 12) }));
  beam.position.z = 0.34; gate.add(beam); world.add(gate);
  // scenery: colourful trees, cones, tyre stacks
  const leaf = [0x00c853, 0x00bfa5, 0xff4081, 0xffab00, 0x7c4dff];
  for (let i = 6; i < R.N; i += 17) {
    const p = T.pts[i], off = -(R.HALF_W + 0.62 + rand(0, 0.12)), x = p.x + p.nx * off, y = p.y + p.ny * off;
    if (Math.abs(i - 0) < 10) continue;
    const t = new THREE.Group(); t.position.set(x, y, 0);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.12, 6), mat(0x6d4c41)); trunk.rotation.x = Math.PI / 2; trunk.position.z = 0.06;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 7), mat(pick(leaf))); top.rotation.x = Math.PI / 2; top.position.z = 0.2;
    t.add(trunk, top); world.add(t);
  }
  for (let i = 40; i < R.N; i += 53) {
    const p = T.pts[i], s = i % 2 ? 1 : -1, off = s * (R.HALF_W + 0.1);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 8), mat(0xff6d00)); cone.rotation.x = Math.PI / 2;
    cone.position.set(p.x + p.nx * off, p.y + p.ny * off, 0.045); world.add(cone);
  }
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const dl = new THREE.DirectionalLight(0xffffff, 0.8); dl.position.set(-0.6, -1, 2); scene.add(dl);
}

function nameTag(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = 'rgba(8,14,50,.78)'; x.beginPath(); x.roundRect ? x.roundRect(4, 6, 248, 52, 22) : x.rect(4, 6, 248, 52); x.fill();
  x.lineWidth = 5; x.strokeStyle = CSS(color); x.stroke();
  x.fillStyle = '#fff'; x.font = 'bold 34px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name, 128, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(0.46, 0.115, 1); s.position.z = 0.3; s.renderOrder = 20; return s;
}

function buildCar(color, name) {
  const g = new THREE.Group(), wheels = [];
  g.add(box(0.27, 0.12, 0.045, color, 0, 0, 0.06));                // body
  g.add(box(0.12, 0.1, 0.05, 0x1b2340, -0.025, 0, 0.11));           // cabin
  g.add(box(0.1, 0.085, 0.052, 0x9fe8ff, -0.025, 0, 0.115));        // glass
  g.add(box(0.1, 0.03, 0.052, color, -0.025, 0, 0.118));
  g.add(box(0.04, 0.15, 0.015, 0xffffff, -0.125, 0, 0.125), box(0.02, 0.02, 0.06, 0x222222, -0.125, 0.04, 0.1), box(0.02, 0.02, 0.06, 0x222222, -0.125, -0.04, 0.1)); // wing
  g.add(box(0.2, 0.025, 0.048, 0xffffff, 0.01, 0, 0.062));          // stripe
  g.add(box(0.02, 0.03, 0.02, 0xfff59d, 0.135, 0.04, 0.07), box(0.02, 0.03, 0.02, 0xfff59d, 0.135, -0.04, 0.07));
  [[0.085, 0.07], [0.085, -0.07], [-0.085, 0.07], [-0.085, -0.07]].forEach(([x, y]) => {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12), mat(0x151515)); w.position.set(x, y, 0.036);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.032, 8), mat(0xffd600)); w.add(hub); g.add(w); wheels.push(w);
  });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 8), new THREE.MeshBasicMaterial({ color: 0x40c4ff, transparent: true, opacity: 0.9 }));
  flame.rotation.z = Math.PI / 2; flame.position.set(-0.22, 0, 0.065); flame.visible = false; g.add(flame);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
  shadow.scale.set(1, 0.65, 1); shadow.position.z = 0.006; shadow.renderOrder = 5; g.add(shadow);
  g.add(nameTag(name, color));
  const root = new THREE.Group(); root.add(g); root.userData = { wheels, flame };
  return root;
}

/* ---- tiny smoke / dust particles ---- */
function puff(x, y, color, n = 1) {
  for (let i = 0; i < n; i++) {
    if (G.particles.length > 60) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.035), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
    m.position.set(x + rand(-0.03, 0.03), y + rand(-0.03, 0.03), 0.04); world.add(m);
    G.particles.push({ m, t: 0, life: rand(0.35, 0.6), vz: rand(0.1, 0.3), vx: rand(-0.1, 0.1), vy: rand(-0.1, 0.1) });
  }
}

/* =====================  PLAYERS  ===================== */
function setupPlayers(list) {   // list: [{slot,name,bot?}]
  G.players.forEach(p => { world.remove(p.mesh); });
  G.players = list.map(l => {
    const car = R.newCar(T, l.slot), mesh = buildCar(COLORS[l.slot % 6], l.name);
    car.maxScale = l.bot ? (l.scale || 0.9) : 1; car.lane = rand(-0.12, 0.12);
    world.add(mesh);
    return { slot: l.slot, name: l.name, bot: !!l.bot, local: l.slot === G.me && !l.bot, car, mesh, tgt: null, lastMsg: 0 };
  });
}
const me = () => G.players.find(p => p.local);

function standings() {
  return [...G.players].sort((a, b) => {
    const fa = a.car.finished, fb = b.car.finished;
    if (fa && fb) return a.car.finishTime - b.car.finishTime;
    if (fa) return -1; if (fb) return 1; return b.car.cum - a.car.cum;
  });
}

/* =====================  UI HELPERS  ===================== */
const ui = { menu: $('menu'), main: $('mainPanel'), lobby: $('lobbyPanel'), hud: $('hud'), status: $('status'), big: $('big'), lost: $('lost'), results: $('results') };
function showPanel(which) {
  ui.menu.classList.remove('hidden'); ui.main.classList.toggle('hidden', which !== 'main'); ui.lobby.classList.toggle('hidden', which !== 'lobby');
  ui.menu.classList.toggle('over', which === 'lobby'); ui.hud.classList.add('hidden');
}
function big(text, stay) {
  ui.big.textContent = text; ui.big.className = ''; void ui.big.offsetWidth; ui.big.className = stay ? 'stay' : 'pop';
}
function renderLobby() {
  $('roomCode').textContent = G.solo ? '—' : G.code;
  $('plist').innerHTML = G.players.map(p => `<li><span class="dot" style="background:${CSS(COLORS[p.slot % 6])}"></span>${p.name.replace(/[<>&]/g, '')}${p.slot === G.me ? '<span class="you">YOU</span>' : ''}${p.slot === 0 ? ' 👑' : ''}</li>`).join('');
  $('startBtn').classList.toggle('hidden', !G.isHost);
  $('lobbyMsg').textContent = G.isHost ? (G.players.length < 2 ? 'Friends-ku code anupunga: ' + G.code + ' (neengalum start pannalaam, bots illa)' : G.players.length + ' players ready!') : 'Host START pannum varai wait pannunga…';
}
function showLobby() { G.mode = 'lobby'; showPanel('lobby'); renderLobby(); }
function setStatus(t) { ui.status.textContent = t; }
function safeName() { return ($('nameIn').value || '').trim().slice(0, 10) || 'Racer' + Math.floor(rand(10, 99)); }

/* =====================  AR SETUP  ===================== */
async function ensureAR() {
  if (arReady) return;
  if (!window.isSecureContext) throw new Error('HTTPS venum! (README paarunga)');
  mindar = new MindARThree({ container: $('ar'), imageTargetSrc: './assets/card.mind', maxTrack: 1,
    filterMinCF: 0.0001, filterBeta: 0.001, warmupTolerance: 3, missTolerance: 10, uiLoading: 'no', uiScanning: 'no', uiError: 'no' });
  ({ renderer, scene, camera } = mindar);
  anchor = mindar.addAnchor(0); world = anchor.group;
  buildWorld();
  anchor.onTargetFound = () => { G.tracking = true; G.everFound = true; refreshCam(); };
  anchor.onTargetLost = () => { G.tracking = false; refreshCam(); };
  await mindar.start();
  renderer.setAnimationLoop(loop); arReady = true;
}
function refreshCam() {
  const cs = $('camState'); cs.className = 'camstate ' + (G.tracking ? 'ok' : 'bad');
  cs.textContent = G.tracking ? '✅ Card detected — track ready!' : '📇 Card-ah camera-la kaattunga';
  const racing = G.mode === 'racing' || G.mode === 'countdown';
  ui.lost.classList.toggle('hidden', !(racing && !G.tracking && G.everFound));
}

/* =====================  NETWORK (PeerJS, no server needed)  ===================== */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const sendAll = m => { if (G.net) G.net.conns.forEach(c => { try { c.open && c.send(m); } catch (e) {} }); };

function hostRoom(attempt = 0) {
  const code = newCode(); setStatus('Room create aagudhu…');
  const peer = new Peer('arrace-' + code);
  const timer = setTimeout(() => { setStatus('⚠ Server reach aagala. Internet check pannunga.'); enableMenu(); }, 12000);
  peer.on('open', () => {
    clearTimeout(timer);
    G.net = { peer, conns: [] }; G.code = code; G.isHost = true; G.solo = false; G.me = 0;
    G.players = [{ slot: 0, name: G.name, local: true, car: R.newCar(T, 0), mesh: new THREE.Group() }];
    peer.on('connection', onGuest); showLobby(); enableMenu();
  });
  peer.on('error', e => {
    clearTimeout(timer);
    if (e.type === 'unavailable-id' && attempt < 5) { peer.destroy(); hostRoom(attempt + 1); return; }
    setStatus('⚠ Network error: ' + e.type); enableMenu();
  });
}

function onGuest(conn) {
  conn.on('data', m => hostRecv(conn, m));
  conn.on('close', () => dropGuest(conn));
  conn.on('error', () => dropGuest(conn));
}
function hostRecv(conn, m) {
  if (m.t === 'hello') {
    const used = G.players.map(p => p.slot), slot = [0, 1, 2, 3, 4, 5].find(s => !used.includes(s));
    if (G.mode !== 'lobby' || slot === undefined) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); return; }
    conn.slot = slot; G.net.conns.push(conn);
    G.players.push({ slot, name: String(m.name).slice(0, 10), local: false, car: R.newCar(T, slot), mesh: new THREE.Group() });
    conn.send({ t: 'welcome', slot }); broadcastLobby(); Sound.join(); renderLobby();
  } else if (m.t === 's') { applyState(m); G.net.conns.forEach(c => { if (c !== conn && c.open) c.send(m); }); }
}
function dropGuest(conn) {
  if (conn.slot === undefined || !G.net) return;
  G.net.conns = G.net.conns.filter(c => c !== conn);
  const p = G.players.find(x => x.slot === conn.slot); if (!p) return;
  if (p.mesh && p.mesh.parent) world.remove(p.mesh);
  G.players = G.players.filter(x => x !== p);
  sendAll({ t: 'left', slot: conn.slot }); if (G.mode === 'lobby') { broadcastLobby(); renderLobby(); }
}
function broadcastLobby() { sendAll({ t: 'lobby', players: G.players.map(p => ({ slot: p.slot, name: p.name })) }); }

function joinRoom(code) {
  setStatus('Room-ku connect aagudhu…');
  const peer = new Peer();
  const timer = setTimeout(() => { setStatus('⚠ Connect aagala. Code check pannunga / internet paarunga.'); peer.destroy(); enableMenu(); }, 12000);
  peer.on('error', e => {
    clearTimeout(timer); enableMenu();
    setStatus(e.type === 'peer-unavailable' ? '⚠ Indha code-la room illa. Code check pannunga.' : '⚠ Network error: ' + e.type);
  });
  peer.on('open', () => {
    const conn = peer.connect('arrace-' + code, { reliable: true });
    conn.on('open', () => { conn.send({ t: 'hello', name: G.name }); });
    conn.on('data', m => clientRecv(m, conn, peer, timer));
    conn.on('close', () => { if (G.mode !== 'menu') { alert('Host disconnect aayitaan 😕'); backToMenu(); } });
  });
}
function clientRecv(m, conn, peer, timer) {
  if (m.t === 'welcome') {
    clearTimeout(timer); G.net = { peer, conns: [conn] }; G.me = m.slot; G.isHost = false; G.solo = false; G.mode = 'lobby'; showLobby(); enableMenu();
  } else if (m.t === 'full') { clearTimeout(timer); setStatus('⚠ Room full / race already start aayiduchu'); enableMenu(); }
  else if (m.t === 'lobby') { G.players = m.players.map(p => ({ slot: p.slot, name: p.name, local: p.slot === G.me })); if (G.mode === 'lobby') renderLobby(); }
  else if (m.t === 'start') { setupPlayers(m.players); beginRace(m.in); }
  else if (m.t === 's') applyState(m);
  else if (m.t === 'left') { const p = G.players.find(x => x.slot === m.slot); if (p) { world.remove(p.mesh); G.players = G.players.filter(x => x !== p); } }
  else if (m.t === 'toLobby') { toLobby(true); }
}
function applyState(m) {
  const p = G.players.find(x => x.slot === m.i); if (!p || p.local || p.bot) return;
  p.tgt = { x: m.x, y: m.y, h: m.h, v: m.v, at: performance.now() };
  p.car.cum = m.c; p.car.boost = m.b ? 1 : 0; p.car.finished = !!m.f; p.car.finishTime = m.ft || 0; p.car.lap = Math.max(1, Math.min(R.LAPS, Math.floor(m.c / R.N) + 1));
  if (!p.seen) { p.seen = true; Object.assign(p.car, { x: m.x, y: m.y, h: m.h }); }
}
function sendState(p) {
  const c = p.car, r = v => Math.round(v * 1000) / 1000;
  sendAll({ t: 's', i: p.slot, x: r(c.x), y: r(c.y), h: r(c.h), v: r(c.v), c: Math.round(c.cum * 10) / 10, b: c.boost > 0 ? 1 : 0, f: c.finished ? 1 : 0, ft: r(c.finishTime) });
}
function leaveNet() { if (G.net) { try { G.net.peer.destroy(); } catch (e) {} } G.net = null; }

/* =====================  RACE FLOW  ===================== */
function startSolo() {
  G.solo = true; G.isHost = true; G.me = 0; G.net = null;
  const scales = [0.97, 0.92, 0.86];
  const list = [{ slot: 0, name: G.name }].concat([1, 2, 3].map(s => ({ slot: s, name: BOT_NAMES[s - 1], bot: true, scale: scales[s - 1] })));
  setupPlayers(list); beginRace(4200);
}
function hostStart() {
  if (!G.isHost || G.solo) return;
  const list = G.players.map(p => ({ slot: p.slot, name: p.name }));
  sendAll({ t: 'start', in: 4200, players: list });
  setupPlayers(list); beginRace(4200);
}
function beginRace(delay) {
  G.mode = 'countdown'; G.raceStart = performance.now() + delay; G.lastCount = 99; G.lastLap = 1; G.resultsAt = 0; G.finishedSent = false;
  ui.menu.classList.add('hidden'); ui.hud.classList.remove('hidden'); ui.results.classList.add('hidden');
  $('laps').textContent = R.LAPS; $('total').textContent = G.players.length; $('time').textContent = '0.0';
  Sound.resume(); Sound.engineStart(); refreshCam();
}
function toLobby(fromHost) {
  Sound.engineStop(); ui.results.classList.add('hidden');
  if (G.solo) { startSolo(); return; }
  if (G.isHost && !fromHost) sendAll({ t: 'toLobby' });
  G.players.forEach(p => { if (p.mesh && p.mesh.parent) world.remove(p.mesh); p.seen = false; });
  G.mode = 'lobby'; showLobby();
}
function backToMenu() {
  Sound.engineStop(); leaveNet(); G.players.forEach(p => { if (p.mesh && p.mesh.parent) world.remove(p.mesh); }); G.players = [];
  G.mode = 'menu'; G.solo = false; G.isHost = false; showPanel('main'); enableMenu(); setStatus('');
}

function localInput() {
  const h = G.held, k = G.keys;
  return { steer: ((h.R || k.right) ? 1 : 0) - ((h.L || k.left) ? 1 : 0), gas: (h.G || k.up) ? 1 : 0, brake: (h.B || k.down) ? 1 : 0, nitro: !!(h.N || k.space) };
}

function showResults() {
  const s = standings();
  $('resList').innerHTML = s.map(p => `<li style="color:${CSS(COLORS[p.slot % 6])}">${p.name.replace(/[<>&]/g, '')}${p.slot === G.me && !p.bot ? ' (you)' : ''}<small>${p.car.finished ? p.car.finishTime.toFixed(1) + 's' : 'racing…'}</small></li>`).join('');
  $('againBtn').textContent = G.solo ? '↻ Race Again' : (G.isHost ? '↻ Back to Lobby (all)' : '↻ Lobby');
  ui.results.classList.remove('hidden');
}

/* =====================  MAIN LOOP  ===================== */
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05), now = performance.now();
  if (G.everFound && world) world.visible = true;          // keep the track frozen in place even if card tracking is lost for a moment
  if (G.mode === 'countdown' || G.mode === 'racing') update(dt, now);
  if (world) for (let i = G.particles.length - 1; i >= 0; i--) {
    const q = G.particles[i]; q.t += dt; q.m.position.x += q.vx * dt; q.m.position.y += q.vy * dt; q.m.position.z += q.vz * dt;
    q.m.material.opacity = 0.8 * (1 - q.t / q.life); q.m.scale.setScalar(1 + q.t * 2);
    if (q.t > q.life) { world.remove(q.m); q.m.geometry.dispose(); q.m.material.dispose(); G.particles.splice(i, 1); }
  }
  renderer.render(scene, camera);
}

function update(dt, now) {
  const left = G.raceStart - now, racing = left <= 0;
  if (G.mode === 'countdown') {
    const n = Math.ceil(left / 1000);
    if (n !== G.lastCount && n <= 3 && n >= 1) { G.lastCount = n; big(String(n)); Sound.beep(); }
    if (racing) { G.mode = 'racing'; big('GO!'); Sound.go(); }
  }
  const t = Math.max(0, (now - G.raceStart) / 1000);
  const meP = me();

  for (const p of G.players) {
    const c = p.car;
    if (p.local) {
      if (racing) {
        const inp = c.finished ? R.aiInput(Object.assign(c, { maxScale: 0.5 }), T) : localInput();
        if (!c.finished) { const was = c.boost; R.stepCar(c, inp, dt, T); if (c.justBoosted) { c.justBoosted = false; Sound.nitro(); } }
        else R.stepCar(c, inp, dt, T);
        if (c.hit > 0.2) Sound.bump();
        if (c.skid) { Sound.skid(); puff(c.x - Math.cos(c.h) * 0.1, c.y - Math.sin(c.h) * 0.1, 0xeeeeee); }
        if (c.offroad && c.v > 0.3 && Math.random() < 0.4) puff(c.x, c.y, 0x8d6e63);
        if (!c.finished && c.lap > G.lastLap) { G.lastLap = c.lap; big('LAP ' + c.lap + '/' + R.LAPS); Sound.lap(); }
        if (!c.finished && c.cum >= R.LAPS * R.N) { c.finished = true; c.finishTime = t; Sound.finish(); big('🏁 FINISH!'); G.resultsAt = now + 1800; }
      }
      Sound.engine(c.v, racing && !c.finished && localInput().gas, c.boost > 0);
    } else if (p.bot) {
      if (racing) {
        R.stepCar(c, R.aiInput(c, T), dt, T);
        if (!c.finished && c.cum >= R.LAPS * R.N) { c.finished = true; c.finishTime = t; c.maxScale = 0.5; }
      }
    } else if (p.tgt) {   // remote player: smooth towards the last received state
      const a = p.tgt, age = Math.min(0.25, (now - a.at) / 1000);
      const tx = a.x + Math.cos(a.h) * a.v * age, ty = a.y + Math.sin(a.h) * a.v * age, k = Math.min(1, 14 * dt);
      c.x += (tx - c.x) * k; c.y += (ty - c.y) * k; c.h += R.wrap(a.h - c.h) * k; c.v = a.v;
    }
  }
  // car <-> car bumping (remote cars are immovable for us: they are driven by their own phone)
  for (let i = 0; i < G.players.length; i++) for (let j = i + 1; j < G.players.length; j++) {
    const a = G.players[i], b = G.players[j], aRem = !a.local && !a.bot, bRem = !b.local && !b.bot;
    if (aRem && bRem) continue;
    if (aRem || bRem) {
      const L = aRem ? b.car : a.car, O = aRem ? a.car : b.car, dx = L.x - O.x, dy = L.y - O.y, d = Math.hypot(dx, dy);
      if (d > 0 && d < 0.2) { L.x += dx / d * (0.2 - d); L.y += dy / d * (0.2 - d); L.v *= 0.93; }
    } else R.resolveCollision(a.car, b.car);
  }
  // visuals
  for (const p of G.players) {
    const c = p.car, m = p.mesh; if (!m.userData.wheels) continue;
    m.position.set(c.x, c.y, 0.004); m.rotation.z = c.h;
    m.userData.wheels.forEach(w => { w.rotation.y += c.v * dt / 0.036; });
    m.userData.flame.visible = c.boost > 0; if (c.boost > 0) m.userData.flame.scale.set(0.8 + Math.random() * 0.5, 1, 1);
  }
  // network
  if (G.net && meP && now - G.sentAt > 66) { G.sentAt = now; sendState(meP); }
  // HUD
  if (meP) {
    const st = standings(), rank = st.indexOf(meP) + 1;
    $('pos').textContent = rank; $('lap').textContent = meP.car.lap; $('time').textContent = meP.car.finished ? meP.car.finishTime.toFixed(1) : t.toFixed(1);
    $('spd').style.width = Math.min(100, Math.abs(meP.car.v) / (R.MAX_SPEED * 1.45) * 100) + '%';
    $('nit').style.width = (meP.car.boost > 0 ? meP.car.boost / 1.6 : meP.car.nitro) * 100 + '%';
    $('nit').parentElement.classList.toggle('full', meP.car.nitro >= 1);
    if (G.resultsAt) { if (now > G.resultsAt && ui.results.classList.contains('hidden')) showResults(); else if (!ui.results.classList.contains('hidden') && Math.floor(now / 500) !== G.lastResTick) { G.lastResTick = Math.floor(now / 500); showResults(); } }
  }
}

/* =====================  INPUT  ===================== */
function hold(id, key) {
  const b = $(id);
  const on = e => { e.preventDefault(); G.held[key] = true; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (x) {} };
  const off = e => { G.held[key] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
  b.addEventListener('contextmenu', e => e.preventDefault());
}
hold('bL', 'L'); hold('bR', 'R'); hold('bG', 'G'); hold('bB', 'B'); hold('bN', 'N');
const KM = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'space' };
addEventListener('keydown', e => { if (KM[e.code]) { G.keys[KM[e.code]] = true; if (e.target.tagName !== 'INPUT') e.preventDefault(); } });
addEventListener('keyup', e => { if (KM[e.code]) G.keys[KM[e.code]] = false; });
$('mute').addEventListener('pointerdown', e => { e.preventDefault(); $('mute').textContent = Sound.toggle() ? '🔇' : '🔊'; });

/* ---- menu buttons ---- */
const menuBtns = ['soloBtn', 'createBtn', 'joinBtn'].map($);
const enableMenu = () => menuBtns.forEach(b => b.disabled = false);
const lockMenu = () => menuBtns.forEach(b => b.disabled = true);
async function prepare() {
  Sound.init(); Sound.resume(); G.name = safeName(); try { localStorage.setItem('arrace-name', G.name); } catch (e) {}
  lockMenu(); setStatus('Camera start aagudhu… allow pannunga 📷');
  try { await ensureAR(); setStatus(''); return true; }
  catch (e) { console.error(e); setStatus('⚠ ' + (e && e.message ? e.message : e) + ' — camera allow panni retry pannunga.'); enableMenu(); return false; }
}
$('soloBtn').addEventListener('click', async () => { if (await prepare()) { enableMenu(); startSolo(); } });
$('createBtn').addEventListener('click', async () => { if (await prepare()) hostRoom(); });
$('joinBtn').addEventListener('click', async () => {
  const code = ($('codeIn').value || '').trim().toUpperCase();
  if (code.length !== 4) { setStatus('4-letter room code type pannunga'); return; }
  if (await prepare()) joinRoom(code);
});
$('startBtn').addEventListener('click', () => { if (G.isHost) hostStart(); });
$('leaveBtn').addEventListener('click', backToMenu);
$('againBtn').addEventListener('click', () => toLobby(false));
try { $('nameIn').value = localStorage.getItem('arrace-name') || ''; } catch (e) {}
document.addEventListener('visibilitychange', () => { if (!document.hidden) Sound.resume(); });
