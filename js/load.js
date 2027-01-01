// Reads dropped or picked files into one Object3D. Nothing leaves the browser.
import * as THREE from 'three';

const KINDS = ['glb', 'gltf', 'fbx', 'obj', 'stl', 'ply', 'dae'];
const ext = n => n.split('.').pop().toLowerCase(), base = n => decodeURIComponent(n).split(/[\\/]/).pop().toLowerCase();
const addon = p => import('three/addons/loaders/' + p + '.js');

export async function readFiles(list) {
  let files = [...list];
  for (const f of files.filter(f => ext(f.name) === 'zip')) {
    const { unzipSync } = await import('three/addons/libs/fflate.module.js');
    const z = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: e => !e.name.endsWith('/') && !e.name.includes('__MACOSX') });
    files.push(...Object.entries(z).map(([n, d]) => new File([d], n.split('/').pop())));
  }
  const main = KINDS.map(k => files.find(f => ext(f.name) === k)).find(Boolean);
  if (!main) throw new Error(files.some(f => /^(blend|max|ma|mb|c4d|skp|usdz?)$/.test(ext(f.name))) ? 'That format can only be read by its own program. Export it as GLB or FBX and open that.' : 'No 3D model in there. Open a GLB, glTF, FBX, OBJ, STL, PLY, DAE, or a ZIP holding one.');
  const kind = ext(main.name), manager = new THREE.LoadingManager(), urls = [];
  const find = u => files.find(f => base(f.name) === base(u));
  manager.setURLModifier(u => { if (/^(blob|data):/.test(u)) return u; const f = find(u); if (!f) return u; const b = URL.createObjectURL(f); urls.push(b); return b; });
  // textures arrive after the mesh; wait for them so the first frame is complete
  let busy = false; const done = new Promise(r => { manager.onStart = () => { busy = true; }; manager.onLoad = r; });
  let object, clips = [];
  if (kind === 'glb' || kind === 'gltf') {
    const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([addon('GLTFLoader'), addon('DRACOLoader'), import('three/addons/libs/meshopt_decoder.module.js')]);
    const draco = new DRACOLoader().setDecoderPath(new URL('../vendor/', import.meta.url).href).setDecoderConfig({ type: 'js' });
    const loader = new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
    loader.register(parser => {
      parser.textureLoader = new THREE.TextureLoader(manager); // plain <img>, which stricter pages allow
      return { name: 'local-buffers', loadBuffer(i) {
        const d = parser.json.buffers[i]; if (!d.uri) return null;
        if (d.uri.startsWith('data:')) return Promise.resolve(Uint8Array.from(atob(d.uri.split(',')[1]), c => c.charCodeAt(0)).buffer);
        const f = find(d.uri); return f ? f.arrayBuffer() : Promise.reject(new Error('This glTF also needs “' + base(d.uri) + '”. Select both files together.'));
      } };
    });
    const g = await loader.parseAsync(await main.arrayBuffer(), '').catch(e => { throw e instanceof SyntaxError ? new Error('This file is damaged or is not really a ' + kind.toUpperCase() + '.') : e; }); object = g.scene; clips = g.animations; draco.dispose();
  } else if (kind === 'fbx') {
    const { FBXLoader } = await addon('FBXLoader'); object = new FBXLoader(manager).parse(await main.arrayBuffer(), ''); clips = object.animations;
  } else if (kind === 'obj') {
    const { OBJLoader } = await addon('OBJLoader'), loader = new OBJLoader(manager), mtl = files.find(f => ext(f.name) === 'mtl');
    if (mtl) { const { MTLLoader } = await addon('MTLLoader'); const m = new MTLLoader(manager).parse(await mtl.text(), ''); m.preload(); loader.setMaterials(m); }
    object = loader.parse(await main.text());
  } else if (kind === 'dae') {
    const { ColladaLoader } = await addon('ColladaLoader'); const d = new ColladaLoader(manager).parse(await main.text(), ''); object = d.scene; clips = d.animations || object.animations || [];
  } else {
    const L = kind === 'stl' ? (await addon('STLLoader')).STLLoader : (await addon('PLYLoader')).PLYLoader, g = new L().parse(await main.arrayBuffer());
    if (!g.index && kind === 'ply' && g.attributes.position.count % 3) throw new Error('This PLY is a point cloud. It needs faces to be animated.');
    if (!g.attributes.normal) g.computeVertexNormals();
    object = new THREE.Group(); object.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: g.attributes.color ? '#fff' : '#e8e2d6', vertexColors: !!g.attributes.color, roughness: .7 })));
    if (kind === 'stl') object.rotation.x = -Math.PI / 2; // STL files are nearly always z-up
  }
  if (busy) await Promise.race([done, new Promise(r => setTimeout(r, 4000))]);
  setTimeout(() => urls.forEach(u => URL.revokeObjectURL(u)), 20000);
  const root = new THREE.Group(); root.add(object); root.updateMatrixWorld(true);
  let meshes = 0; root.traverse(o => { if (o.isMesh && o.geometry?.attributes.position?.count) { meshes++; o.material = Array.isArray(o.material) ? o.material.map(standard) : standard(o.material); } });
  if (!meshes) throw new Error('The file opened, but it holds no surfaces to animate.');
  return { root, clips: (clips || []).filter(c => c.duration > .05), name: main.name.replace(/\.[^.]+$/, '') };
}
const made = new Map();
function standard(m) {
  if (!m || m.isMeshStandardMaterial) return m || new THREE.MeshStandardMaterial();
  if (made.has(m)) return made.get(m);
  const s = new THREE.MeshStandardMaterial({ name: m.name, color: m.color || '#fff', map: m.map || null, normalMap: m.normalMap || null, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors, roughness: .75, metalness: 0 });
  if (m.emissive) { s.emissive.copy(m.emissive); s.emissiveMap = m.emissiveMap || null; }
  made.set(m, s); return s;
}
