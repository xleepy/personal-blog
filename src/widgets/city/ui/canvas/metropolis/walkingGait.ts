import { MathUtils } from 'three';

const CYCLE_DISTANCE = 0.60;

export function walkingPhase(distance: number) {
  return distance * 2 * Math.PI / CYCLE_DISTANCE;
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
  // The toe trails the rising ankle, then lifts for a heel-first landing.
  // Using the same envelope keeps the shoe flat at both ground contacts.
  const arch = (4 * swing * (1 - swing)) ** 2;
  const pitch = 0.55 * arch * (2 * swing - 1);
  return { along: along + advance, lift: 0.036 * arch, pitch };
}
