// Finds joints in a plain mesh, builds a skeleton, and computes skin weights.
import * as THREE from 'three';
import { Voxels, FAR } from './voxel.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const both = f => ['L', 'R'].flatMap(f);

// [joint, parent, tail (joint or end point), exported bone name]
export const LAYOUT = {
  biped: [
    ['hips', null, 'spine', 'Hips'], ['spine', 'hips', 'chest', 'Spine'], ['chest', 'spine', 'neck', 'Chest'],
    ['neck', 'chest', 'head', 'Neck'], ['head', 'neck', 'headTop', 'Head'],
    ...both(s => { const n = s === 'L' ? 'Left' : 'Right'; return [
      ['arm' + s, 'chest', 'fore' + s, n + 'Arm'], ['fore' + s, 'arm' + s, 'hand' + s, n + 'ForeArm'], ['hand' + s, 'fore' + s, 'tip' + s, n + 'Hand'],
      ['leg' + s, 'hips', 'shin' + s, n + 'UpLeg'], ['shin' + s, 'leg' + s, 'foot' + s, n + 'Leg'], ['foot' + s, 'shin' + s, 'toe' + s, n + 'Foot']]; }),
  ],
  quad: [
    ['hips', null, 'spine', 'Hips'], ['spine', 'hips', 'chest', 'Spine'], ['chest', 'spine', 'neck', 'Chest'],
    ['neck', 'chest', 'head', 'Neck'], ['head', 'neck', 'headTop', 'Head'],
    ['tail1', 'hips', 'tail2', 'Tail1'], ['tail2', 'tail1', 'tail3', 'Tail2'], ['tail3', 'tail2', 'tailTip', 'Tail3'],
    ...['F', 'H'].flatMap(e => both(s => { const n = (e === 'F' ? 'Front' : 'Hind') + (s === 'L' ? 'Left' : 'Right'), q = e + s; return [
      ['leg' + q, e === 'F' ? 'chest' : 'hips', 'shin' + q, n + 'UpLeg'], ['shin' + q, 'leg' + q, 'foot' + q, n + 'Leg'], ['foot' + q, 'shin' + q, 'toe' + q, n + 'Foot']]; })),
  ],
  prop: [0, 1, 2, 3, 4].map(i => ['b' + i, i ? 'b' + (i - 1) : null, i < 4 ? 'b' + (i + 1) : 'top', 'Bend' + (i + 1)]),
};

/* ---------- plain geometry in, one normalised mesh set out ---------- */

// Copies every mesh, in its current pose, into world-space geometry.
export function bake(source) {
  source.updateMatrixWorld(true);
  const parts = [], p = V();
  source.traverse(o => {
    if (!o.isMesh || !o.geometry?.attributes.position?.count || o.visible === false) return;
    const g = o.geometry, n = g.attributes.position.count, out = new THREE.BufferGeometry();
    const deformed = o.isSkinnedMesh || o.morphTargetInfluences?.some(x => x);
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) o.getVertexPosition(i, p).applyMatrix4(o.matrixWorld).toArray(pos, i * 3);
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    for (const k of ['uv', 'uv1', 'color']) if (g.attributes[k]) {
      const a = g.attributes[k], arr = new Float32Array(n * a.itemSize);
      for (let i = 0; i < n; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
      out.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
    }
    const idx = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i);
    if (o.matrixWorld.determinant() < 0) for (let i = 0; i + 2 < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    out.setIndex(idx);
    if (g.attributes.normal && !deformed) {
      const m = new THREE.Matrix3().getNormalMatrix(o.matrixWorld), a = g.attributes.normal, arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) p.fromBufferAttribute(a, i).applyMatrix3(m).normalize().toArray(arr, i * 3);
      out.setAttribute('normal', new THREE.BufferAttribute(arr, 3));
    } else out.computeVertexNormals();
    for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
    parts.push({ geometry: out, material: o.material, name: o.name });
  });
  return parts;
}
export function transform(parts, m) { for (const p of parts) p.geometry.applyMatrix4(m); }
export function normalise(parts, size = 1.7) {
  const box = new THREE.Box3();
  for (const p of parts) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
  const d = box.getSize(V()), c = box.getCenter(V()), k = size / Math.max(d.x, d.y, d.z);
  transform(parts, new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z)));
}
export function voxelise(parts) {
  let n = 0;
  for (const p of parts) n += p.geometry.index.count;
  const out = new Float32Array(n * 3);
  let k = 0;
  for (const { geometry: g } of parts) { const a = g.attributes.position.array; for (const i of g.index.array) { out[k++] = a[i * 3]; out[k++] = a[i * 3 + 1]; out[k++] = a[i * 3 + 2]; } }
  return new Voxels(out);
}

/* ---------- what kind of thing is it, and which way does it face ---------- */

function islands(vx, y) {
  const { nx, nz } = vx, iy = Math.floor((y - vx.o.y) / vx.s), seen = new Set(), out = [];
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const i = vx.at(x, iy, z);
    if (!vx.solid[i] || seen.has(i)) continue;
    const st = [[x, z]], cells = []; seen.add(i);
    while (st.length) {
      const [a, b] = st.pop(); cells.push([a, b]);
      for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) { const q = vx.at(a + j, iy, b + k); if (vx.solid[q] && !seen.has(q)) { seen.add(q); st.push([a + j, b + k]); } }
    }
    if (cells.length > 3) out.push(cells);
  }
  return out;
}
export function guessType(vx) {
  const s = vx.box.getSize(V()), votes = { 1: 0, 2: 0, 4: 0 };
  for (let f = .04; f < .3; f += .02) { const n = islands(vx, vx.box.min.y + s.y * f).length; if (n >= 3) votes[4]++; else if (n) votes[n]++; }
  if (votes[4] >= 5 && Math.max(s.x, s.z) > s.y * .55) return 'quad';
  if (votes[2] >= 7 && s.y > Math.min(s.x, s.z) * 1.6) return 'biped';
  return 'prop';
}
// Returns the turn around the vertical axis that makes the model face +z.
export function facing(vx, type) {
  if (type === 'prop') return 0;
  const box = vx.box, H = box.max.y - box.min.y, c = box.getCenter(V()), p = V();
  const mean = (lo, hi) => { const m = V(); let n = 0; for (const i of vx.list) { vx.pos(i, p); const f = (p.y - box.min.y) / H; if (f >= lo && f <= hi) { m.add(p); n++; } } return m.divideScalar(n || 1).sub(c); };
  const s = box.getSize(V());
  if (type === 'quad') {
    const top = mean(.82, 1);
    return s.x > s.z * 1.1 ? (top.x > 0 ? -Math.PI / 2 : Math.PI / 2) : top.z < 0 ? Math.PI : 0;
  }
  const d = mean(0, .035).sub(mean(.08, .14));
  return s.z > s.x * 1.1 ? (d.x > 0 ? -Math.PI / 2 : Math.PI / 2) : d.z < -vx.s * .25 ? Math.PI : 0;
}

/* ---------- joints ---------- */

function farthest(vx, dist, keep) {
  let best = -1, bd = -1; const p = V();
  for (const i of vx.list) if (dist[i] < FAR && dist[i] > bd && keep(vx.pos(i, p))) { bd = dist[i]; best = i; }
  return best < 0 ? null : { i: best, d: bd, p: vx.pos(best) };
}
function bandAt(bands, step, d) {
  let k = clamp(Math.round(d / step - .5), 0, bands.length - 1);
  while (k > 0 && !bands[k].n) k--;
  return bands[k].c.clone();
}
// Follows a leg up from the ground, slice by slice.
function climb(vx, start, top, r, cx) {
  const side = Math.sign(start.x - cx);
  const rows = [], c = start.clone(), p = V();
  for (let y = vx.box.min.y + vx.s * .5; y < top; y += vx.s) {
    const m = V(); let n = 0; const iy = Math.floor((y - vx.o.y) / vx.s);
    for (let z = 0; z < vx.nz; z++) for (let x = 0; x < vx.nx; x++) { const i = vx.at(x, iy, z); if (vx.solid[i]) { vx.pos(i, p); if ((p.x - cx) * side > 0 && Math.hypot(p.x - c.x, p.z - c.z) < r) { m.add(p); n++; } } }
    if (n) { m.divideScalar(n); c.lerp(m, .7); }
    rows.push(V(c.x, y, c.z));
  }
  return y => rows[clamp(Math.round((y - vx.box.min.y) / vx.s - .5), 0, rows.length - 1)].clone().setY(y);
}

function findBiped(vx) {
  const { box, s } = vx, y0 = box.min.y, H = box.max.y - y0, Y = f => y0 + H * f, p = V(), J = {};
  // middle: average of the left and right edges of the head and of the feet
  const mid = (lo, hi) => { let a = FAR, b = -FAR, zs = 0, n = 0; for (const i of vx.list) { vx.pos(i, p); if (p.y >= lo && p.y <= hi) { a = Math.min(a, p.x); b = Math.max(b, p.x); zs += p.z; n++; } } return { x: (a + b) / 2, w: (b - a) / 2, z: zs / (n || 1), n }; };
  const cx = mid(Y(.9), Y(1)).x;
  // crotch: how high the gap between the legs reaches. Touching thighs count as a gap
  // while the body is much thinner front to back at the middle than beside it.
  const depth = (ix, iy) => { let n = 0; for (let z = 0; z < vx.nz; z++) n += vx.solid[vx.at(ix, iy, z)]; return n; };
  let crotch = 0, misses = 0;
  for (let y = Y(.06); y < Y(.62) && misses < 3; y += s) {
    const iy = Math.floor((y - vx.o.y) / s), ix = Math.floor((cx - vx.o.x) / s), side = Math.round(H * .055 / s);
    const beside = Math.min(depth(ix - side, iy), depth(ix + side, iy)), here = Math.min(depth(ix - 1, iy), depth(ix, iy), depth(ix + 1, iy));
    if (here < Math.max(1, beside * .66)) { crotch = y; misses = 0; } else if (crotch) misses++;
  }
  crotch = crotch > Y(.16) ? crotch : Y(.45);
  const pelvis = vx.nearestSolid(V(cx, crotch + H * .06, mid(crotch, crotch + H * .1).z), 12);
  const topV = farthest(vx, vx.distance([pelvis]), q => q.y > Y(.9) && Math.abs(q.x - cx) < H * .15);
  const core = [...vx.line(vx.pos(pelvis), topV ? topV.p.clone().setX(cx) : V(cx, Y(.95), 0))];
  const fromCore = vx.distance(core), hands = {};
  for (const [k, sd] of [['L', 1], ['R', -1]]) hands[k] = farthest(vx, fromCore, q => (q.x - cx) * sd > 0 && q.y > Math.max(crotch - H * .14, Y(.2)));
  // arms: walk in from each fingertip until the cross-section suddenly widens into the torso
  const arms = {}, step = s * 1.5;
  for (const k of ['L', 'R']) {
    const t = hands[k];
    if (!t || t.d < H * .16) continue;
    const dist = vx.distance([t.i]), b = vx.bands(dist, step, H * .75), seen = [];
    let len = 0;
    for (let i = 1; i < b.length && !len; i++) {
      const d = (i + .5) * step, med = [...seen].sort((x, y) => x - y)[seen.length >> 1] || 1;
      if (d > H * .16 && b[i].n > med * 2.1 && (b[i + 1]?.n || 0) > med * 2.1) len = d;
      seen.push(b[i].n);
    }
    arms[k] = { dist, b, len: clamp(len || H * .42, H * .16, H * .5), tip: t.p };
  }
  if (arms.L && arms.R) { const m = (arms.L.len + arms.R.len) / 2; for (const k of ['L', 'R']) arms[k].len = m; }
  // A real arm joins high up. Anything joining low is a coat hem or a hand resting on the hip.
  const joinsLow = k => arms[k] && bandAt(arms[k].b, step, arms[k].len * .96).y < crotch + (Y(.84) - crotch) * .45;
  if (joinsLow('L') || joinsLow('R')) { delete arms.L; delete arms.R; }
  // neck: thinnest slice between the shoulders and the widest part of the head, arms left out
  const isArm = i => ['L', 'R'].some(k => arms[k] && arms[k].dist[i] < arms[k].len);
  const area = new Map();
  for (const i of vx.list) { if (isArm(i)) continue; vx.pos(i, p); const r = Math.round((p.y - y0) / s); area.set(r, (area.get(r) || 0) + 1); }
  const rows = Math.round(H / s), lo = arms.L ? Math.round((crotch - y0 + H * .12) / s) : Math.round(rows * .76), hi = Math.round(rows * .94);
  let neckR = Math.round(rows * .84), bs = FAR;
  for (let r = lo; r < hi; r++) {
    const a = area.get(r) || 0; let above = 0, below = 0;
    for (const [q, v] of area) { if (q > r) above = Math.max(above, v); if (q < r && q > r - rows * .3) below = Math.max(below, v); }
    if (above > a * 1.12 && below > a * 1.12) { const sc = a / Math.min(above, below); if (sc < bs) { bs = sc; neckR = r; } }
  }
  const neckY = y0 + neckR * s, top = box.max.y, torso = neckY - crotch;
  const zAt = (y, r = H * .07) => { let z = 0, n = 0; for (const i of vx.list) { vx.pos(i, p); if (Math.abs(p.y - y) < s && Math.abs(p.x - cx) < r) { z += p.z; n++; } } return n ? z / n : 0; };
  J.hips = V(cx, crotch + torso * .16, zAt(crotch + torso * .16));
  J.spine = V(cx, crotch + torso * .4, zAt(crotch + torso * .4));
  J.chest = V(cx, crotch + torso * .64, zAt(crotch + torso * .64));
  J.neck = V(cx, neckY - torso * .03, zAt(neckY - torso * .03));
  J.head = V(cx, neckY + (top - neckY) * .16, zAt(neckY + (top - neckY) * .16));
  J.headTop = V(cx, top - s, J.head.z);
  const body = mid(crotch + torso * .5, crotch + torso * .6);
  for (const [k, sd] of [['L', 1], ['R', -1]]) {
    const a = arms[k];
    if (a) {
      J['tip' + k] = a.tip.clone();
      J['hand' + k] = bandAt(a.b, step, a.len * .25);
      J['fore' + k] = bandAt(a.b, step, a.len * .58);
      J['arm' + k] = bandAt(a.b, step, a.len * .9);
    } else { // arms fused to the body: average human proportions, for the user to drag into place
      const w = Math.min(body.w, H * .16) * .85, z = J.chest.z;
      J['arm' + k] = V(cx + sd * w, neckY - torso * .14, z);
      J['fore' + k] = V(cx + sd * w * 1.12, neckY - torso * .14 - H * .18, z);
      J['hand' + k] = V(cx + sd * w * 1.15, neckY - torso * .14 - H * .32, z);
      J['tip' + k] = V(cx + sd * w * 1.15, neckY - torso * .14 - H * .42, z);
    }
    let foot = V(), n = 0;
    for (const i of vx.list) { vx.pos(i, p); if (p.y < Y(.05) && (p.x - cx) * sd > 0) { foot.add(p); n++; } }
    foot = n ? foot.divideScalar(n) : V(cx + sd * H * .06, y0, 0);
    let toeZ = -FAR; for (const i of vx.list) { vx.pos(i, p); if (p.y < Y(.05) && (p.x - cx) * sd > 0) toeZ = Math.max(toeZ, p.z); }
    const hipY = crotch + torso * .06, ankle = y0 + clamp((crotch - y0) * .13, s * 1.5, H * .06);
    const leg = climb(vx, foot, crotch, H * .085, cx);
    J['foot' + k] = leg(ankle + s);
    J['foot' + k].y = ankle;
    J['shin' + k] = leg((ankle + hipY) * .5);
    const hx = leg(crotch - s * 2);
    J['leg' + k] = V(hx.x, hipY, hx.z);
    J['toe' + k] = V(foot.x, y0 + s, Math.max(toeZ - s, J['foot' + k].z + s));
  }
  // how far the arms must hang from the body to clear it
  let wide = 0;
  for (const i of vx.list) if (!isArm(i)) { vx.pos(i, p); if (p.y > crotch && p.y < neckY - torso * .3) wide = Math.max(wide, Math.abs(p.x - cx)); }
  const reach = J.armL.distanceTo(J.foreL);
  return { J, cx, fused: !arms.L || !arms.R, spread: arms.L ? clamp(Math.atan2(wide + H * .015 - Math.abs(J.armL.x - cx), reach), .08, .6) : .08 };
}

function findQuad(vx) {
  const { box, s } = vx, y0 = box.min.y, H = box.max.y - y0, p = V(), J = {}, c = box.getCenter(V());
  const low = []; for (const i of vx.list) { vx.pos(i, p); if (p.y < y0 + H * .1) low.push(p.clone()); }
  const zs = low.map(q => q.z).sort((a, b) => a - b), zm = (zs[Math.floor(zs.length * .04)] + zs[Math.floor(zs.length * .96)]) / 2;
  const cx = (Math.min(...low.map(q => q.x)) + Math.max(...low.map(q => q.x))) / 2;
  const feet = {};
  for (const [e, ez] of [['F', 1], ['H', -1]]) for (const [k, sd] of [['L', 1], ['R', -1]]) {
    const q = low.filter(a => (a.z - zm) * ez > 0 && (a.x - cx) * sd > 0), m = V();
    if (q.length) { q.forEach(a => m.add(a)); m.divideScalar(q.length); } else m.set(cx + sd * box.getSize(V()).x * .25, y0, zm + ez * box.getSize(V()).z * .25);
    feet[e + k] = m;
  }
  const zF = (feet.FL.z + feet.FR.z) / 2, zH = (feet.HL.z + feet.HR.z) / 2, len = zF - zH;
  // belly and back, measured half way between the legs
  let belly = FAR, back = -FAR;
  for (const i of vx.list) { vx.pos(i, p); if (Math.abs(p.z - (zF + zH) / 2) < len * .12 && Math.abs(p.x - cx) < s * 2) { belly = Math.min(belly, p.y); back = Math.max(back, p.y); } }
  if (belly === FAR) { belly = y0 + H * .4; back = y0 + H * .7; }
  if (belly < y0 + H * .12) belly = y0 + H * .35;
  const thick = back - belly, sy = back - thick * .35;
  J.hips = V(cx, sy, zH + len * .04); J.spine = V(cx, sy, zH + len * .5); J.chest = V(cx, sy, zF - len * .12);
  const fromHips = vx.distance([vx.nearestSolid(J.hips, 10)]);
  const nose = farthest(vx, fromHips, q => q.z > zF - len * .1 && q.y > belly) || { p: V(cx, box.max.y, box.max.z), i: vx.nearestSolid(V(cx, box.max.y, box.max.z), 20) };
  const nd = vx.distance([nose.i]), st = s * 2, chestV = vx.nearestSolid(J.chest, 10), L = Math.min(nd[chestV], len * 2);
  const b = vx.bands(nd, st, L + st);
  J.headTop = nose.p.clone().setX(cx);
  J.head = bandAt(b, st, L * .42).setX(cx);
  J.neck = V(cx, sy + thick * .12, zF + len * .04).lerp(J.head, .12);
  const tail = farthest(vx, fromHips, q => q.z < zH - s * 2 && q.y > y0 + H * .15);
  if (tail && tail.d > len * .3) {
    const td = vx.distance([tail.i]), tl = td[vx.nearestSolid(J.hips, 10)], tb = vx.bands(td, st, tl + st);
    J.tail1 = bandAt(tb, st, tl * .72); J.tail2 = bandAt(tb, st, tl * .45); J.tail3 = bandAt(tb, st, tl * .22); J.tailTip = tail.p.clone();
  }
  for (const q of ['FL', 'FR', 'HL', 'HR']) {
    const f = feet[q], up = belly + thick * .3, leg = climb(vx, f, belly, H * .11, cx), ankle = y0 + (up - y0) * .13, hipZ = (q[0] === 'F' ? zF : zH);
    J['foot' + q] = leg(ankle); J['shin' + q] = leg(y0 + (up - y0) * .5);
    const t = leg(belly - s * 2); J['leg' + q] = V(t.x, up, (t.z + hipZ) / 2);
    J['toe' + q] = V(f.x, y0 + s, f.z + H * .05);
  }
  return { J, cx, spread: 0 };
}
function findProp(vx) {
  const b = vx.box, c = b.getCenter(V()), J = {}, h = b.max.y - b.min.y;
  for (let i = 0; i < 5; i++) J['b' + i] = V(c.x, b.min.y + h * i / 5, c.z);
  J.top = V(c.x, b.max.y, c.z);
  return { J, cx: c.x, spread: 0 };
}
export const findJoints = (vx, type) => ({ biped: findBiped, quad: findQuad, prop: findProp })[type](vx);

/* ---------- skin weights ---------- */

export function skinWeights(vx, type, J, parts, trunk) {
  const rows = LAYOUT[type].filter(r => J[r[0]]), B = rows.length;
  if (type === 'prop') {
    const y0 = J.b0.y, h = J.top.y - y0;
    return parts.map(({ geometry: g }) => {
      const a = g.attributes.position, n = a.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const f = clamp((a.getY(i) - y0) / h * 5 - .5, 0, 4), k = Math.min(3, Math.floor(f)), t = f - k; si.set([k, k + 1, 0, 0], i * 4); sw.set([1 - t, t, 0, 0], i * 4); }
      return { si, sw };
    });
  }
  const slot = new Int32Array(vx.n).fill(-1), N = vx.list.length;
  vx.list.forEach((v, k) => { slot[v] = k; });
  let W = new Float32Array(N * B); const p = V(), q = V(), seg = new THREE.Line3();
  const half = type === 'biped' ? trunk : Math.abs(J.legFL.x - J.legFR.x) * .35;
  rows.forEach(([name, , tail], b) => {
    const a = J[name], e = J[tail] || a, seeds = new Set(vx.line(a, e));
    const add = (u, v) => vx.line(u, v).forEach(i => seeds.add(i));
    if (['hips', 'spine', 'chest'].includes(name)) { // the trunk is wide, so give it width
      for (const sd of [-1, 1]) add(a.clone().add(V(sd * half, 0, 0)), e.clone().add(V(sd * half * (tail === 'neck' ? .5 : 1), 0, 0)));
      if (type === 'quad') { const dn = V(0, -(J.hips.y - J.legFL.y) * .9, 0); add(a.clone().add(dn), e.clone().add(tail === 'neck' ? V() : dn)); }
    }
    const d = vx.distance(seeds);
    seg.set(a, e);
    for (let k = 0; k < N; k++) {
      let x = d[vx.list[k]];
      if (x === FAR) { vx.pos(vx.list[k], p); x = p.distanceTo(seg.closestPointToPoint(p, true, q)) * 1.5; }
      W[k * B + b] = 1 / (x + vx.s) ** 4;
    }
  });
  const unit = w => { for (let k = 0; k < N; k++) { let t = 0; for (let b = 0; b < B; b++) t += w[k * B + b]; for (let b = 0; b < B; b++) w[k * B + b] /= t; } };
  unit(W);
  const near = [1, -1, vx.nx, -vx.nx, vx.nx * vx.ny, -vx.nx * vx.ny];
  for (let r = 0; r < 4; r++) { // soften the creases
    const next = W.slice();
    for (let k = 0; k < N; k++) for (const m of near) { const o = slot[vx.list[k] + m]; if (o >= 0) for (let b = 0; b < B; b++) next[k * B + b] += W[o * B + b]; }
    unit(next); W = next;
  }
  const w = new Float32Array(B);
  return parts.map(({ geometry: g }) => {
    const a = g.attributes.position, n = a.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(a, i); w.fill(0);
      const fx = (p.x - vx.o.x) / vx.s - .5, fy = (p.y - vx.o.y) / vx.s - .5, fz = (p.z - vx.o.z) / vx.s - .5;
      const x = Math.floor(fx), y = Math.floor(fy), z = Math.floor(fz); let sum = 0;
      for (let c = 0; c < 8; c++) {
        const X = c & 1, Y = c >> 1 & 1, Z = c >> 2, k = slot[vx.at(x + X, y + Y, z + Z)];
        if (!(k >= 0)) continue;
        const m = (X ? fx - x : 1 - fx + x) * (Y ? fy - y : 1 - fy + y) * (Z ? fz - z : 1 - fz + z);
        sum += m; for (let b = 0; b < B; b++) w[b] += W[k * B + b] * m;
      }
      if (sum < 1e-6) { const k = slot[vx.nearestSolid(p)]; if (k >= 0) for (let b = 0; b < B; b++) w[b] = W[k * B + b]; else w[0] = 1; }
      let t = 0;
      for (let c = 0; c < 4; c++) { let m = 0; for (let b = 1; b < B; b++) if (w[b] > w[m]) m = b; si[i * 4 + c] = m; sw[i * 4 + c] = w[m]; t += w[m]; w[m] = 0; }
      for (let c = 0; c < 4; c++) { sw[i * 4 + c] /= t; if (!sw[i * 4 + c]) si[i * 4 + c] = 0; }
    }
    return { si, sw };
  });
}

/* ---------- a rig is a set of named joints on real bones ---------- */

export function describeRig(type, bones, root, extra = {}) {
  root.updateMatrixWorld(true);
  const rest = {}, order = LAYOUT[type].filter(r => bones[r[0]]);
  for (const [n] of order) { const b = bones[n]; rest[n] = { p: b.getWorldPosition(V()), q: b.getWorldQuaternion(new THREE.Quaternion()), lp: b.position.clone(), lq: b.quaternion.clone(), ls: b.scale.clone() }; }
  return { type, bones, root, rest, order, spread: .1, ...extra };
}
export function buildRig(type, J, parts, weights) {
  const root = new THREE.Group(), bones = {}, rows = LAYOUT[type].filter(r => J[r[0]]);
  root.name = 'Model';
  for (const [n, parent, , label] of rows) {
    const b = bones[n] = new THREE.Bone(); b.name = label;
    b.position.copy(J[n]); if (parent) b.position.sub(J[parent]);
    (parent ? bones[parent] : root).add(b);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(rows.map(r => bones[r[0]]));
  parts.forEach((part, i) => {
    const g = part.geometry;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(weights[i].si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weights[i].sw, 4));
    const m = new THREE.SkinnedMesh(g, part.material);
    m.name = part.name || 'Mesh' + (i + 1); m.castShadow = true; m.frustumCulled = false;
    root.add(m); m.bind(skeleton, new THREE.Matrix4());
  });
  return describeRig(type, bones, root, { J: Object.fromEntries(Object.entries(J).map(([n, v]) => [n, v.clone()])) });
}

/* ---------- skeletons that came with the file ---------- */

export function mapSkeleton(root) {
  const all = []; root.traverse(o => { if (o.isBone) all.push(o); });
  const found = {};
  for (const b of all) {
    let n = b.name.replace(/^.*(mixamorig\d*|:|bip\d+)[ _:]?/i, '').replace(/^(def|b|j|ccbase)[-_]+/i, '');
    if (/twist|roll|ik|pole|end|nub|finger|thumb|index|middle|ring|pinky|toe|eye|jaw|breast/i.test(n)) continue;
    const sd = /left|(^|[ ._-])l([ ._-]|$)/i.test(n) || /^L(?=[A-Z])|[a-z]L$/.test(n) ? 'L' : /right|(^|[ ._-])r([ ._-]|$)/i.test(n) || /^R(?=[A-Z])|[a-z]R$/.test(n) ? 'R' : '';
    n = n.toLowerCase().replace(/left|right/g, '').replace(/(^|[ ._-])[lr](?=[ ._-]|$)/g, '').replace(/[^a-z0-9]/g, '');
    const put = k => { found[k] ||= b; };
    if (!sd) {
      if (/^(hips?|pelvis)/.test(n)) put('hips'); else if (/^neck/.test(n)) put('neck'); else if (/^head/.test(n)) put('head');
      else if (/^(upper)?chest/.test(n)) found.chest = b;
      else if (/^spine/.test(n)) { if (found.spine) found.chest = b; else found.spine = b; }
    } else if (/clav|shoulder|collar/.test(n)) continue;
    else if (/(fore|lower)arm|elbow|armlower/.test(n)) put('fore' + sd); else if (/hand|wrist/.test(n)) put('hand' + sd);
    else if (/arm/.test(n)) put('arm' + sd); else if (/foot|ankle/.test(n)) put('foot' + sd);
    else if (/up(per)?leg|thigh|legupper/.test(n)) put('leg' + sd); else if (/leg|calf|shin|knee/.test(n)) put('shin' + sd);
  }
  const need = ['hips', 'head', ...both(s => ['arm', 'fore', 'hand', 'leg', 'shin', 'foot'].map(x => x + s))];
  if (!need.every(k => found[k])) return null;
  const under = (a, b) => { for (let o = found[a].parent; o; o = o.parent) if (o === found[b]) return true; return false; };
  return ['L', 'R'].every(s => under('fore' + s, 'arm' + s) && under('hand' + s, 'fore' + s) && under('shin' + s, 'leg' + s) && under('foot' + s, 'shin' + s) && under('leg' + s, 'hips')) ? found : null;
}
