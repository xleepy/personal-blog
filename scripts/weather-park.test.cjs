/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the production city geometry. */
const assert = require('node:assert/strict');
const test = require('node:test');
const THREE = require('three');
const { loadCanvas: load } = require('./load-source.cjs');

test('park planting and the shelter leave seated residents and the bus queue visible', (t) => {
  const { MeshBuilder } = load('metropolis/meshBuilder.ts');
  const { buildPark } = load('metropolis/landscape.ts');
  const { buildRoadNetwork } = load('metropolis/roadGeometry.ts');
  const { frameCity } = load('metropolis/framing.ts');
  const { PARK_ROUTES } = load('metropolis/residentRoutes.ts');
  const { QUEUE_CAPACITY, queuePosition, curbPose } = load('metropolis/transit.ts');
  const body = new MeshBuilder();
  const lights = new MeshBuilder();
  const snow = new MeshBuilder();
  buildPark(body, lights, snow);
  const asphalt = buildRoadNetwork(body, lights, snow);
  const material = new THREE.MeshBasicMaterial();
  const scenery = [body.build(), snow.build(), asphalt].map((layer) => new THREE.Mesh(layer, material));
  t.after(() => {
    for (const mesh of scenery) {
      mesh.geometry.dispose();
    }
    material.dispose();
  });

  const subjects = {
    stop: Array.from({ length: QUEUE_CAPACITY }, (_, i) => curbPose(queuePosition(i))),
    park: PARK_ROUTES.map((route) => route.pose(route.seat)),
  };
  for (const [width, height] of [[390, 844], [1512, 753], [1280, 720], [1440, 900], [768, 1024]]) {
    const aspect = width / height;
    const projectionX = new THREE.PerspectiveCamera(60, aspect).projectionMatrix.elements[0];
    for (const [focus, people] of Object.entries(subjects)) {
      const headHeight = focus === 'park' ? 0.35 : 0.44;
      for (const zoom of [1, 2.5]) {
        const sceneryGroup = new THREE.Group();
        const street = new THREE.Group();
        const vehicleBodies = new THREE.Group();
        street.add(vehicleBodies);
        frameCity({ scenery: sceneryGroup, street, vehicleBodies },
          { aspect, projectionX, height, taskbarHeight: 44, zoom, focus });
        const camera = sceneryGroup.worldToLocal(new THREE.Vector3());
        for (const { x, z, height: ground } of people) {
          const head = sceneryGroup.worldToLocal(street.localToWorld(new THREE.Vector3(x, ground + headHeight, z)));
          const ray = new THREE.Raycaster(camera, head.clone().sub(camera).normalize(), 0, camera.distanceTo(head));
          const hit = ray.intersectObjects(scenery)[0];
          assert.ok(!hit, `${focus} at ${x}, ${width}×${height}, zoom ${zoom} obscured by ${hit?.point.toArray()}`);
        }
      }
    }
  }
});
