import { MathUtils } from 'three';
import type { Actor, Position } from './actorPainter';

const CYCLE_DISTANCE = 0.60;
// A shorter stride needs a proportionally faster cycle to keep paws planted.
export const DOG_STRIDE_SCALE = 0.5;

export function walkingPhase(distance: number) {
  return distance * 2 * Math.PI / CYCLE_DISTANCE;
}

// Backing into a chair or away from the stall reverses the gait while route distance still increases.
export function signedStepDistance(before: Actor, after: Actor) {
  const stepX = after.x - before.x;
  const stepZ = after.z - before.z;
  return stepX * Math.cos(after.heading) - stepZ * Math.sin(after.heading);
}

export function walkingFoot(phase: number, side: -1 | 1) {
  const offset = side === 1 ? 0 : 0.5;
  const cycle = MathUtils.euclideanModulo(phase / (2 * Math.PI) + offset, 1);
  // Subtract the body travel while the sole is down.
  const along = (0.25 - cycle) * CYCLE_DISTANCE;
  if (cycle < 0.5) {
    return { along, lift: 0, pitch: 0 };
  }
  const swing = 2 * (cycle - 0.5);
  // Ease the foot's world motion at lift-off and touchdown.
  const advance = CYCLE_DISTANCE * MathUtils.smoothstep(swing, 0, 1);
  // The toe trails the rising tip, then lifts for a heel-first landing.
  // Using the same envelope keeps the shoe flat at both ground contacts.
  const arch = (4 * swing * (1 - swing)) ** 2;
  const pitch = 0.55 * arch * (2 * swing - 1);
  return { along: along + advance, lift: 0.036 * arch, pitch };
}

export function limbJoint(
  root: Position, tip: Position, length: number, direction: 'forward' | 'backward' = 'forward',
): Position {
  const along = tip[0] - root[0];
  const drop = root[1] - tip[1];
  const reach = Math.hypot(along, drop);
  // Two equal segments put the joint on the perpendicular bisector.
  // Ease through full extension so reaching the limit doesn't snap the limb straight.
  const slack = length - reach;
  const flex = (slack + Math.hypot(slack, 0.008)) / 2;
  const bend = Math.sqrt(flex * (length + reach)) / 2;
  const offset = direction === 'forward' ? bend : -bend;
  return [
    (root[0] + tip[0]) / 2 + offset * drop / reach,
    (root[1] + tip[1]) / 2 + offset * along / reach,
    root[2],
  ];
}
