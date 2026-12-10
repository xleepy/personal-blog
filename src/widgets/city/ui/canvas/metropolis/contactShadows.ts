import { Float32BufferAttribute, MathUtils, PlaneGeometry } from 'three';
import type { AddPart } from './actorPainter';
import type { SideStreet } from './sideStreet';
import type { Vehicle } from './traffic';
import { BUS_HALF_LENGTH, BUS_WIDTH } from './transit';

// One shared horizontal patch. Vertex alpha gives a soft edge without a
// texture, shadow map or extra light pass. The opaque scene still occludes it.
export function createContactShadowGeometry() {
  const geometry = new PlaneGeometry(1, 1, 8, 8).rotateX(-Math.PI / 2);
  const vertices = geometry.attributes.position;
  const colors: number[] = [];
  for (let index = 0; index < vertices.count; index++) {
    const radius = Math.hypot(vertices.getX(index), vertices.getZ(index));
    colors.push(1, 1, 1, 1 - MathUtils.smoothstep(radius, 0.19, 0.5));
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4));
  return geometry;
}

export function walkerShadow(part: AddPart, sit = 0) {
  // Clear the raised plaza and paving seams. Follow the feet forward as the
  // person sits, keeping part of the shadow underneath the bench.
  part([0.023 + 0.11 * sit, 0.012, 0], [0.43, 1, 0.28], '#000000');
}

export function sideStreetIncline(street: SideStreet, distance: number) {
  const front = street.poseAt(Math.min(street.length, distance + 0.65));
  const back = street.poseAt(Math.max(0, distance - 0.65));
  return Math.atan2(front.height - back.height, Math.hypot(front.x - back.x, front.z - back.z));
}

export function vehicleShadow(part: AddPart, vehicle: Vehicle, incline = 0) {
  if (vehicle.kind === 'bicycle') {
    part([0, 0.012, 0], [0.83, 1, 0.37], '#000000');
    return;
  }
  const length = vehicle.kind === 'bus' ? BUS_HALF_LENGTH * 3 : 1.79;
  const width = vehicle.kind === 'bus' ? BUS_WIDTH * 1.83 : 0.89;
  part([0, 0.012, 0], [length, 1, width], '#000000', incline);
}
