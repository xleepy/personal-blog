import { MathUtils, type Group, type Object3D } from 'three';
import { NIGHT_PITCH } from '../celestial';
import { CHESS_BENCH, LAWN_STAGE } from './garden';
import { GARDEN_BENCHES, PARK_BENCHES, PARK_WALKWAY_Y, benchDepth, gardenBenchDepth } from './parkRoutes';
import { CAFE_TABLE, market } from './residentRoutes';
import { CROSSING_X, streetDepth } from './street';
import { BUS_STOP, QUEUE_CAPACITY, curbPose, queuePosition } from './transit';
import { SNOWMAN } from './winterPark';

const CITY_DISTANCE = 16;
const DOWNTOWN_WIDTH = 29;

const frontBenchDepth = Math.max(...PARK_BENCHES.map(benchDepth));
const queueCentre = (queuePosition(QUEUE_CAPACITY - 1) + BUS_STOP.x) / 2;
const bench = PARK_BENCHES[1];
const readingBench = GARDEN_BENCHES[0];
const targets = {
  stop: { x: queueCentre, y: 0.32, z: curbPose(queueCentre).z },
  crossing: { x: CROSSING_X, y: 0.25, z: streetDepth(CROSSING_X) },
  park: { x: bench, y: 0.3, z: benchDepth(bench) },
  lawn: { ...SNOWMAN, y: 0.26 },
  stage: { ...LAWN_STAGE, y: 0.3 },
  reading: { x: readingBench, y: 0.3, z: gardenBenchDepth(readingBench) },
  chess: { x: CHESS_BENCH, y: 0.3, z: gardenBenchDepth(CHESS_BENCH) },
  cafe: { ...CAFE_TABLE, y: 0.3 },
  market: { x: market.shopCenter, y: 0.32, z: market.front + 0.45 },
  homes: { x: CROSSING_X, y: 0.95, z: 1.7 },
  taxi: { x: 8.1, y: 0.33, z: 5.05 },
  delivery: { x: -13.9, y: 0.33, z: 0.1 },
};

export type CityFocus = keyof typeof targets;

// Preserve the night view unless the nearest bench would fall under the taskbar.
// Rotate around the camera so the street keeps its perspective on short screens.
function overviewTilt(scale: number, groundY: number, projectionY: number, bottomLimit: number) {
  const benchAngle = Math.atan2(groundY + scale * PARK_WALKWAY_Y, CITY_DISTANCE - scale * frontBenchDepth);
  const lowestAngle = Math.atan(bottomLimit / projectionY);
  return Math.max(-NIGHT_PITCH, lowestAngle - benchAngle);
}

type CityFraming = {
  aspect: number;
  projectionX: number;
  height: number;
  taskbarHeight: number;
  zoom: number;
  focus: CityFocus;
  target?: { x: number; y: number; z: number };
};

function positionCity(district: Group, view: CityFraming) {
  const { aspect, projectionX, height, taskbarHeight, zoom, focus } = view;
  const landscapeFactor = MathUtils.smoothstep(aspect, 0.62, 1.45);
  const citySpan = MathUtils.lerp(0.86, 0.60, landscapeFactor);
  const cityOffset = MathUtils.lerp(0.08, 0.21, landscapeFactor);
  const halfWidth = CITY_DISTANCE / projectionX;
  const scale = Math.min(0.69, 2 * halfWidth * citySpan / DOWNTOWN_WIDTH);

  const groundY = -1.03 - scale * 0.35;
  const bottomLimit = 2 * (taskbarHeight + 8) / height - 1;
  const tilt = overviewTilt(scale, groundY, projectionX * aspect, bottomLimit);

  district.rotation.set(tilt, 0, 0);
  district.position.set(halfWidth * cityOffset, groundY, -CITY_DISTANCE).applyQuaternion(district.quaternion);
  district.scale.setScalar(scale);

  if (zoom === 1) {
    return 0;
  }

  // Move towards the selected spot in camera space. Pivot around it as the
  // view tilts down so nearby trees don't hide the people at street level.
  const target = view.target ?? targets[focus];
  const position = district.position;
  // The garden can be behind the overview camera. Frame it from the first
  // zoom step so interpolating toward the bench never takes us underground.
  const gardenFocus = !view.target && (focus === 'reading' || focus === 'chess');
  const zoomBlend = gardenFocus ? 1 : MathUtils.smoothstep(zoom, 1, 2.5);
  if (gardenFocus) {
    position.z = -12 * scale;
  } else {
    district.translateX(target.x * scale);
    district.translateY(target.y * scale);
    district.translateZ(target.z * scale);
  }

  const panelOffset = 0.14 * landscapeFactor * position.z / projectionX;
  position.x = MathUtils.lerp(position.x, panelOffset, zoomBlend);
  position.y = MathUtils.lerp(position.y, 0, zoomBlend);
  position.divideScalar(zoom);
  district.rotation.x = MathUtils.lerp(tilt, MathUtils.degToRad(28), zoomBlend);

  district.translateX(-target.x * scale);
  district.translateY(-target.y * scale);
  district.translateZ(-target.z * scale);
  return zoomBlend;
}

export function frameCity(
  { scenery, street, vehicleBodies }: { scenery: Group; street: Group; vehicleBodies: Object3D },
  view: CityFraming,
) {
  const closeUp = positionCity(street, view);
  street.matrixAutoUpdate = false;
  street.updateMatrix();

  // Straighten the skyline and street together by fading out the depth
  // change along the up axis in the overview.
  const matrix = street.matrix.elements;
  const depthPerHeight = matrix[6];
  matrix[6] *= closeUp;
  scenery.matrixAutoUpdate = false;
  scenery.matrix.copy(street.matrix);
  scenery.matrixWorldNeedsUpdate = true;

  // Removing depth alone shortens pedestrians. Convert it to vertical travel
  // along the sightline to the street origin, keeping the ground plane fixed.
  const removedDepth = depthPerHeight - matrix[6];
  matrix[5] -= removedDepth * street.position.y / street.position.z;

  // Match the road's projection for car and bus bodies in street-local space.
  vehicleBodies.matrixAutoUpdate = false;
  vehicleBodies.matrix.copy(street.matrix).invert().multiply(scenery.matrix);
  vehicleBodies.matrixWorldNeedsUpdate = true;
}
