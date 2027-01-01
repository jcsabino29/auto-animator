// Three original sample models, sculpted from rounded shapes and meshed on the spot.
// They carry no skeleton: they go through the same auto-rig as any file you open.
import * as THREE from 'three';

// [ax,ay,az, bx,by,bz, radiusA, radiusB, colour, mirrored]
const KID = [
  [0, 1.06, 0, 0, 1.3, 0, .155, .135, '#f2643d'], [-.05, .91, 0, .05, .91, 0, .155, .155, '#27408b'], [0, 1.4, 0, 0, 1.52, 0, .06, .06, '#c98a63'],
  [0, 1.7, .0, 0, 1.78, 0, .19, .2, '#c98a63'], [0, 1.84, -.05, 0, 1.9, -.02, .205, .17, '#33231e'], [.07, 1.95, .1, -.08, 1.94, .12, .08, .07, '#33231e'],
  [.17, 1.33, 0, .42, 1.12, 0, .075, .062, '#f2643d', 1], [.42, 1.12, 0, .62, .93, .02, .062, .055, '#f2643d', 1], [.65, .9, .02, .71, .84, .03, .055, .06, '#c98a63', 1],
  [.1, .84, 0, .125, .5, 0, .1, .08, '#27408b', 1], [.125, .5, 0, .135, .16, -.01, .08, .066, '#27408b', 1], [.135, .07, -.02, .15, .06, .13, .07, .065, '#fff6e6', 1],
  [.075, 1.72, .18, .075, 1.75, .18, .026, .026, '#1b1514', 1], [.2, 1.7, 0, .21, 1.72, 0, .045, .045, '#c98a63', 1], [0, 1.68, .2, 0, 1.68, .21, .025, .025, '#c98a63'],
];
const DOG = [
  [0, .72, -.38, 0, .75, .3, .175, .2, '#b8692e'], [0, .62, .3, 0, .72, .42, .15, .13, '#fff1d8'], [0, .85, .42, 0, 1.12, .58, .12, .11, '#b8692e'], [0, 1.2, .62, 0, 1.2, .68, .165, .15, '#b8692e'],
  [0, 1.14, .76, 0, 1.12, .93, .085, .065, '#fff1d8'], [0, 1.16, .985, 0, 1.16, .99, .035, .035, '#241a18'], [.13, 1.32, .58, .19, 1.13, .6, .05, .06, '#6d3a1a', 1], [.075, 1.25, .785, .075, 1.26, .785, .026, .026, '#241a18', 1],
  [.12, .62, .32, .13, .34, .32, .085, .06, '#b8692e', 1], [.13, .34, .32, .13, .08, .33, .056, .05, '#fff1d8', 1], [.13, .05, .35, .13, .05, .39, .056, .052, '#fff1d8', 1],
  [.12, .62, -.4, .13, .34, -.42, .105, .062, '#b8692e', 1], [.13, .34, -.42, .13, .08, -.4, .058, .05, '#fff1d8', 1], [.13, .05, -.38, .13, .05, -.34, .056, .052, '#fff1d8', 1],
  [0, .82, -.52, 0, 1.0, -.72, .055, .048, '#b8692e'], [0, 1.0, -.72, 0, 1.2, -.82, .048, .045, '#fff1d8'],
];
const CACTUS = [
  [0, .16, 0, 0, .34, 0, .2, .27, '#e0532f'], [0, .42, 0, 0, .43, 0, .275, .275, '#f4a340'], [0, .5, 0, 0, 1.4, 0, .19, .175, '#2f8f5b'],
  [.12, .85, 0, .38, .88, 0, .075, .08, '#2f8f5b'], [.38, .88, 0, .4, 1.15, 0, .08, .075, '#2f8f5b'], [-.12, 1.02, 0, -.34, 1.04, 0, .07, .07, '#2f8f5b'], [-.34, 1.04, 0, -.35, 1.22, 0, .07, .065, '#2f8f5b'],
  [0, 1.58, 0, 0, 1.6, 0, .06, .06, '#ff7fae'], [.07, 1.58, 0, .08, 1.59, 0, .045, .045, '#ff7fae', 1], [.065, 1.2, .165, .065, 1.22, .165, .024, .024, '#14281d', 1], [-.03, 1.12, .178, .03, 1.12, .178, .012, .012, '#14281d'],
];
export const SAMPLES = { kid: ['Kid', KID, .035], dog: ['Dog', DOG, .045], cactus: ['Cactus', CACTUS, .03] };

export function sculpt(key) {
  const [name, list, blend] = SAMPLES[key], prims = [];
  const eyes = [];
  for (const r of list) { const to = r[6] < .037 && r[6] === r[7] && Math.hypot(r[3] - r[0], r[4] - r[1]) < .03 ? eyes : prims; to.push(r); if (r[9]) to.push([-r[0], r[1], r[2], -r[3], r[4], r[5], r[6], r[7], r[8]]); }
  const box = new THREE.Box3();
  for (const r of prims) for (const i of [0, 3]) box.expandByPoint(new THREE.Vector3(r[i], r[i + 1], r[i + 2]).addScalar(r[i ? 7 : 6])).expandByPoint(new THREE.Vector3(r[i], r[i + 1], r[i + 2]).addScalar(-r[i ? 7 : 6]));
  box.expandByScalar(.05);
  const one = (r, x, y, z) => { const dx = r[3] - r[0], dy = r[4] - r[1], dz = r[5] - r[2], px = x - r[0], py = y - r[1], pz = z - r[2], t = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1))); return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - r[6] - (r[7] - r[6]) * t; };
  const field = (x, y, z) => { let d = 9; for (const r of prims) { const v = one(r, x, y, z); if (v > d + blend) continue; const h = Math.max(0, Math.min(1, .5 + .5 * (d - v) / blend)); d = d + (v - d) * h - blend * h * (1 - h); } return d; };
  // surface nets: one vertex per cell the surface crosses
  const S = .014, o = box.min, n = box.getSize(new THREE.Vector3()).divideScalar(S).ceil(), X = n.x + 1, Y = n.y + 1, Z = n.z + 1, F = new Float32Array(X * Y * Z), at = (x, y, z) => x + X * (y + Y * z);
  for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) F[at(x, y, z)] = field(o.x + x * S, o.y + y * S, o.z + z * S);
  const id = new Int32Array(X * Y * Z).fill(-1), pos = [], col = [], nor = [], idx = [], c = new THREE.Color(), cache = {}, g = new THREE.Vector3();
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i & 1, i >> 1 & 1, i >> 2]), edges = []; for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) edges.push([a, a | b]);
  for (let z = 0; z < Z - 1; z++) for (let y = 0; y < Y - 1; y++) for (let x = 0; x < X - 1; x++) {
    const v = corners.map(q => F[at(x + q[0], y + q[1], z + q[2])]); let k = 0, a = 0, b = 0, d = 0;
    for (const [i, j] of edges) if (v[i] < 0 !== v[j] < 0) { const t = v[i] / (v[i] - v[j]); a += corners[i][0] + (corners[j][0] - corners[i][0]) * t; b += corners[i][1] + (corners[j][1] - corners[i][1]) * t; d += corners[i][2] + (corners[j][2] - corners[i][2]) * t; k++; }
    if (!k) continue;
    const px = o.x + (x + a / k) * S, py = o.y + (y + b / k) * S, pz = o.z + (z + d / k) * S, h = .004;
    id[at(x, y, z)] = pos.length / 3; pos.push(px, py, pz);
    g.set(field(px + h, py, pz) - field(px - h, py, pz), field(px, py + h, pz) - field(px, py - h, pz), field(px, py, pz + h) - field(px, py, pz - h)).normalize(); nor.push(g.x, g.y, g.z);
    // blend colours over about one cell so the seams stay smooth
    const ws = prims.map(r => one(r, px, py, pz)), best = Math.min(...ws); let t = 0, R = 0, G = 0, B = 0;
    ws.forEach((w, i) => { const m = Math.exp((best - w) / .005), h = cache[prims[i][8]] ||= c.clone().set(prims[i][8]); t += m; R += h.r * m; G += h.g * m; B += h.b * m; });
    col.push(R / t, G / t, B / t);
  }
  const quad = (a, b, d, e, flip) => flip ? idx.push(a, d, b, a, e, d) : idx.push(a, b, d, a, d, e);
  for (let z = 1; z < Z - 1; z++) for (let y = 1; y < Y - 1; y++) for (let x = 1; x < X - 1; x++) {
    const s = F[at(x, y, z)] < 0;
    if (s !== F[at(x + 1, y, z)] < 0) quad(id[at(x, y - 1, z - 1)], id[at(x, y, z - 1)], id[at(x, y, z)], id[at(x, y - 1, z)], !s);
    if (s !== F[at(x, y + 1, z)] < 0) quad(id[at(x - 1, y, z - 1)], id[at(x - 1, y, z)], id[at(x, y, z)], id[at(x, y, z - 1)], !s);
    if (s !== F[at(x, y, z + 1)] < 0) quad(id[at(x - 1, y - 1, z)], id[at(x, y - 1, z)], id[at(x, y, z)], id[at(x - 1, y, z)], !s);
  }
  for (const r of eyes) { // small round details are added as clean spheres
    const ball = new THREE.SphereGeometry(r[6], 20, 14).scale(1, 1.15, .8).translate(r[0], r[1], r[2]), base = pos.length / 3; c.set(r[8]);
    pos.push(...ball.attributes.position.array); nor.push(...ball.attributes.normal.array); for (let i = 0; i < ball.attributes.position.count; i++) col.push(c.r, c.g, c.b); idx.push(...Array.from(ball.index.array, i => i + base));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75 })); mesh.name = name;
  const group = new THREE.Group(); group.add(mesh); return group;
}
