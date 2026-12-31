# Auto animator

Open a 3D model, get it rigged and animated in the browser, save an animated GLB.

Run it locally (it needs a web server, not a double-click):

    cd auto-animator && python3 -m http.server 8000

then open http://localhost:8000. three.js 0.180.0 loads from jsDelivr; there is no build step.

| File | Job |
| --- | --- |
| `js/voxel.js` | Solid voxel model and distances measured through the body |
| `js/rig.js` | Body type, joint finding, skin weights, mapping of skeletons already in a file |
| `js/motions.js` | The motions, leg IK, baking to clips. Add a motion by adding a row to `MOTIONS` |
| `js/load.js` | GLB, glTF, FBX, OBJ, STL, PLY, DAE and ZIP reading |
| `js/samples.js` | The three built-in sample models |
| `js/app.js` | Stage, panel, joint editor, saving |
| `vendor/draco_decoder.js` | Google Draco decoder (Apache 2.0) for compressed glTF |
