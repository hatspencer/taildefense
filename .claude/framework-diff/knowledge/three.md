# three.js and camera-controls

## Stop

- `three >=0.183` Do not write `PostProcessing` or `Clock`. Use `RenderPipeline` (same constructor arguments) and `Timer`.
  <!-- documented: https://github.com/mrdoob/three.js/wiki/Migration-Guide#182--183 -->
- `three >=0.186` Do not set `PCFSoftShadowMap` on `WebGPURenderer`, it is removed there. Use `PCFShadowMap`, which is now soft as well.
  <!-- documented: https://github.com/mrdoob/three.js/pull/33987 -->
- `three >=0.185` Do not import `directionToColor` or `colorToDirection` from `three/tsl`. Use `packNormalToRGB` and `unpackRGBToNormal`.
  <!-- documented: https://github.com/mrdoob/three.js/pull/33715 -->
- `three >=0.188` Do not use `trackTimestamp` or `resolveTimestampsAsync()`. They only warn, and the call resolves to `null`. Use `GPUTimer`.
  <!-- verified: https://github.com/mrdoob/three.js/pull/35412 -->

## Use

- `three >=0.188` To freeze or step the TSL clock (`time`, `deltaTime`), set `renderer.frameAutoUpdate = false`. Then call `renderer.updateFrame(seconds)` once per frame before rendering, `0` to hold it. Do not patch the private `_nodes.nodeFrame`. Call it only after `await renderer.init()`.
  <!-- verified: https://github.com/mrdoob/three.js/pull/35778 -->
- `three >=0.188` To measure GPU time, wrap the renders in a `GPUTimer`. Handle a `null` result: the browser may lack timestamp queries.
  ```ts
  const timer = new THREE.GPUTimer(renderer);
  timer.begin();
  pipeline.render();
  const ms = (await timer.end())?.delta;
  ```
  <!-- verified: https://github.com/mrdoob/three.js/pull/35412 -->
- `three >=0.187` Share one material between `InstancedMesh`es to share their shader build. Keep the geometry's attributes plus the instance buffers (matrix, and colour when set) at 8 or fewer: above that, each mesh builds its own shaders. A mesh with `instanceColor` and one without still build separately.
  <!-- verified: https://github.com/mrdoob/three.js/pull/35007 -->

## Traps

- `three >=0.188` TSL drops an assignment whose target nothing has read yet. Inside a `positionNode` function, `normalLocal.assign(n)` is read only later, so writes to the variables behind `n` inside an `If()` vanish. Make the returned value read them, and compare the generated shader.
  <!-- verified: three 0.188.0 src/nodes/core/StackNode.js and PropertyNode.js (isDeadCode); the creeps' WGSL on 0.187 and 0.188 -->
- `three >=0.188` An opaque material's `colorNode` or `map` alpha no longer cuts its shadow. To shape a shadow, set `maskNode` or `maskShadowNode`, or make the material use alpha with `transparent`, `alphaTest > 0` or `alphaHash`. `alphaTestNode` alone does not count.
  <!-- verified: https://github.com/mrdoob/three.js/pull/35664 -->
- `three >=0.188` The shadow map has only a depth texture by default. Set `renderer.shadowMap.transmitted = true` before you use `castShadowNode`, and do not read `light.shadow.map.texture` without it.
  <!-- verified: https://github.com/mrdoob/three.js/pull/35912 -->
- `three >=0.188` With `mrt()`, an attachment that neither the renderer's nor the material's MRT names is written as `vec4(0)`. Name every output that a later pass reads.
  <!-- verified: https://github.com/mrdoob/three.js/pull/35402 -->
- `three >=0.183` A transparent material blends only into the `output` attachment, and overwrites every other MRT attachment. To blend there too, call `setBlendMode(name, new BlendMode(MaterialBlending))` on the material's `mrtNode`.
  <!-- verified: https://github.com/mrdoob/three.js/pull/32636 -->
- `three >=0.185` In `material.positionNode`, `positionLocal` no longer includes three's own vertex transforms such as skinning. Read `positionGeometry` for the untransformed vertex.
  <!-- documented: https://github.com/mrdoob/three.js/wiki/Migration-Guide#184--185 -->
- `three >=0.185` With `matrixAutoUpdate = false`, set `matrixWorldNeedsUpdate = true` after each write to `matrix`. `updateWorldMatrix()` otherwise keeps the old world matrix.
  <!-- documented: https://github.com/mrdoob/three.js/pull/33746 -->
- `three >=0.185` Give `WebGPURenderer` an opaque `scene.background` or clear colour, unless the canvas must blend with the page. Premultiplied alpha changed, and a transparent one can blend wrongly.
  <!-- documented: https://github.com/mrdoob/three.js/issues/33369 -->
