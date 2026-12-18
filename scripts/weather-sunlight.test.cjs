/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production shadow map. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas } = require('./load-source.cjs');

function createLighting(t) {
  const { createCitySunlight } = loadCanvas('citySunlight.ts');
  const sunlight = createCitySunlight();
  t.after(() => sunlight.dispose());
  const receiver = { vertexShader: '', fragmentShader: '', uniforms: {} };
  sunlight.receive(receiver);
  return { sunlight, uniforms: receiver.uniforms };
}

test('resizing and zooming keep visible streets and the foreground lawn inside the shadow map', (t) => {
  const { frameCity } = loadCanvas('metropolis/framing.ts');
  const { sunlight, uniforms } = createLighting(t);
  const groups = { scenery: new THREE.Group(), street: new THREE.Group(), vehicleBodies: new THREE.Group() };
  const camera = new THREE.PerspectiveCamera(60);
  const point = new THREE.Vector3();
  for (const [width, height, zoom] of [[1440, 900, 1], [390, 844, 1], [320, 844, 1], [390, 844, 4], [844, 390, 1]]) {
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const projectionX = camera.projectionMatrix.elements[0];
    frameCity(groups, { aspect, height, projectionX, taskbarHeight: 44, zoom, focus: 'park' });
    sunlight.frameGround(groups.scenery.matrix, camera.projectionMatrix);

    // At night a resize must still bind a complete texture to the receiver.
    let target;
    const gl = {
      initRenderTarget(buffer) {
        target = buffer;
      },
    };
    sunlight.render({ renderer: gl });
    assert.equal(target.depthTexture, uniforms.cityDepth.value);
    assert.ok(target.width * target.height <= 900000);
    if (zoom === 1) {
      assert.equal(target.width > target.height, width > height);
    }

    // Check the map against a grid projected by Three's actual camera.
    const bounds = uniforms.groundBounds.value;
    let visible = 0;
    for (let z = 0; z < 64; z += 0.5) {
      for (let x = -42; x <= 42; x++) {
        point.set(x, 0.08, z).applyMatrix4(groups.scenery.matrix).project(camera);
        if (Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) > 1) {
          continue;
        }
        visible++;
        const u = (x + bounds.x) * bounds.z;
        const v = (z + bounds.y) * bounds.w;
        assert.ok(Math.min(u, v, 1 - u, 1 - v) >= 0.04, `${width}×${height} zoom ${zoom} at ${x}, ${z}`);
      }
    }
    assert.ok(visible > 0);
  }
});

test('lower sunlight lengthens and softens shadows, cloud cover softens them further', (t) => {
  const { sunlight, uniforms } = createLighting(t);
  const camera = new THREE.PerspectiveCamera(60);
  const sky = new THREE.Texture();
  t.after(() => sky.dispose());
  const direction = new THREE.Vector3(0, 1, -0.5).normalize();
  sunlight.update({ direction, visibility: 1, camera, sky });
  const midday = uniforms.softness.value;
  const length = uniforms.shadowSlope.value.length();
  direction.set(0, 0.25, -1).normalize();
  sunlight.update({ direction, visibility: 1, camera, sky });
  const afternoon = uniforms.softness.value;
  assert.ok(afternoon > midday);
  assert.ok(uniforms.shadowSlope.value.length() > length);
  sunlight.update({ direction, visibility: 0.5, camera, sky });
  assert.ok(uniforms.softness.value > afternoon);
  assert.ok(uniforms.directLight.value < 1);
});
