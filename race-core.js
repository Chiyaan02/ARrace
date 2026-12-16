// Pure game logic (no DOM / no THREE) -> easy to test.  Units: 1 unit = width of the AR card.
export const N = 420;          // samples around the track
export const HALF_W = 0.30;    // half road width
export const WALL = 0.34;      // how far past the road edge the invisible wall is
export const LAPS = 3;
export const MAX_SPEED = 1.25;

const TAU = Math.PI * 2;
export const wrap = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---- track: a closed wiggly oval around the card; index 0 = start/finish line (bottom, heading +X) ---- */
export function buildTrack() {
  const A = 2.0, B = 1.38, M = 4000, dense = [];
  for (let i = 0; i < M; i++) {
    const th = -Math.PI / 2 + (i / M) * TAU;
    dense.push([A * Math.cos(th) * (1 + 0.09 * Math.cos(3 * th)), B * Math.sin(th) * (1 + 0.10 * Math.sin(2 * th + 0.6))]);
  }
  const cum = [0];
  for (let i = 1; i <= M; i++) { const p = dense[i % M], q = dense[i - 1]; cum.push(cum[i - 1] + Math.hypot(p[0] - q[0], p[1] - q[1])); }
  const length = cum[M], pts = [];
  let j = 0;
  for (let k = 0; k < N; k++) {
    const target = (k / N) * length;
    while (cum[j + 1] < target) j++;
    const f = (target - cum[j]) / (cum[j + 1] - cum[j]), p = dense[j], q = dense[(j + 1) % M];
    pts.push({ x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f });
  }
  for (let k = 0; k < N; k++) {
    const a = pts[(k - 2 + N) % N], b = pts[(k + 2) % N];
    let tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty); tx /= l; ty /= l;
    pts[k].tx = tx; pts[k].ty = ty; pts[k].nx = -ty; pts[k].ny = tx;   // n = left normal (towards the card)
  }
  return { pts, length };
}

/* ---- nearest centreline index (local window search) ---- */
export function nearest(track, x, y, hint = -1, win = 24) {
  const pts = track.pts; let best = 0, bd = 1e9;
  const lo = hint < 0 ? 0 : -win, hi = hint < 0 ? N - 1 : win;
  for (let o = lo; o <= hi; o++) {
    const i = hint < 0 ? o : (hint + o + N) % N, p = pts[i], d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  const p = pts[best];
  return { idx: best, d: (x - p.x) * p.nx + (y - p.y) * p.ny };   // signed lateral offset (+ = towards the card)
}

/* ---- cars ---- */
export function newCar(track, slot) {
  const row = Math.floor(slot / 2), side = slot % 2 ? -1 : 1;
  const back = 8 + row * 9, idx = (N - back) % N, p = track.pts[idx], lat = side * 0.13;
  return { x: p.x + p.nx * lat, y: p.y + p.ny * lat, h: Math.atan2(p.ty, p.tx), v: 0, steer: 0,
    idx, cum: -back, lap: 1, offroad: false, skid: false, hit: 0, boost: 0, nitro: 0, finished: false, finishTime: 0, maxScale: 1, lane: 0 };
}

export function stepCar(car, inp, dt, track) {
  let cap = MAX_SPEED * car.maxScale;
  const ni = nearest(track, car.x, car.y, car.idx);
  car.offroad = Math.abs(ni.d) > HALF_W;
  if (car.offroad) cap = Math.min(cap, 0.5);
  if (car.boost > 0) { cap *= 1.45; car.boost -= dt; } else car.nitro = Math.min(1, car.nitro + dt / 12);
  if (inp.nitro && car.nitro >= 1 && car.boost <= 0) { car.boost = 1.6; car.nitro = 0; car.justBoosted = true; }
  const acc = 1.15 * (car.boost > 0 ? 2.2 : 1);
  if (inp.gas > 0) car.v += acc * inp.gas * dt; else car.v -= Math.sign(car.v) * Math.min(Math.abs(car.v), 0.55 * dt);
  if (inp.brake > 0) car.v -= 2.4 * inp.brake * dt;
  car.v = Math.max(-0.35, car.v);
  if (car.v > cap) car.v -= (car.v - cap) * Math.min(1, 4 * dt);
  car.steer += (inp.steer - car.steer) * Math.min(1, 9 * dt);
  const grip = clamp(Math.abs(car.v) / 0.45, 0, 1);
  car.h += car.steer * 2.5 * grip * Math.sign(car.v || 1) * dt;
  car.x += Math.cos(car.h) * car.v * dt; car.y += Math.sin(car.h) * car.v * dt;
  car.skid = Math.abs(car.steer) > 0.65 && car.v > 0.9;
  // invisible walls
  const n2 = nearest(track, car.x, car.y, ni.idx), lim = HALF_W + WALL;
  if (Math.abs(n2.d) > lim) {
    const p = track.pts[n2.idx], s = Math.sign(n2.d);
    car.x = p.x + p.nx * s * lim; car.y = p.y + p.ny * s * lim; car.v *= 0.55; car.hit = 0.25;
    const tgt = Math.atan2(p.ty, p.tx); car.h += wrap(tgt - car.h) * 0.35;
  }
  // progress along the track (can't cheat by shortcutting: cum only follows the nearest index)
  const n3 = nearest(track, car.x, car.y, car.idx), dI = wrap(((n3.idx - car.idx) / N) * TAU) / TAU * N;
  if (Math.abs(dI) < 40) car.cum += dI;
  car.idx = n3.idx; car.lat = n3.d;
  car.lap = Math.max(1, Math.min(LAPS, Math.floor(car.cum / N) + 1));
  if (car.hit > 0) car.hit -= dt;
  return car;
}

/* ---- AI driver ---- */
export function aiInput(car, track) {
  const look = 13 + Math.floor(car.v * 4), t = track.pts[(car.idx + look) % N], c = track.pts[(car.idx + 30) % N];
  const tx = t.x + t.nx * car.lane, ty = t.y + t.ny * car.lane;
  const err = wrap(Math.atan2(ty - car.y, tx - car.x) - car.h);
  const curve = Math.abs(wrap(Math.atan2(c.ty, c.tx) - Math.atan2(track.pts[car.idx].ty, track.pts[car.idx].tx)));
  return { steer: clamp(err * 2.6, -1, 1), gas: curve > 0.75 && car.v > 0.95 ? 0.15 : 1, brake: curve > 0.9 && car.v > 1.05 ? 0.6 : 0, nitro: true };
}

export function resolveCollision(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), R = 0.2;
  if (d > 0 && d < R) {
    const push = (R - d) / 2, nx = dx / d, ny = dy / d;
    a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    a.v *= 0.93; b.v *= 0.93; return true;
  }
  return false;
}
