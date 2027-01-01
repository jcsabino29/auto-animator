import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LAYOUT, bake, transform, normalise, voxelise, guessType, facing, findJoints, skinWeights, buildRig, describeRig, mapSkeleton } from './rig.js';
import { MOTIONS, setOrder, applyMotion, bakeClip, resetRig } from './motions.js';
import { SAMPLES, sculpt } from './samples.js';
import { readFiles } from './load.js';

setOrder(LAYOUT);
const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const TYPE = { biped: 'Two legs', quad: 'Four legs', prop: 'Object' };

/* ---------- stage ---------- */
const canvas = $('view'), stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, .02, 60), orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * .56; orbit.minDistance = .6; orbit.maxDistance = 14;
const sky = new THREE.HemisphereLight('#fff', '#d8b48c', 2.1), sun = new THREE.DirectionalLight('#fff', 2.6);
sun.position.set(2.2, 4.5, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.normalBias = .006;
Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -2.2, near: .5, far: 12 });
scene.add(sky, sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: .3, depthWrite: false })); floor.receiveShadow = true;
const CELL = .5, tile = document.createElement('canvas'); tile.width = tile.height = 128;
const lines = new THREE.CanvasTexture(tile); lines.wrapS = lines.wrapT = THREE.RepeatWrapping; lines.repeat.set(40 / CELL, 40 / CELL); lines.anisotropy = 8; lines.colorSpace = THREE.SRGBColorSpace;
const grid = new THREE.Mesh(floor.geometry, new THREE.MeshBasicMaterial({ map: lines, depthWrite: false, toneMapped: false })); grid.position.y = -.002; grid.renderOrder = -1; scene.add(grid);
function paint() {
  const bg = new THREE.Color(css('--stage')); scene.background = bg; scene.fog = new THREE.Fog(bg, 6, 13);
  const c = tile.getContext('2d'); c.fillStyle = css('--stage'); c.fillRect(0, 0, 128, 128); c.fillStyle = css('--line'); c.fillRect(0, 0, 128, 4); c.fillRect(0, 0, 4, 128); lines.needsUpdate = true;
  boneMat.color.set(css('--pencil')); dotMat.color.set(css('--paper')); ringMat.color.set(css('--pencil'));
}
const boneMat = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: .92, fog: false }), dotMat = boneMat.clone(), ringMat = boneMat.clone();
dotMat.opacity = ringMat.opacity = 1;
scene.add(floor); paint();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint);
const themeWatch = new MutationObserver(paint); themeWatch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
function resize() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
const stageSize = new ResizeObserver(resize); stageSize.observe(stage); resize();
function frameView() {
  const box = new THREE.Box3().setFromObject(S.root), s = box.getSize(V()), c = box.getCenter(V());
  const need = Math.max(Math.max(s.x, s.z * .8) * 1.25 / camera.aspect, s.y * 1.55), d = need * (S.rig?.type === 'prop' ? 1.35 : 1) / 2 / Math.tan(camera.fov * Math.PI / 360) + .3;
  orbit.target.set(0, s.y * (S.rig?.type === 'prop' ? .66 : .5), c.z); camera.position.copy(orbit.target).add(V(.62, .2, 1).normalize().multiplyScalar(d)); orbit.update();
}

/* ---------- state ---------- */
const S = { src: null, mode: 'built', type: 'biped', parts: null, vx: null, J: null, rig: null, root: null, mixer: null, action: null, clip: null, motion: 'Walk', file: null, playing: !matchMedia('(prefers-reduced-motion: reduce)').matches, fixing: false, undo: [] };
const opts = () => ({ speed: +$('speed').value, amount: +$('amount').value, spread: +$('spread').value });
const wait = () => new Promise(r => setTimeout(r, 30));
let job = 0;
const say = (text, bad) => { const n = $('status'); n.textContent = text || ''; n.hidden = !text; n.classList.toggle('bad', !!bad); };

function restorePose(src) { for (const [o, p, q, s] of src.pose) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); if (o.morphTargetInfluences) o.morphTargetInfluences.fill(0); } }
async function open(src, type) {
  const id = ++job; S.undo = [];
  src.pose = []; src.root.traverse(o => src.pose.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
  src.map = mapSkeleton(src.root);
  src.home = src.root.matrix.clone();
  say('Measuring the shape'); await wait();
  try {
    S.src = src; S.mode = src.map ? 'file' : 'built'; S.file = null;
    if (src.map) { S.type = 'biped'; useFileRig(); } else await analyse(type);
    if (id !== job) return;
    $('name').textContent = src.name; frameView(); say('');
  } catch (e) { console.error(e); if (id === job) say('This model could not be rigged: ' + e.message, true); }
}
async function analyse(type) {
  restorePose(S.src);
  if (S.root) { scene.remove(S.root); S.root.remove(S.src.root); }
  S.src.root.position.set(0, 0, 0); S.src.root.rotation.set(0, 0, 0); S.src.root.scale.setScalar(1);
  S.parts = bake(S.src.root); normalise(S.parts);
  S.vx = voxelise(S.parts); S.type = type || guessType(S.vx);
  const turn = facing(S.vx, S.type);
  if (turn) { transform(S.parts, new THREE.Matrix4().makeRotationY(turn)); normalise(S.parts); S.vx = voxelise(S.parts); }
  await locate();
}
async function locate() { say('Finding the joints'); await wait(); const f = findJoints(S.vx, S.type); S.J = f.J; S.cx = f.cx; S.spread = f.spread; S.armsOff = !!f.fused; await skin(); }
async function skin() {
  say('Attaching the skin'); await wait();
  // arms fused to the body move with it until someone shows us where they are
  const J = S.armsOff ? Object.fromEntries(Object.entries(S.J).filter(([n]) => !/^(arm|fore|hand|tip)/.test(n))) : S.J;
  const w = skinWeights(S.vx, S.type, J, S.parts, S.type === 'biped' ? Math.abs(S.J.armL.x - S.J.armR.x) * .3 : 0);
  S.rig = buildRig(S.type, J, S.parts, w); S.rig.spread = S.spread; S.rig.height = S.vx.box.max.y;
  mount(S.rig.root); say('');
}
function useFileRig() {
  restorePose(S.src); S.armsOff = false; S.J = null; S.vx = null; S.parts = null;
  const wrap = new THREE.Group(); wrap.name = 'Model'; wrap.add(S.src.root); wrap.updateMatrixWorld(true);
  const m = S.src.map, at = b => b.getWorldPosition(V());
  if (m) { const x = at(m.legL).sub(at(m.legR)); wrap.rotation.y = Math.atan2(x.z, x.x); }
  wrap.updateMatrixWorld(true);
  const box = () => { const b = new THREE.Box3(); wrap.updateMatrixWorld(true); wrap.traverse(o => { if (o.isMesh) { if (o.isSkinnedMesh) { o.computeBoundingBox(); b.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); } else b.expandByObject(o); o.castShadow = true; o.frustumCulled = false; } }); return b; };
  let b = box(), d = b.getSize(V()); wrap.scale.setScalar(1.7 / Math.max(d.x, d.y, d.z)); b = box(); const c = b.getCenter(V()); wrap.position.set(-c.x, -b.min.y, -c.z); wrap.updateMatrixWorld(true);
  S.rig = m ? describeRig('biped', m, wrap, { spread: .12 }) : null;
  mount(wrap);
}
function mount(root) {
  if (S.root && S.root !== root) scene.remove(S.root);
  S.mixer?.stopAllAction(); S.root = root; scene.add(root); S.mixer = new THREE.AnimationMixer(root); S.action = null;
  const names = S.rig ? MOTIONS[S.rig.type].map(m => m[0]) : [], clips = S.mode === 'file' ? S.src.clips : [];
  if (S.file !== null && !clips[S.file]) S.file = null;
  if (!names.length) S.file ??= 0; else if (!names.includes(S.motion)) S.motion = names.includes('Walk') ? 'Walk' : names[0];
  drawBones(); listMotions(); play(); sync();
}

/* ---------- playing ---------- */
const recipe = () => MOTIONS[S.rig.type].find(m => m[0] === S.motion);
function play(fade) {
  const old = S.action, phase = old && !fade ? old.time / S.clip.duration : 0;
  if (S.file !== null) S.clip = S.src.clips[S.file]; else { S.clip = bakeClip(S.rig, recipe(), opts()); }
  const blend = fade && old && S.playing; // blend from the last motion only while playing
  const oldTime = old?.time || 0; S.mixer.stopAllAction();
  S.action = S.mixer.clipAction(S.clip); S.action.reset().setEffectiveWeight(1).play(); S.action.time = phase * S.clip.duration % S.clip.duration;
  if (blend && old !== S.action) { old.reset().play(); old.time = oldTime; S.action.crossFadeFrom(old, .25); }
  S.fade = blend ? old : null;
  S.mixer.update(0); $('scrub').max = Math.max(1, Math.round(S.clip.duration * 30));
}
const settle = () => { if (S.fade && S.fade !== S.action) { S.fade.stop(); S.action.stopFading().setEffectiveWeight(1); } S.fade = null; };
let queued = 0;
const rebake = () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { if (S.rig && S.file === null && !S.fixing) play(); }); };
const clock = new THREE.Clock();
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), .1);
  if (S.action && S.playing && !S.fixing) { S.mixer.update(dt); if (S.file === null) grid.position.z = (grid.position.z - (S.clip.userData?.travel || 0) * dt) % CELL; }
  if (S.action) { const f = Math.floor(S.action.time * 30 + .01); if (document.activeElement !== $('scrub') || S.playing) $('scrub').value = f; $('frame').textContent = f + ' / ' + $('scrub').max; }
  poseBones(); orbit.update(); renderer.render(scene, camera);
}

/* ---------- skeleton overlay and joint fixing ---------- */
const overlay = new THREE.Group(); overlay.visible = false; scene.add(overlay);
const boneGeo = new THREE.OctahedronGeometry(1, 0); { const a = boneGeo.attributes.position; for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) > .5 ? 1 : a.getY(i) < -.5 ? 0 : .16); }
const dotGeo = new THREE.SphereGeometry(1, 16, 12);
let sticks = [], dots = [];
function drawBones() {
  overlay.clear(); sticks = []; dots = []; if (!S.rig) return;
  const rows = S.fixing ? LAYOUT[S.type].filter(r => S.J[r[0]]) : S.rig.order, known = S.fixing ? S.J : S.rig.J;
  for (const [n, , tail] of rows) {
    if (S.rig.bones[tail] || known?.[tail]) { const m = new THREE.Mesh(boneGeo, boneMat); m.renderOrder = 5; overlay.add(m); sticks.push([m, n, tail]); }
    const r = new THREE.Mesh(dotGeo, ringMat), d = new THREE.Mesh(dotGeo, dotMat); r.renderOrder = 6; d.renderOrder = 7; r.userData.joint = n; overlay.add(r, d); dots.push([r, d, n]);
  }
}
const A = V(), B = V(), UP = V(0, 1, 0);
function endOf(rig, n, tail, out) { if (rig.bones[tail]) return rig.bones[tail].getWorldPosition(out); return rig.bones[n].localToWorld(out.copy(rig.J[tail]).sub(rig.J[n])); }
function poseBones() {
  if (!overlay.visible || !S.rig) return;
  for (const [m, n, tail] of sticks) { if (S.fixing) { A.copy(S.J[n]); B.copy(S.J[tail]); } else { S.rig.bones[n].getWorldPosition(A); endOf(S.rig, n, tail, B); } const l = A.distanceTo(B) || 1e-4; m.position.copy(A); m.quaternion.setFromUnitVectors(UP, B.sub(A).normalize()); m.scale.set(Math.min(l * .13, .03), l, Math.min(l * .13, .03)); }
  const k = S.fixing ? .0075 * camera.position.distanceTo(orbit.target) : .011;
  for (const [r, d, n] of dots) { if (S.fixing) A.copy(S.J[n]); else S.rig.bones[n].getWorldPosition(A); r.position.copy(A); d.position.copy(A); r.scale.setScalar(k * (S.hot === n ? 1.9 : 1.35)); d.scale.setScalar(k * (S.hot === n ? 1.3 : .85)); }
}
const LABEL = { hips: 'Hips', spine: 'Spine', chest: 'Chest', neck: 'Neck', head: 'Head', arm: 'Shoulder', fore: 'Elbow', hand: 'Wrist', leg: 'Hip', shin: 'Knee', foot: 'Ankle', tail: 'Tail', b: 'Bend' };
const label = n => { const k = LABEL[n] ? n : n.replace(/(F|H)?(L|R|\d)$/, ''), q = n.slice(k.length); return ({ L: 'Left ', R: 'Right ', FL: 'Front left ', FR: 'Front right ', HL: 'Hind left ', HR: 'Hind right ' }[q] || '') + (/[LR]$/.test(q) ? LABEL[k].toLowerCase() : LABEL[k]) + (/\d/.test(q) ? ' ' + q : ''); };
const ray = new THREE.Raycaster(), plane = new THREE.Plane(), ptr = new THREE.Vector2();
const aim = e => { const r = canvas.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(ptr, camera); };
function pick(e) { // nearest joint within a finger's width
  const r = canvas.getBoundingClientRect(); let best = null, bd = e.pointerType === 'touch' ? 30 : 16;
  for (const [, , n] of dots) { A.copy(S.J[n]).project(camera); const d = Math.hypot((A.x + 1) / 2 * r.width + r.left - e.clientX, (1 - A.y) / 2 * r.height + r.top - e.clientY); if (d < bd) { bd = d; best = n; } }
  return best;
}
let drag = null;
canvas.addEventListener('pointerdown', e => {
  if (!S.fixing) return; const n = pick(e); if (!n) return;
  drag = n; S.hot = n; S.undo.push(copy(S.J)); orbit.enabled = false; canvas.setPointerCapture(e.pointerId);
  plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(V()), S.J[n]); $('undo').disabled = false;
}, true);
canvas.addEventListener('pointermove', e => {
  if (!S.fixing) return;
  if (!drag) { S.hot = pick(e); canvas.style.cursor = S.hot ? 'grab' : ''; $('tip').textContent = S.hot ? label(S.hot) : 'Drag a joint to where the body really bends.'; return; }
  aim(e); if (!ray.ray.intersectPlane(plane, A)) return;
  S.J[drag].copy(A);
  if ($('mirror').checked && /[LR]$/.test(drag)) { const o = drag.slice(0, -1) + (drag.endsWith('L') ? 'R' : 'L'); S.J[o]?.set(2 * S.cx - A.x, A.y, A.z); }
});
const drop = () => { drag = null; orbit.enabled = true; };
canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
const copy = J => Object.fromEntries(Object.entries(J).map(([n, v]) => [n, v.clone()]));
async function fix(on) {
  if (on === S.fixing) return;
  if (on) { S.mixer.stopAllAction(); resetRig(S.rig); S.bonesWere = overlay.visible; overlay.visible = true; S.undo = []; S.fixing = true; ghost(true); drawBones(); }
  else { S.fixing = false; S.hot = null; overlay.visible = S.bonesWere; ghost(false); canvas.style.cursor = ''; if (S.undo.length) { S.armsOff = false; await skin(); } else { drawBones(); play(); } }
  sync();
}
function ghost(on) { for (const m of new Set(S.parts.flatMap(p => p.material))) { if (on) { m.userData.was = [m.transparent, m.opacity]; m.transparent = true; m.opacity = .55; } else if (m.userData.was) { [m.transparent, m.opacity] = m.userData.was; delete m.userData.was; } m.needsUpdate = true; } }

/* ---------- panel ---------- */
const seg = (box, items, now, act) => { box.replaceChildren(...items.map(([id, text]) => { const b = document.createElement('button'); b.textContent = text; b.setAttribute('aria-pressed', id === now); b.onclick = () => id !== now && act(id); return b; })); };
function sync() {
  const built = S.mode === 'built';
  seg($('types'), Object.entries(TYPE), built ? S.type : 'biped', async t => { if (S.fixing) await fix(false); S.type = t; const id = ++job; await guard(() => locate()); if (id === job) frameView(); });
  $('typeBox').hidden = !built; $('turnBox').hidden = !built;
  $('rigBox').hidden = !(S.src?.map || S.src?.clips.length);
  seg($('rigs'), [['file', 'From the file'], ['built', 'Build a new one']], S.mode, async m => { if (S.fixing) await fix(false); S.mode = m; S.file = null; await guard(async () => { if (m === 'file') useFileRig(); else await analyse(); }); frameView(); });
  $('fix').hidden = !built; $('fixbar').hidden = !S.fixing; $('fix').setAttribute('aria-pressed', S.fixing); $('bones').setAttribute('aria-pressed', overlay.visible); $('bones').hidden = S.fixing || !S.rig;
  $('fused').hidden = !S.armsOff || S.fixing; $('spreadBox').hidden = S.rig?.type !== 'biped' || S.armsOff; $('tune').hidden = !S.rig || S.file !== null; $('undo').disabled = !S.undo.length;
  $('play').textContent = S.playing ? 'Pause' : 'Play'; $('play').disabled = S.fixing;
  $('saveAll').hidden = !S.rig;
  document.querySelectorAll('#motions button').forEach(b => b.setAttribute('aria-pressed', b.dataset.clip ? +b.dataset.clip === S.file : S.file === null && b.dataset.m === S.motion));
  document.querySelectorAll('#samples button').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === S.src?.sample));
}
const guard = async f => { try { await f(); say(''); } catch (e) { console.error(e); say('That did not work: ' + e.message, true); } };

// Motion pictures: the real motion, posed on a stick figure.
const puppet = (() => {
  const v = (x, y, z = 0) => V(x, y, z), side = o => Object.fromEntries(Object.entries(o).flatMap(([n, [x, y, z = 0]]) => [[n + 'L', v(x, y, z)], [n + 'R', v(-x, y, z)]]));
  const J = {
    biped: { hips: v(0, .95), spine: v(0, 1.08), chest: v(0, 1.25), neck: v(0, 1.48), head: v(0, 1.55), headTop: v(0, 1.78), ...side({ arm: [.17, 1.42], fore: [.17, 1.14], hand: [.17, .88], tip: [.17, .8], leg: [.09, .92], shin: [.1, .5, .02], foot: [.1, .08], toe: [.1, .03, .16] }) },
    quad: { hips: v(0, .85, -.45), spine: v(0, .87, 0), chest: v(0, .87, .38), neck: v(0, .93, .5), head: v(0, 1.22, .7), headTop: v(0, 1.14, .98), tail1: v(0, .88, -.55), tail2: v(0, .8, -.72), tail3: v(0, .7, -.84), tailTip: v(0, .56, -.92), ...side({ legF: [.13, .72, .42], shinF: [.13, .4, .43], footF: [.13, .08, .42], toeF: [.13, .03, .5], legH: [.13, .75, -.45], shinH: [.13, .42, -.5], footH: [.13, .08, -.47], toeH: [.13, .03, -.39] }) },
    prop: { b0: v(0, 0), b1: v(0, .24), b2: v(0, .48), b3: v(0, .72), b4: v(0, .96), top: v(0, 1.2) },
  };
  const rigs = {};
  return (type, m) => {
    const rig = rigs[type] ||= Object.assign(buildRig(type, J[type], [], []), { height: 1.2, spread: .1 });
    applyMotion(rig, m[3], m[2], 1);
    const yaw = type === 'quad' ? 1.15 : .75, c = Math.cos(yaw), s = Math.sin(yaw), P = p => [(p.x * c + p.z * s), -p.y + (-p.x * s + p.z * c) * -.12 * -1];
    const segs = rig.order.map(([n, , t]) => { const a = rig.bones[n].getWorldPosition(V()), b = rig.bones[t] ? rig.bones[t].getWorldPosition(V()) : rig.bones[n].localToWorld(J[type][t].clone().sub(J[type][n])); return [n, P(a), P(b)]; });
    const far = n => /R$/.test(n), line = ([n, a, b]) => `<path class="${far(n) ? 'far' : ''}" d="M${a.map(x => x.toFixed(3))}L${b.map(x => x.toFixed(3))}"/>`;
    const head = segs.find(x => x[0] === 'head'), ball = head ? `<circle cx="${((head[1][0] + head[2][0]) / 2).toFixed(3)}" cy="${((head[1][1] + head[2][1]) / 2).toFixed(3)}" r="${type === 'quad' ? .1 : .13}"/>` : '';
    const body = type === 'prop' ? segs.map(([, a, b], i) => `<path style="stroke-width:${.44 - i * .05}" d="M${a.map(x => x.toFixed(3))}L${b.map(x => x.toFixed(3))}"/>`).join('') : [...segs].sort((a, b) => far(b[0]) - far(a[0])).map(line).join('') + ball;
    return `<svg viewBox="${type === 'quad' ? '-1.15 -1.75 2.3 1.9' : type === 'prop' ? '-1.05 -1.75 2.1 1.95' : '-1.12 -2.2 2.24 2.35'}" aria-hidden="true"><path class="ground" d="M-.8 .05H.8"/>${body}</svg>`;
  };
})();
const pics = {};
function listMotions() {
  const out = [];
  if (S.rig) for (const m of MOTIONS[S.rig.type]) { const b = document.createElement('button'); b.dataset.m = m[0]; b.innerHTML = pics[S.rig.type + m[0]] ||= puppet(S.rig.type, m); b.append(m[0]); b.onclick = () => { if (S.fixing) return; S.file = null; S.motion = m[0]; play(true); sync(); }; out.push(b); }
  $('motions').replaceChildren(...out);
  const clips = S.mode === 'file' ? S.src.clips : [];
  $('fileClips').hidden = !clips.length;
  $('clips').replaceChildren(...clips.map((c, i) => { const b = document.createElement('button'); b.textContent = c.name || 'Clip ' + (i + 1); b.dataset.clip = i; b.onclick = () => { S.file = i; if (S.rig) resetRig(S.rig); play(); sync(); clipState(); }; return b; }));
  clipState();
}
const clipState = () => document.querySelectorAll('#clips button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.clip === S.file));

/* ---------- saving ---------- */
let saver; const hosted = !!window.claude?.use;
const getSaver = () => saver ||= hosted ? window.claude.use('downloads') : Promise.resolve(null);
if (hosted) getSaver();
async function save(filename, blob) {
  const d = await getSaver();
  if (d) { try { await d.save({ filename, data: blob }); return say(''); } catch (e) { return say(e.code === 'declined' ? 'Not saved.' : 'Could not save: ' + (e.message || e.code), e.code !== 'declined'); } }
  if (hosted) return say('Saving is not available in this view. Open the page on claude.ai, signed in.', true);
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); say('');
}
const slug = t => t.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'model';
export async function makeGLB(all) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const clips = all && S.rig ? [...MOTIONS[S.rig.type].map(m => bakeClip(S.rig, m, opts())), ...(S.mode === 'file' ? S.src.clips : [])] : [S.clip];
  const was = S.action.time; S.mixer.stopAllAction(); if (S.rig) resetRig(S.rig); else restorePose(S.src);
  try { return await new GLTFExporter().parseAsync(S.root, { binary: true, animations: clips }); }
  finally { S.action.reset().play(); S.action.time = was; S.mixer.update(0); }
}
async function saveModel(all) {
  if (S.fixing) await fix(false);
  say('Writing the file'); await wait();
  await guard(async () => {
    const buf = await makeGLB(all), name = slug(S.src.name) + '-' + (all ? 'all-motions' : slug(S.clip.name));
    if (!hosted) return save(name + '.glb', new Blob([buf], { type: 'model/gltf-binary' }));
    const { zipSync } = await import('three/addons/libs/fflate.module.js'); // claude.ai saves .zip but not .glb
    await save(name + '.zip', new Blob([zipSync({ [name + '.glb']: new Uint8Array(buf) }, { level: 1 })]));
  });
}
async function saveVideo() {
  if (S.fixing) await fix(false);
  const type = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported(t));
  if (!type) return say('This browser cannot record video.', true);
  const loops = Math.max(1, Math.ceil(3 / S.clip.duration)), bits = [], rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 8e6 });
  rec.ondataavailable = e => bits.push(e.data); S.playing = true; S.action.time = 0; sync(); $('video').disabled = true; say('Recording ' + (loops * S.clip.duration).toFixed(1) + ' seconds');
  const end = new Promise(r => { rec.onstop = r; }); rec.start(); setTimeout(() => rec.stop(), loops * S.clip.duration * 1000); await end; $('video').disabled = false;
  await save(slug(S.src.name) + '-' + slug(S.clip.name) + (type.includes('mp4') ? '.mp4' : '.webm'), new Blob(bits, { type }));
}

/* ---------- wiring ---------- */
async function take(files) { if (!files.length) return; if (S.fixing) await fix(false); say('Reading the file'); await wait(); try { await open(await readFiles(files)); } catch (e) { console.error(e); say(e.message || 'This file could not be read.', true); } }
async function sample(key) { if (S.fixing) await fix(false); say('Sculpting the sample'); await wait(); await open({ root: sculpt(key), clips: [], name: SAMPLES[key][0], sample: key }); }
$('samples').replaceChildren(...Object.entries(SAMPLES).map(([k, [n]]) => { const b = document.createElement('button'); b.textContent = n; b.dataset.s = k; b.onclick = () => sample(k); return b; }));
$('pick').onclick = () => $('file').click(); $('file').onchange = e => { take([...e.target.files]); e.target.value = ''; };
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('over'); });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('over'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; document.body.classList.remove('over'); take([...e.dataTransfer.files]); });
for (const id of ['speed', 'amount', 'spread']) $(id).oninput = () => { show(id); rebake(); };
const show = id => { const v = +$(id).value; $(id + 'Out').textContent = id === 'spread' ? Math.round(v * 57.3) + '°' : Math.round(v * 100) + '%'; };
$('resetTune').onclick = () => { $('speed').value = $('amount').value = 1; $('spread').value = 0; ['speed', 'amount', 'spread'].forEach(show); rebake(); };
$('play').onclick = () => { S.playing = !S.playing; settle(); sync(); };
$('scrub').oninput = e => { if (!S.action || S.fixing) return; S.playing = false; settle(); S.action.time = Math.min(e.target.value / 30, S.clip.duration - 1e-3); S.mixer.update(0); sync(); };
$('bones').onclick = () => { overlay.visible = !overlay.visible; sync(); };
$('fix').onclick = () => guard(() => fix(!S.fixing)); $('done').onclick = () => guard(() => fix(false));
$('undo').onclick = () => { const J = S.undo.pop(); if (J) S.J = J; if (!S.undo.length) S.undo = []; sync(); };
$('refind').onclick = () => { S.undo.push(copy(S.J)); S.J = findJoints(S.vx, S.type).J; sync(); };
const turn = m => async () => { if (S.fixing) await fix(false); await guard(async () => { transform(S.parts, m); normalise(S.parts); S.vx = voxelise(S.parts); await locate(); }); frameView(); };
$('turn').onclick = turn(new THREE.Matrix4().makeRotationY(Math.PI / 2)); $('tipUp').onclick = turn(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
$('save').onclick = () => saveModel(false); $('saveAll').onclick = () => saveModel(true); $('video').onclick = () => guard(saveVideo); $('reframe').onclick = frameView;
addEventListener('keydown', e => { if (e.code === 'Space' && !/BUTTON|INPUT/.test(e.target.tagName)) { e.preventDefault(); $('play').click(); } });
window.lab = { camera, S, take, makeGLB, sample, THREE };
document.body.classList.add('ready'); tick(); sample('kid');
