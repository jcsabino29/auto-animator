// Solid voxel model of a mesh, plus distances measured through its inside.
// Those distances are what keep an arm from sticking to the torso beside it.
import * as THREE from 'three';

export const FAR = 1e9;

export class Voxels {
  // positions: Float32Array of triangle corners, 9 numbers per triangle
  constructor(positions, cells = 84) {
    const box = new THREE.Box3().setFromArray(positions);
    const size = box.getSize(new THREE.Vector3());
    const s = this.s = Math.max(size.x, size.y, size.z) / cells;
    const pad = 4;
    this.box = box;
    this.o = box.min.clone().addScalar(-pad * s);
    this.nx = Math.ceil(size.x / s) + pad * 2 + 1;
    this.ny = Math.ceil(size.y / s) + pad * 2 + 1;
    this.nz = Math.ceil(size.z / s) + pad * 2 + 1;
    this.n = this.nx * this.ny * this.nz;
    this.solid = new Uint8Array(this.n);
    this.moves = [];
    for (let z = -1; z < 2; z++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) {
      const k = Math.abs(x) + Math.abs(y) + Math.abs(z);
      if (k) this.moves.push([this.at(x, y, z), [0, 10, 14, 17][k]]);
    }
    this.rasterise(positions);
    this.fill();
    this.join();
    this.list = [];
    for (let i = 0; i < this.n; i++) if (this.solid[i]) this.list.push(i);
  }
  at(x, y, z) { return x + this.nx * (y + this.ny * z); }
  index(p) {
    const c = (v, n) => Math.max(1, Math.min(n - 2, Math.floor(v)));
    return this.at(c((p.x - this.o.x) / this.s, this.nx), c((p.y - this.o.y) / this.s, this.ny), c((p.z - this.o.z) / this.s, this.nz));
  }
  pos(i, out = new THREE.Vector3()) {
    const x = i % this.nx, y = Math.floor(i / this.nx) % this.ny, z = Math.floor(i / (this.nx * this.ny));
    return out.set(this.o.x + (x + .5) * this.s, this.o.y + (y + .5) * this.s, this.o.z + (z + .5) * this.s);
  }
  rasterise(p) {
    const { s, o, nx, ny, solid } = this, step = s * .6;
    for (let t = 0; t < p.length; t += 9) {
      const ax = p[t], ay = p[t + 1], az = p[t + 2];
      const ux = p[t + 3] - ax, uy = p[t + 4] - ay, uz = p[t + 5] - az;
      const vx = p[t + 6] - ax, vy = p[t + 7] - ay, vz = p[t + 8] - az;
      const len = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
      if (!(len < 1e6)) continue;
      const n = Math.max(1, Math.ceil(len / step));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const a = i / n, b = j / n;
        const x = Math.floor((ax + ux * a + vx * b - o.x) / s);
        const y = Math.floor((ay + uy * a + vy * b - o.y) / s);
        const z = Math.floor((az + uz * a + vz * b - o.z) / s);
        solid[x + nx * (y + ny * z)] = 1;
      }
    }
  }
  // Everything the outside air cannot reach is inside.
  fill() {
    const { nx, ny, nz, n, solid } = this, air = new Uint8Array(n), stack = [0];
    air[0] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
      const go = j => { if (!air[j] && !solid[j]) { air[j] = 1; stack.push(j); } };
      if (x) go(i - 1); if (x < nx - 1) go(i + 1);
      if (y) go(i - nx); if (y < ny - 1) go(i + nx);
      if (z) go(i - nx * ny); if (z < nz - 1) go(i + nx * ny);
    }
    for (let i = 0; i < n; i++) if (!air[i]) solid[i] = 1;
  }
  // Models built from separate parts: grow the parts a little until they touch.
  join() {
    for (let round = 0; round < 3; round++) {
      let total = 0, best = 0;
      const seen = new Uint8Array(this.n);
      for (let i = 0; i < this.n; i++) if (this.solid[i] && !seen[i]) {
        let c = 0; const st = [i]; seen[i] = 1;
        while (st.length) { const a = st.pop(); c++; for (const [m] of this.moves) if (this.solid[a + m] && !seen[a + m]) { seen[a + m] = 1; st.push(a + m); } }
        total += c; best = Math.max(best, c);
      }
      if (best > total * .97) return;
      const old = this.solid.slice(), { nx, ny, nz } = this;
      for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
        const i = this.at(x, y, z);
        if (!old[i] && (old[i - 1] || old[i + 1] || old[i - nx] || old[i + nx] || old[i - nx * ny] || old[i + nx * ny])
          && x > 1 && y > 1 && z > 1 && x < nx - 2 && y < ny - 2 && z < nz - 2) this.solid[i] = 1;
      }
    }
  }
  nearestSolid(p, reach = 6) {
    const c = this.index(p);
    if (this.solid[c]) return c;
    const x = c % this.nx, y = Math.floor(c / this.nx) % this.ny, z = Math.floor(c / (this.nx * this.ny));
    let best = -1, bd = FAR;
    for (let k = -reach; k <= reach; k++) for (let j = -reach; j <= reach; j++) for (let i = -reach; i <= reach; i++) {
      const X = x + i, Y = y + j, Z = z + k, d = i * i + j * j + k * k;
      if (d < bd && X > 0 && Y > 0 && Z > 0 && X < this.nx && Y < this.ny && Z < this.nz && this.solid[this.at(X, Y, Z)]) { bd = d; best = this.at(X, Y, Z); }
    }
    return best;
  }
  // Shortest distance through solid voxels from the seeds, in world units.
  distance(seeds) {
    const d = new Int32Array(this.n).fill(FAR), buckets = [];
    const put = (i, v) => { (buckets[v] ||= []).push(i); };
    for (const i of seeds) if (i >= 0 && this.solid[i]) { d[i] = 0; put(i, 0); }
    for (let v = 0; v < buckets.length; v++) {
      const b = buckets[v];
      if (!b) continue;
      for (let q = 0; q < b.length; q++) {
        const i = b[q];
        if (d[i] !== v) continue;
        for (const [m, c] of this.moves) { const j = i + m; if (this.solid[j] && v + c < d[j]) { d[j] = v + c; put(j, v + c); } }
      }
      buckets[v] = undefined;
    }
    const out = new Float32Array(this.n), k = this.s / 10;
    for (let i = 0; i < this.n; i++) out[i] = d[i] === FAR ? FAR : d[i] * k;
    return out;
  }
  line(a, b) {
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / (this.s * .7))), out = new Set(), p = new THREE.Vector3();
    for (let i = 0; i <= n; i++) { const v = this.nearestSolid(p.lerpVectors(a, b, i / n), 2); if (v >= 0) out.add(v); }
    return out;
  }
  // Centre and size of each band of equal distance: walks up a limb from its tip.
  bands(dist, step, max, keep) {
    const n = Math.ceil(max / step), out = Array.from({ length: n }, () => ({ c: new THREE.Vector3(), n: 0 })), p = new THREE.Vector3();
    for (const i of this.list) if (dist[i] < max && (!keep || keep(this.pos(i, p)))) { const b = out[Math.floor(dist[i] / step)]; b.c.add(this.pos(i, p)); b.n++; }
    for (const b of out) if (b.n) b.c.divideScalar(b.n);
    return out;
  }
}
