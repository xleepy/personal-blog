import { MathUtils } from 'three';
import type { AddPart, Position } from './actorPainter';

const TIRE = '#26323a';
const FRAME = '#4bb7aa';
const JACKET = '#e3a04d';
const TROUSERS = '#3e5164';
const SKIN = '#a86c49';
const WHEEL_HEIGHT = 0.122;
const WHEEL_RADIUS = 0.108;
const WHEEL_RIM = Array.from({ length: 8 }, (_, index) => {
  const angle = index * Math.PI / 4;
  return [Math.sin(angle) * WHEEL_RADIUS, WHEEL_HEIGHT - Math.cos(angle) * WHEEL_RADIUS] as const;
});

const REAR_HUB: Position = [-0.172, WHEEL_HEIGHT, 0];
const FRONT_HUB: Position = [0.172, WHEEL_HEIGHT, 0];
const CRANK: Position = [0.012, 0.139, 0];
const SEAT_POST: Position = [-0.073, 0.282, 0];
const FRONT_POST: Position = [0.132, 0.306, 0];
const HANDLEBAR: Position = [0.115, 0.361, 0];
const HIP = [-0.066, 0.312] as const;
const SHOULDER = [0.003, 0.436] as const;

// Two wheels with hubs, six frame tubes, saddle and handlebar, four body
// parts, and five parts for each side of the rider.
export const BICYCLE_PARTS = 40;

function tube(part: AddPart, from: Position, to: Position, width: number, paint: string, depth = width) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  part([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    [width, Math.hypot(dx, dy) + width * 0.35, depth], paint, Math.atan2(-dx, dy));
}

function wheel(part: AddPart, hub: Position) {
  for (const [index, [x, y]] of WHEEL_RIM.entries()) {
    const [nextX, nextY] = WHEEL_RIM[(index + 1) % WHEEL_RIM.length];
    tube(part, [hub[0] + x, y, 0], [hub[0] + nextX, nextY, 0], 0.026, TIRE, 0.040);
  }
  part(hub, [0.049, 0.034, 0.064], '#657b84');
}

export function drawBicycle(part: AddPart, { distance, speed }: { distance: number; speed: number }) {
  wheel(part, REAR_HUB);
  wheel(part, FRONT_HUB);
  tube(part, REAR_HUB, CRANK, 0.021, FRAME);
  tube(part, REAR_HUB, SEAT_POST, 0.019, FRAME);
  tube(part, SEAT_POST, CRANK, 0.027, FRAME);
  tube(part, CRANK, FRONT_POST, 0.029, FRAME);
  tube(part, SEAT_POST, FRONT_POST, 0.024, FRAME);
  tube(part, FRONT_HUB, HANDLEBAR, 0.026, FRAME);
  part([-0.081, 0.292, 0], [0.096, 0.028, 0.081], TIRE);
  part(HANDLEBAR, [0.026, 0.026, 0.220], TIRE);

  tube(part, [...HIP, 0], [...SHOULDER, 0], 0.092, JACKET, 0.136);
  part([0.018, 0.453, 0], [0.048, 0.042, 0.048], SKIN, -0.24);
  part([0.039, 0.491, 0], [0.086, 0.091, 0.088], SKIN, -0.24);
  part([0.037, 0.532, 0], [0.121, 0.045, 0.109], '#eee1c3', -0.12);

  // Distance drives the crank. The curb-side foot comes down as the bike stops.
  const phase = distance * Math.PI * 2 / 1.45;
  const rolling = MathUtils.smoothstep(speed, 0, 0.45);
  for (const side of [-1, 1]) {
    const arm = side * 0.090;
    const elbow: Position = [0.054, 0.380, arm];
    tube(part, [...SHOULDER, arm], elbow, 0.040, JACKET);
    tube(part, elbow, [HANDLEBAR[0], HANDLEBAR[1] + 0.012, arm], 0.031, SKIN);

    const pedalX = CRANK[0] + Math.cos(phase) * side * 0.044;
    const pedalY = CRANK[1] + Math.sin(phase) * side * 0.044 + 0.018;
    const footX = side === 1 ? MathUtils.lerp(-0.053, pedalX, rolling) : pedalX;
    const footY = side === 1 ? MathUtils.lerp(0.018, pedalY, rolling) : pedalY;
    const leg = side * 0.051;
    const knee: Position = [0.072 + footX * 0.38, (HIP[1] + footY) / 2 + 0.009, leg];
    tube(part, [...HIP, leg], knee, 0.047, TROUSERS);
    tube(part, knee, [footX, footY, leg], 0.037, TROUSERS);
    part([footX + 0.013, footY, leg], [0.070, 0.032, 0.046], TIRE);
  }
}
