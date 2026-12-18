import { MathUtils } from 'three';
import type { Actor, AddPart } from './actorPainter';
import { storefrontSite } from './buildings';
import { SIDEWALK_OFFSET, SIDEWALK_Y, streetDepth, streetHeading } from './street';

// The west café has a canopy right above the sidewalk and no outdoor chairs.
const cafe = storefrontSite(1);
export const AWNING_X = cafe.shopCenter;
export const AWNING_OFFSET = cafe.front + 0.21 - streetDepth(AWNING_X);

const puddles = [-7.8, 8.6];
export const PUDDLE_PARTS = puddles.length * 3;

function puddleSize(wetness: number) {
  return MathUtils.smoothstep(wetness, 0.15, 0.85);
}

export function puddleDetour(x: number, wetness: number) {
  if (wetness <= 0.15) {
    return 0;
  }
  for (const centre of puddles) {
    const gap = Math.abs(x - centre);
    if (gap < 1.15) {
      return 0.12 * puddleSize(wetness) * (1 - MathUtils.smoothstep(gap, 0.28, 1.15));
    }
  }
  return 0;
}

export function drawSidewalkPuddles(place: (actor: Actor) => AddPart, wetness: number) {
  const size = puddleSize(wetness);
  if (!size) {
    return;
  }
  for (const x of puddles) {
    const part = place({ x, z: streetDepth(x) + SIDEWALK_OFFSET, heading: streetHeading(x, 1), height: SIDEWALK_Y });
    part([0, 0.002, 0], [0.46 * size, 0.002, 0.20 * size], '#728693');
    part([0.09 * size, 0.003, 0.06 * size], [0.39 * size, 0.002, 0.13 * size], '#748b9a');
    part([-0.07 * size, 0.004, -0.02 * size], [0.18 * size, 0.002, 0.024 * size], '#b6c8cf');
  }
}
