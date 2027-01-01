// Every motion is a function of the loop phase u (0..1) that writes into a Pose.
// Angles are radians in the character's own axes: x = its left, y = up, z = forward.
// Feet are targets for the legs to reach, so planted feet stay planted.
import * as THREE from 'three';

const { sin, cos, PI, max, min, abs } = Math, TAU = PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const S = [['L', 1], ['R', -1]];
const fr = x => x - Math.floor(x);
// eased keyframes: k(u, [[time, value], ...])
const k = (u, f) => { let i = 1; while (i < f.length - 1 && u > f[i][0]) i++; const [a, x] = f[i - 1], [b, y] = f[i], t = min(1, max(0, (u - a) / (b - a))); return x + (y - x) * (.5 - .5 * cos(PI * t)); };

class Pose {
  r = {}; h = [0, 0, 0]; f = {}; s = null; roll = {};
  rot(n, x = 0, y = 0, z = 0) { const a = this.r[n] ||= [0, 0, 0]; a[0] += x; a[1] += y; a[2] += z; return this; }
  hip(x, y, z = 0) { this.h[0] += x; this.h[1] += y; this.h[2] += z; return this; }
  foot(n, x = 0, y = 0, z = 0, pitch = 0) { this.f[n] = [x, y, z, pitch]; return this; }
  arm(n, sd, fwd, out, bend) { this.rot('arm' + n, -fwd, 0, sd * out); this.rot('fore' + n, -bend); return this; }
}
// One foot of a gait. Moves back at a constant speed while planted, so it matches the ground.
const step = (p, n, ph, stride, lift, duty, toe = .6) => {
  ph = fr(ph);
  if (ph < duty) { const t = ph / duty, up = max(0, (t - .7) / .3) * toe; p.foot(n, 0, up * .16, stride * (1 - 2 * t), up - .25 * toe * max(0, 1 - t * 5)); }
  else { const t = (ph - duty) / (1 - duty), e = .5 - .5 * cos(PI * t); p.foot(n, 0, lift * sin(PI * t) + toe * .16 * (1 - t), -stride + 2 * stride * e, toe * (1 - t) ** 1.5 - .25 * toe * t); }
};
const gait = (p, u, a, { stride, lift, duty, lean = 0, bob = .02, arm = .5, bend = .3, twist = .12, fly = 0, drop = .02 }) => {
  step(p, 'L', u, stride * a, lift, duty); step(p, 'R', u + .5, stride * a, lift, duty);
  const c = cos(TAU * u), c2 = cos(TAU * 2 * (u - duty / 2));
  p.hip(.03 * sin(TAU * u) * a, -drop + bob * c2 + fly * max(0, -c2));
  p.rot('hips', lean * .5, -twist * c * a, .04 * sin(TAU * u) * a).rot('spine', lean * .5, twist * c * a, -.04 * sin(TAU * u) * a).rot('chest', 0, twist * 1.2 * c * a);
  p.rot('head', -lean * .7, -twist * c * a);
  for (const [n, sd] of S) p.arm(n, sd, -sd * arm * c * a, .02, bend + bend * .5 * -sd * c);
};
const breathe = (p, u, a = 1) => { const s = sin(TAU * u); p.hip(0, -.02 + .006 * s * a).rot('spine', .015 * s * a).rot('chest', -.03 * s * a).rot('head', .015 * s * a); for (const [n, sd] of S) p.arm(n, sd, .02 * s, .02 * s * a, .16); };
const plant = (p, w = 0) => { for (const [n, sd] of S) p.foot(n, sd * w); };

export const MOTIONS = {
  biped: [
    ['Idle', 4, .25, (p, u, a) => { plant(p); breathe(p, fr(u * 2), a); p.hip(.035 * sin(TAU * u) * a, 0).rot('hips', 0, 0, .02 * sin(TAU * u) * a).rot('head', .02 * sin(TAU * u), .16 * sin(TAU * u + 1) * a); }],
    ['Walk', 1.1, .02, (p, u, a) => gait(p, u, a, { stride: .36, lift: .12, duty: .6, lean: .06 })],
    ['Run', .66, .1, (p, u, a) => gait(p, u, a, { stride: .5, lift: .42, duty: .36, lean: .26, bob: .03, arm: .85, bend: 1.35, twist: .2, fly: .07, drop: .1 })],
    ['Sneak', 1.9, .05, (p, u, a) => { gait(p, u, a, { stride: .34, lift: .22, duty: .62, lean: .5, arm: .25, bend: 1.5, twist: .12, drop: .24 }); p.rot('head', -.1, .3 * sin(TAU * u) * a); for (const [n, sd] of S) p.rot('arm' + n, -.5, 0, sd * .1); }],
    ['Jump', 1.5, .5, (p, u, a) => {
      const c = k(u, [[0, 0], [.24, 1], [.36, -.05], [.62, 0], [.72, .75], [1, 0]]), l = u > .35 && u < .65 ? 1 - ((u - .5) / .15) ** 2 : 0, air = k(u, [[.3, 0], [.4, 1], [.58, .9], [.68, 0]]);
      p.hip(0, -.02 - .32 * max(0, c) * a + .55 * l * a, -.08 * max(0, c)).rot('hips', .35 * max(0, c)).rot('spine', .3 * max(0, c) - .1 * air).rot('head', -.4 * max(0, c));
      for (const [n, sd] of S) { p.foot(n, 0, .55 * l * a + .1 * l, 0, .7 * l); p.arm(n, sd, -.9 * max(0, c) + 2.5 * air, .12 + .15 * air, .25 + .2 * air); }
    }],
    ['Wave', 2.4, .3, (p, u, a) => { plant(p); breathe(p, u); const w = sin(TAU * 3 * u); p.r.armR = p.r.foreR = null; p.rot('armR', 0, 0, -1.62 - .05 * w).rot('foreR', 0, 0, -1.15 - .42 * w * a).rot('handR', 0, 0, -.2 * w).hip(.04, 0).rot('spine', 0, 0, .05).rot('head', 0, -.1, -.08 + .03 * w); }],
    ['Cheer', 1, .5, (p, u, a) => { const b = abs(sin(TAU * u)); p.hip(0, -.13 + .13 * b * (1 + a * .5)).rot('spine', -.06).rot('head', -.16, 0, .06 * sin(TAU * u)); for (const [n, sd] of S) { p.foot(n, sd * .05, max(0, b - .75) * .5 * a, 0, max(0, b - .5) * 1.1); p.rot('arm' + n, 0, 0, sd * (2.35 + .22 * b * a)).rot('fore' + n, 0, 0, sd * (.5 - .4 * b)); } }],
    ['Dance', 2, .13, (p, u, a) => { const s = sin(TAU * u), b = abs(cos(TAU * 2 * u)); plant(p, .08); p.hip(.13 * s * a, -.07 - .06 * b * a).rot('hips', 0, .25 * s * a, .13 * s * a).rot('spine', 0, -.2 * s * a, -.2 * s * a).rot('chest', .06 * b, -.2 * s * a, -.05 * s).rot('head', .1 * b, .1 * s, .14 * s * a); for (const [n, sd] of S) { p.arm(n, sd, .55 + .55 * sd * s * a, .3, 1.5 + .35 * sd * s * a); p.f[n][3] = max(0, -sd * s) * .4 * a; p.f[n][1] = p.f[n][3] * .16; } }],
    ['Box', 1.3, .2, (p, u, a) => { const j = k(u, [[0, 0], [.1, 0], [.2, 1], [.36, 0], [1, 0]]), c = k(u, [[0, 0], [.44, 0], [.58, 1], [.8, 0], [1, 0]]), b = sin(TAU * 2 * u); p.foot('L', .08, 0, .26).foot('R', -.08, .05 + .05 * c, -.24, .32 + .35 * c); p.hip(0, -.13 + .02 * b, .05 * (j + c)).rot('hips', .08, -.4 + .55 * c * a - .1 * j).rot('chest', .1, -.12 + .55 * c * a - .25 * j * a).rot('head', .05, .5 - .85 * c * a + .3 * j * a); p.arm('L', 1, .75 + .75 * j, .12 - .1 * j, 2.05 - 1.95 * j).arm('R', -1, .65 + .85 * c, .15 - .1 * c, 2.15 - 2.05 * c); }],
    ['Kick', 1.7, .48, (p, u, a) => { const w = k(u, [[0, 0], [.26, 1], [.42, 0], [1, 0]]), x = k(u, [[0, 0], [.28, 0], [.46, 1], [.58, .9], [.84, 0], [1, 0]]); p.foot('L').foot('R', 0, .2 * w + .85 * x * a, -.45 * w + .75 * x, .6 * w - .7 * x); p.hip(.09 * (w + x), -.04 - .05 * w, 0).rot('hips', -.2 * x + .1 * w, .22 * x).rot('spine', -.12 * x + .15 * w).rot('head', .25 * x); p.arm('L', 1, .2 + .7 * x - .3 * w, .3, .5).arm('R', -1, .2 - .8 * x + .5 * w, .35, .6); }],
    ['Squat', 2.2, .5, (p, u, a) => { const d = .5 - .5 * cos(TAU * u); plant(p, .1); p.hip(0, -.02 - .5 * d * min(a, 1.35), -.2 * d).rot('hips', .5 * d).rot('spine', .12 * d).rot('head', -.4 * d); for (const [n, sd] of S) p.arm(n, sd, .1 + 1.75 * d, .04, .2); }],
    ['Zombie', 2, .1, (p, u, a) => { step(p, 'L', u, .2 * a, .07, .62, .2); step(p, 'R', u + .5, .13 * a, .015, .62, .1); const s = sin(TAU * u); p.hip(.08 * s * a, -.07).rot('hips', .12, 0, .1 * s * a).rot('spine', .18, .1 * s, -.16 * s * a).rot('head', .15, .1 * s, .28 + .14 * s * a); p.arm('L', 1, 1.55 + .1 * s, .02, .2).arm('R', -1, 1.25 - .14 * s, .04, .45); p.rot('handL', .7).rot('handR', .85); }],
  ],
  quad: [
    ['Idle', 4, .2, (p, u, a) => { const s = sin(TAU * 2 * u); p.hip(0, -.02 + .008 * s).rot('chest', -.015 * s * a).rot('neck', .04 * s * a, .12 * sin(TAU * u) * a).rot('head', .05 * s, .2 * sin(TAU * u + .6) * a); tail(p, u * 2, .3 * a); for (const q of Q4) p.foot(q); }],
    ['Walk', 1.3, .1, (p, u, a) => { quadGait(p, u, a, [.25, .75, 0, .5], .3, .13, .66); const s = sin(TAU * u), c = cos(TAU * 2 * u); p.hip(0, -.03 + .012 * c).rot('hips', 0, .05 * s * a, .03 * s).rot('chest', 0, -.07 * s * a).rot('neck', .06 * c * a).rot('head', -.05 * c * a, .03 * s); tail(p, u, .2 * a); }],
    ['Trot', .75, .1, (p, u, a) => { quadGait(p, u, a, [0, .5, .5, 0], .34, .24, .46); const c = cos(TAU * 2 * (u - .22)); p.hip(0, -.04 - .035 * c * a).rot('neck', -.08 + .05 * c).rot('head', .06 - .05 * c); tail(p, u, .16 * a); }],
    ['Gallop', .56, .3, (p, u, a) => { quadGait(p, u, a, [.52, .62, 0, .1], .55, .34, .34); const s = sin(TAU * (u + .1)), c = cos(TAU * (u + .1)); p.hip(0, -.05 + .06 * s * a).rot('hips', .12 * c * a).rot('spine', -.1 * c * a + .06 * s).rot('chest', -.1 * c * a - .06 * s).rot('neck', .3 + .14 * c * a).rot('head', -.25 - .08 * c * a); p.rot('tail1', -.35 - .15 * s).rot('tail2', .1 * c).rot('tail3', .12 * c); }],
    ['Jump', 1.4, .48, (p, u, a) => { const c = max(0, k(u, [[0, 0], [.22, 1], [.34, 0], [.64, 0], [.74, .7], [1, 0]])), l = u > .3 && u < .68 ? 1 - ((u - .49) / .19) ** 2 : 0, t = k(u, [[0, 0], [.2, .1], [.36, -.35], [.5, -.05], [.64, .22], [.8, 0], [1, 0]]) * a; p.hip(0, -.03 - .25 * c * a + .6 * l * a).rot('hips', t).rot('neck', -t * .8 + .15 * c).rot('head', -.1 * c); for (const q of Q4) { const f = q[0] === 'F'; p.foot(q, 0, .6 * l * a + (f ? max(0, -t) * 1.6 : max(0, t) * .9) + .12 * l, (f ? .3 : -.3) * l, (f ? .3 : .9) * l); } tail(p, u, .1); p.rot('tail1', -.5 * l); }],
    ['Bow', 2.4, .5, (p, u, a) => { const d = k(u, [[0, 0], [.3, 1], [.7, 1], [1, 0]]) * min(1.3, a); p.hip(0, -.02, -.05 * d).rot('hips', .3 * d).rot('neck', -.5 * d).rot('head', .15 * d, .1 * sin(TAU * 3 * u) * d); for (const q of Q4) p.foot(q, 0, 0, q[0] === 'F' ? .22 * d : 0); tail(p, u * 6, .5 * d + .1); p.rot('tail1', -.5 * d); }],
    ['Shake', 1.6, .3, (p, u, a) => { const e = sin(PI * u) ** 2 * a, w = i => sin(TAU * 7 * u - i * .7) * e; p.hip(0, -.05 * e).rot('hips', 0, 0, .1 * w(3)).rot('spine', 0, 0, .14 * w(2)).rot('chest', 0, 0, .12 * w(1)).rot('neck', .1 * e, 0, .2 * w(.6)).rot('head', .1 * e, 0, .4 * w(0)); for (const q of Q4) p.foot(q); tail(p, u * 7, .5 * e); }],
    ['Sniff', 3, .4, (p, u, a) => { const d = k(u, [[0, 0], [.25, 1], [.75, 1], [1, 0]]); p.hip(0, -.03 - .04 * d).rot('chest', .1 * d).rot('neck', .75 * d * min(1.2, a), .2 * sin(TAU * 2 * u) * d).rot('head', -.15 * d + .05 * sin(TAU * 10 * u) * d); for (const q of Q4) p.foot(q, 0, 0, q === 'FL' ? .12 * d : 0); tail(p, u * 4, .3 * a); }],
  ],
  prop: [
    ['Bounce', 1, .5, (p, u, a) => { const t = fr(u + .5) * 2 - 1, y = 1 - t * t, q = max(0, 1 - y * 4), st = .1 * y * (1 - y) * 4; p.hip(0, .5 * y * a); squash(p, 1 - .28 * q * a + st * a); }],
    ['Hop', 1.2, .5, (p, u, a) => { const c = k(u, [[0, 0], [.22, 1], [.34, -.4], [.6, -.1], [.72, .8], [.86, -.15], [1, 0]]), l = u > .3 && u < .66 ? 1 - ((u - .48) / .18) ** 2 : 0; p.hip(0, .35 * l * a); squash(p, 1 - .24 * c * a); bend(p, .1 * cos(TAU * u) * a, 0, 0); }],
    ['Sway', 3, .25, (p, u, a) => { for (let i = 1; i < 5; i++) p.rot('b' + i, .03 * sin(TAU * 2 * u - i * .5) * a, 0, .12 * sin(TAU * u - i * .45) * a); }],
    ['Wobble', 1.4, .14, (p, u, a) => { for (let i = 0; i < 5; i++) p.rot('b' + i, .05 * cos(TAU * u - i * .5) * a, 0, .1 * sin(TAU * 2 * u - i * .8) * a); squash(p, 1 + .05 * sin(TAU * 4 * u) * a); }],
    ['Twist', 2, .25, (p, u, a) => { for (let i = 1; i < 5; i++) p.rot('b' + i, 0, .3 * sin(TAU * u - i * .35) * a); squash(p, 1 - .07 * sin(TAU * u) ** 2 * a); }],
    ['Dance', 1.6, .13, (p, u, a) => { const s = sin(TAU * u), b = abs(cos(TAU * 2 * u)); squash(p, 1 - .1 * b * a); p.rot('b1', 0, 0, .28 * s * a).rot('b2', 0, .2 * s * a, -.2 * s * a).rot('b3', .1 * b, .2 * s * a, -.3 * s * a).rot('b4', 0, 0, .22 * s * a); }],
    ['Float', 4, .25, (p, u, a) => { p.hip(.03 * cos(TAU * u) * a, .18 + .08 * sin(TAU * u) * a).rot('b0', .06 * cos(TAU * u) * a, .25 * sin(TAU * u) * a, .06 * sin(TAU * u + 1) * a); }],
    ['Spin', 3, .12, (p, u, a) => { p.rot('b0', 0, TAU * u, 0); p.hip(0, .02 * a * (1 - cos(TAU * 2 * u)) / 2); }],
  ],
};
const Q4 = ['FL', 'FR', 'HL', 'HR'];
function tail(p, u, a) { p.rot('tail1', 0, a * sin(TAU * u), 0).rot('tail2', 0, a * sin(TAU * u - .7), 0).rot('tail3', 0, a * sin(TAU * u - 1.4), 0); }
function quadGait(p, u, a, ph, stride, lift, duty) { Q4.forEach((q, i) => step(p, q, u + ph[i], stride * a, lift, duty, .5)); }
function squash(p, y) { p.s = [1 / Math.sqrt(y), y, 1 / Math.sqrt(y)]; }
function bend(p, x, y, z) { for (let i = 1; i < 5; i++) p.rot('b' + i, x, y, z); }

/* ---------- applying a Pose to a rig ---------- */

const DOWN = V(0, -1, 0), e = new THREE.Euler(), tm = new THREE.Matrix4();
const euler = a => Q().setFromEuler(e.set(a[0], a[1], a[2], 'XYZ'));
const swing = (from, to) => Q().setFromUnitVectors(from, to);

export function resetRig(rig) { for (const [n] of rig.order) { const b = rig.bones[n], r = rig.rest[n]; b.position.copy(r.lp); b.quaternion.copy(r.lq); b.scale.copy(r.ls); } rig.root.updateMatrixWorld(true); }

function prepare(rig) {
  const { rest, type } = rig, dir = (a, b) => rest[b].p.clone().sub(rest[a].p).normalize();
  rig.align = {}; rig.legs = [];
  if (type === 'biped') for (const s of ['L', 'R']) if (rest['arm' + s]) { rig.align['arm' + s] = swing(dir('arm' + s, 'fore' + s), DOWN); rig.align['fore' + s] = rig.align['hand' + s] = swing(dir('fore' + s, 'hand' + s), DOWN); }
  const leg = (n, pole) => rig.legs.push({ n, pole, a: rest['shin' + n].p.distanceTo(rest['leg' + n].p), b: rest['foot' + n].p.distanceTo(rest['shin' + n].p), da: dir('leg' + n, 'shin' + n), db: dir('shin' + n, 'foot' + n) });
  if (type === 'biped') for (const [s, sd] of S) leg(s, V(sd * .12, 0, 1));
  if (type === 'quad') for (const q of Q4) leg(q, V(0, 0, q[0] === 'F' ? 1 : -1));
  rig.unit = type === 'prop' ? rig.height : rig.legs.reduce((t, l) => t + l.a + l.b, 0) / rig.legs.length;
}

export function applyMotion(rig, fn, u, amount, spread = 0) {
  if (!rig.legs) prepare(rig);
  const p = new Pose(), { bones, rest, unit: L } = rig, M = {}, a = V(), q = Q();
  for (const b of Object.keys(rest)) p.r[b] = [0, 0, 0];
  fn(p, u, amount);
  resetRig(rig);
  if (rig.type === 'biped') for (const [s, sd] of S) (p.r['arm' + s] ||= [0, 0, 0])[2] += sd * (rig.spread + spread) * max(0, 1 - abs(p.r['arm' + s][2]) / 1.2);
  const setWorld = (n, w) => { const b = bones[n]; b.parent.getWorldQuaternion(q); b.quaternion.copy(q.invert().multiply(w)); b.updateMatrixWorld(true); };
  const root = rig.order[0][0], place = () => { const b = bones[root]; a.set(p.h[0], p.h[1], p.h[2]).multiplyScalar(L).add(rest[root].p); b.position.copy(b.parent.worldToLocal(a)); b.updateMatrixWorld(true); };
  place();
  const isLeg = /^(leg|shin|foot)/;
  for (const [n, parent] of ORDER[rig.type]) {
    if (isLeg.test(n)) continue;
    M[n] = (parent ? M[parent].clone() : Q()).multiply(p.r[n] ? euler(p.r[n]) : Q());
    if (bones[n]) setWorld(n, M[n].clone().multiply(rig.align[n] || Q()).multiply(rest[n].q));
  }
  if (p.s) bones.b0.scale.multiply(a.set(...p.s));
  if (!rig.legs.length) { rig.root.updateMatrixWorld(true); return p; }
  const goal = rig.legs.map(l => { const f = p.f[l.n] || [0, 0, 0, 0]; return { f, t: V(f[0], f[1], f[2]).multiplyScalar(L).add(rest['foot' + l.n].p) }; });
  for (let i = 0; i < 3; i++) { // sink the hips until every leg can reach its foot
    let need = 0;
    rig.legs.forEach((l, j) => { bones['leg' + l.n].getWorldPosition(a); const r = (l.a + l.b) * .998, h = Math.hypot(a.x - goal[j].t.x, a.z - goal[j].t.z); need = max(need, a.y - goal[j].t.y - Math.sqrt(max(r * r - h * h, 0))); });
    if (need < 1e-5) break;
    p.h[1] -= min(need / L, .4); place();
  }
  rig.legs.forEach((l, j) => {
    const { f, t } = goal[j], h = bones['leg' + l.n].getWorldPosition(V()), d = t.clone().sub(h), len = min(max(d.length(), abs(l.a - l.b) + 1e-4), (l.a + l.b) * .9995);
    d.normalize();
    const pole = l.pole.clone().applyQuaternion(M.hips); pole.addScaledVector(d, -pole.dot(d)).normalize();
    const ca = (l.a * l.a + len * len - l.b * l.b) / (2 * l.a * len), up = d.clone().multiplyScalar(ca).addScaledVector(pole, Math.sqrt(max(0, 1 - ca * ca)));
    const knee = h.clone().addScaledVector(up, l.a), low = h.clone().addScaledVector(d, len).sub(knee).normalize();
    setWorld('leg' + l.n, swing(l.da, up).multiply(rest['leg' + l.n].q));
    setWorld('shin' + l.n, swing(l.db, low).multiply(rest['shin' + l.n].q));
    setWorld('foot' + l.n, euler([f[3], 0, 0]).multiply(rest['foot' + l.n].q));
  });
  return p;
}
let ORDER = {};
export const setOrder = o => { ORDER = o; };

/* ---------- baking to an ordinary animation clip ---------- */

export function bakeClip(rig, [name, seconds, , fn], { speed = 1, amount = 1, spread = 0 } = {}) {
  const N = max(8, Math.round(seconds / speed * 30)), times = [], q = {}, pos = [], scl = [], root = rig.order[0][0];
  for (const [n] of rig.order) q[n] = [];
  let travel = 0, last = null;
  for (let i = 0; i <= N; i++) {
    const p = applyMotion(rig, fn, i === N ? 0 : i / N, amount, spread);
    if (name === 'Spin' && i === N) applyMotion(rig, fn, 1, amount, spread);
    times.push(i / 30);
    for (const [n] of rig.order) { const a = q[n], b = rig.bones[n].quaternion, m = a.length; const s = m && a[m - 4] * b.x + a[m - 3] * b.y + a[m - 2] * b.z + a[m - 1] * b.w < 0 ? -1 : 1; a.push(b.x * s, b.y * s, b.z * s, b.w * s); }
    rig.bones[root].position.toArray(pos, pos.length); rig.bones[root].scale.toArray(scl, scl.length);
    const f = Object.values(p.f)[0]; if (f) { if (last && f[2] < last[2] - 1e-4) travel = max(travel, (last[2] - f[2]) * rig.unit * 30); last = f; }
  }
  resetRig(rig);
  const id = n => rig.bones[n].uuid, tracks = rig.order.map(([n]) => new THREE.QuaternionKeyframeTrack(id(n) + '.quaternion', times, q[n]));
  tracks.push(new THREE.VectorKeyframeTrack(id(root) + '.position', times, pos));
  if (rig.type === 'prop') tracks.push(new THREE.VectorKeyframeTrack(id(root) + '.scale', times, scl));
  const clip = new THREE.AnimationClip(name, N / 30, tracks);
  clip.userData = { travel: /Walk|Run|Sneak|Zombie|Trot|Gallop/.test(name) ? travel : 0 };
  return clip;
}
