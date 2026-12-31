import { MathUtils } from 'three';
import { limb, type Actor, type AddPart, type Position } from './actorPainter';
import type { Outfit } from './appearance';
import { walkerShadow } from './contactShadows';
import { drawDog } from './dogModel';
import { drawGarden, GARDEN_PARTS, GARDEN_PEOPLE } from './gardenModels';
import {
  FLIGHT_SECONDS, LEAF_PILE, MAX_TRACKS, SNOWBALL_PLACED, TOSS_SECONDS, TRACK_SECONDS, type ParkLife,
} from './parkLife';
import { PARK_WALKWAY_Y } from './parkRoutes';
import type { ParkVisitor } from './parkVisitors';
import { shortestTurn } from './residentRoutes';
import { drawWalker } from './walkerModel';
import { SNOWMAN } from './winterPark';

export type ParkPaint = {
  place: (actor: Actor) => AddPart;
  shadow: (actor: Actor) => AddPart;
  outfit: Outfit;
  reducedMotion: boolean;
  hideGardenPath?: boolean;
};

const PIGEONS = [
  { x: -0.27, z: 0.39, heading: -0.38, plumage: '#7d8c99' },
  { x: 0.05, z: 0.53, heading: 1.21, plumage: '#cbced5' },
  { x: 0.29, z: 0.33, heading: 3.47, plumage: '#68788e' },
];
const PARK_LOOK = { pet: 33, clear: 37, build: 38, leaves: 38 };

export const PARK_PEOPLE = GARDEN_PEOPLE + 3; // A passer, the snowman builder and the groundskeeper.
export const PARK_BIRDS = PIGEONS.length;
// Eight parts per bird, three crumbs, five shovel and uniform parts, and up to
// four leaves and basket parts or three layers of packed snow.
export const PARK_PARTS = GARDEN_PARTS + MAX_TRACKS + PARK_BIRDS * 8 + 3 + 5 + 4;

function drawFlock({ flock, time }: ParkLife, { place, shadow }: ParkPaint) {
  if (!flock) {
    return;
  }
  const elapsed = time - flock.arrived;
  const leaving = flock.startled !== undefined;
  const sinceFlight = time - (flock.startled ?? time);
  if (!leaving) {
    const toss = (elapsed % TOSS_SECONDS) / TOSS_SECONDS;
    const crumbs = place({ x: flock.x, z: flock.z, height: PARK_WALKWAY_Y, heading: 0 });
    for (const spread of [-0.18, 0, 0.16]) {
      const t = MathUtils.smoothstep(toss, 0.18, 0.52 + spread * 0.28);
      const y = 0.26 * (1 - t) + 0.38 * t * (1 - t) + 0.009;
      crumbs([0.075 + spread * t, y, 0.14 + 0.27 * t], [0.019, 0.017, 0.018], '#f7d58a');
    }
  }

  for (const [index, bird] of PIGEONS.entries()) {
    const stagger = index * 0.11;
    const incoming = 1 - MathUtils.smoothstep(elapsed - sinceFlight, stagger, 1.2 + stagger);
    const outgoing = MathUtils.smoothstep(sinceFlight, stagger, FLIGHT_SECONDS);
    const air = incoming + (1 - incoming) * outgoing;
    const size = 1 - MathUtils.smoothstep(air, 0.74, 1);
    if (!size) {
      continue;
    }
    const burst = Math.sqrt(air);
    const dx = bird.x * 11;
    const dz = 1.2 + index * 0.65;
    const headingOut = Math.atan2(-dz, dx);
    const approach = shortestTurn(bird.heading, headingOut + Math.PI) * incoming;
    const heading = bird.heading + approach + shortestTurn(bird.heading + approach, headingOut) * outgoing;
    const ground = {
      x: flock.x + bird.x + air * dx,
      z: flock.z + bird.z + air * dz,
      height: PARK_WALKWAY_Y,
      heading,
    };
    const pose = { ...ground, height: ground.height + burst * (1.8 + index * 0.23) };
    const shade = 0.17 * size;
    shadow(ground)([0, 0.01, 0], [shade, 1, shade * 0.73], '#000000');

    const body = place(pose);
    const peck = (1 - burst) * Math.max(0, Math.sin(time * 7 + index * 2.6));
    const head = 0.101 - peck * 0.056;
    const grey = bird.plumage;
    body([0, 0.053, 0], [0.127 * size, 0.065 * size, 0.076 * size], grey, -0.42 * peck);
    body([-0.072, 0.052, 0], [0.064 * size, 0.018 * size, 0.053 * size], '#394356', -0.21);
    body([0.051, head, 0], [0.054 * size, 0.053 * size, 0.05 * size], '#385b62');
    body([0.086, head - 0.009, 0], [0.027 * size, 0.017 * size, 0.018 * size], '#d9a14d');

    const wings = place({ ...pose, heading: heading - Math.PI / 2 });
    const spread = MathUtils.smoothstep(air, 0, 0.14);
    const stroke = (0.32 + Math.sin(time * 25 + index) * 0.84) * spread;
    const length = 0.028 + spread * 0.12;
    for (const side of [-1, 1]) {
      const offset = side * (0.025 + length * Math.cos(stroke) / 2);
      const y = 0.065 + length * Math.sin(stroke) / 2;
      wings([offset, y, 0], [length * size, 0.019 * size, 0.084 * size], '#545d73', stroke * side);
      body([0, 0.015, side * 0.022], [0.014 * size, 0.03 * size, 0.01 * size], '#c56842');
    }
  }
}

function drawShovel(part: AddPart, push: number) {
  const x = 0.25 + 0.12 * push;
  limb(part, [-0.012, 0.426, 0], [x, 0.044, 0], 0.021, '#9d6d4c');
  part([0.106, 0.29, 0], [0.026, 0.026, 0.173], '#2c3b4b');
  part([x, 0.051, 0], [0.043, 0.105, 0.34], '#dd6634', 0.34);
  part([x + 0.06, 0.028, 0], [0.104, 0.05, 0.3], '#ebf5ff');
  part([0, 0.32, 0], [0.12, 0.047, 0.185], '#ffbb32');
}

function drawLeaves({ place }: ParkPaint, person: ParkLife['people'][number]) {
  const basket = place(person);
  basket([0, 0.17, -0.115], [0.152, 0.11, 0.106], '#9c6945');
  for (const [index, color] of ['#df973a', '#a94b2a', '#f4c656'].entries()) {
    const lift = MathUtils.smoothstep(person.progress - index, 0.17, 0.62);
    const store = MathUtils.smoothstep(person.progress - index, 0.62, 0.92);
    const x = MathUtils.lerp(LEAF_PILE.x, person.x - 0.115 * Math.sin(person.heading), store);
    const basketZ = person.z - 0.115 * Math.cos(person.heading);
    const z = MathUtils.lerp(LEAF_PILE.z + (index - 1) * 0.06, basketZ, store);
    const y = 0.023 + 0.26 * lift - 0.04 * store;
    place({ x, z, height: y, heading: index })([0, 0, 0], [0.096, 0.021, 0.073], color, 0.33 * lift);
  }
}

function liftSnowball(progress: number) {
  const stage = Math.floor(progress);
  const elapsed = progress - stage;
  const lift = MathUtils.smoothstep(elapsed, 0.33, SNOWBALL_PLACED);
  const retract = MathUtils.smoothstep(elapsed, SNOWBALL_PLACED, 1);
  return [0.27, 0.42, 0.68, 0][stage] * (lift - retract);
}

function drawSnowball({ place }: ParkPaint, progress: number) {
  const stage = Math.floor(progress);
  const elapsed = progress - stage;
  if (stage === 3 || elapsed < 0.1 || elapsed >= SNOWBALL_PLACED) {
    return;
  }
  const lift = MathUtils.smoothstep(elapsed, 0.33, SNOWBALL_PLACED);
  const radius = [0.14, 0.117, 0.092][stage] * MathUtils.smoothstep(elapsed, 0.1, 0.46);
  const x = SNOWMAN.x - (1 - lift) * 0.19;
  const height = MathUtils.lerp(radius + 0.02, [0.15, 0.33, 0.49][stage], lift);
  const ball = place({ x, z: SNOWMAN.z, heading: 0, height });
  for (const y of [-1, 0, 1]) {
    const width = radius * (2 - Math.abs(y) * 0.6);
    ball([0, radius * y * 0.62, 0], [width, radius * 0.72, width], '#e1eaf0');
  }
}

export function drawParkLife(life: ParkLife, visitors: readonly ParkVisitor[], paint: ParkPaint) {
  const { place, shadow, outfit, reducedMotion } = paint;
  for (const { pose, kind, dog, stretch } of visitors) {
    const running = kind === 'run';
    walkerShadow(shadow(pose));
    drawWalker(place(pose), {
      index: running ? 31 : 30,
      phase: pose.phase,
      stride: reducedMotion ? 0 : pose.stride,
      running, stretch, walkingDog: !!dog, outfit,
    });
    if (dog) {
      shadow(dog)([0, 0.012, 0], [0.36, 1, 0.18], '#000000');
      drawDog(place, dog, life.time);
    }
  }

  for (const person of life.people) {
    const part = place(person);
    walkerShadow(shadow(person));
    drawWalker(part, {
      index: PARK_LOOK[person.role],
      outfit, phase: person.phase, bend: person.bend,
      stride: reducedMotion ? 0 : person.stride,
      carrying: person.role === 'clear',
      stretch: person.role === 'build' ? liftSnowball(person.progress) : 0,
    });
    switch (person.role) {
      case 'clear':
        drawShovel(part, person.progress);
        break;
      case 'leaves':
        drawLeaves(paint, person);
        break;
      case 'build':
        drawSnowball(paint, person.progress);
        break;
    }
  }
  drawFlock(life, paint);
  if (life.garden) {
    drawGarden(life.garden, life.time, paint);
  }
  for (const track of life.tracks) {
    const size = 1 - MathUtils.smoothstep(life.time - track.born, 2, TRACK_SECONDS);
    const mark: Position = [0.093 * size, 0.004, 0.05 * size];
    place(track)([0, 0.006, 0], mark, '#8495a5');
  }
}
