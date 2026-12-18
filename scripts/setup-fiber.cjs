/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const { before, after } = require('node:test');
const { createRoot } = require('@react-three/fiber/legacy');

// Fiber 10 loads the Three.js constructors used by applyProps during configure.
// The uniform tests exercise that path without drawing to a real canvas.
function setupFiber() {
  const canvas = { width: 1, height: 1 };
  const root = createRoot(canvas);
  before(async () => {
    await root.configure({
      gl: { domElement: canvas, render() {}, setPixelRatio() {}, setSize() {} },
      size: { width: 1, height: 1, left: 0, top: 0 },
      frameloop: 'never',
    });
  });
  after(() => root.unmount());
  return root;
}

module.exports = { setupFiber };
