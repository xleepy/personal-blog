import { MathUtils } from 'three';
import { parkPathDepth, parkWalkerPose, PARK_WALKWAY_Y } from './parkRoutes';
import { DOG_STRIDE_SCALE, walkingPhase } from './walkingGait';

// Use the central path, where the runner can pass the dog and its owner on the far side.
export const PARK_VISITS = [
  { kind: 'dog', start: -11.3, end: 9.5, pace: 0.64, rest: 2.4, offset: 13.6, laneOffset: 0.17, minimumActivity: 0.4 },
  { kind: 'run', start: -10.2, end: 8.3, pace: 1.24, rest: 1.1, offset: 9.8, laneOffset: -0.24, minimumActivity: 0.7 },
] as const;

export function parkVisitor(index: number, time: number) {
  const walk = PARK_VISITS[index];
  const pose = { ...parkWalkerPose(walk, time, parkPathDepth), height: PARK_WALKWAY_Y };
  if (walk.kind === 'run') {
    return { kind: walk.kind, pose };
  }

  const { x, z, heading, phase, stride, height, turnAngle } = pose;
  // The walker pivots in place. The dog shortens the lead, then walks the
  // semicircle on the pavement, facing along its own tangent.
  const closeLead = 0.255;
  const side = 0.08;
  const radius = Math.hypot(closeLead, side);
  const lead = closeLead + (0.175 + 0.01 * Math.sin(phase * 0.4)) * stride ** 2;
  const pivot = 1 - MathUtils.smoothstep(stride, 0, 1);
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const dog = {
    x: x + lead * cos + side * sin,
    z: z - lead * sin + side * cos,
    heading: heading + pivot * Math.atan2(closeLead, side),
    height,
    hand: { x: x + 0.105 * cos + side * sin, z: z - 0.105 * sin + side * cos },
    phase: (phase + walkingPhase(radius * turnAngle + lead - closeLead)) / DOG_STRIDE_SCALE,
    stride: stride || Math.sqrt(Math.abs(Math.sin(turnAngle))),
  };
  return { kind: walk.kind, pose, dog };
}

export type ParkVisitor = ReturnType<typeof parkVisitor>;

export function getParkVisitors(previous: readonly ParkVisitor[], activity: number, time: number) {
  const visitors: ParkVisitor[] = [];
  for (const [index, walk] of PARK_VISITS.entries()) {
    const active = previous.some(({ kind }) => kind === walk.kind);
    const wanted = activity >= walk.minimumActivity;
    if (!active && !wanted) {
      continue;
    }
    const visitor = parkVisitor(index, time);
    const atRest = time === 0 || visitor.pose.stride === 0;
    const visible = atRest ? wanted : active;
    if (visible) {
      visitors.push(visitor);
    }
  }
  return visitors;
}
