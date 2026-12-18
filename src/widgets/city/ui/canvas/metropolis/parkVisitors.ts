import { MathUtils } from 'three';
import { preference } from './choices';
import { parkPathDepth, parkWalkerPose, PARK_WALKWAY_Y, PATH_SHRUBS } from './parkRoutes';
import { WALK_RAMP } from './street';
import { DOG_STRIDE_SCALE, walkingPhase } from './walkingGait';

// The runner can pass the dog and its owner on the far side of the central path.
export const PARK_VISITS = [
  { kind: 'dog', start: -11.3, end: 9.5, pace: 0.64, rest: 2.4, offset: 13.6, laneOffset: 0.17, minimumActivity: 0.4 },
  { kind: 'run', start: -10.2, end: 8.3, pace: 1.24, rest: 2.55, offset: 9.8, laneOffset: -0.24, minimumActivity: 0.7 },
] as const;

const [owner, runner] = PARK_VISITS;
const leg = (owner.end - owner.start) / owner.pace + WALK_RAMP + owner.rest;
const SNIFF_SECONDS = 3.5;
const delay = SNIFF_SECONDS + WALK_RAMP;
const lap = leg * 2 + delay;

function sniffStart(x: number) {
  // Leave the dog in view between the two people while the lead is extended.
  return leg + (owner.end - x - 0.64) / owner.pace - owner.offset;
}

function chooseShrub(seed: number, turn: number) {
  const first = Math.floor(preference(seed, 0, turn, 'route') * PATH_SHRUBS.length);
  const start = turn * lap;
  for (let index = 0; index < PATH_SHRUBS.length; index++) {
    const bush = PATH_SHRUBS[(first + index) % PATH_SHRUBS.length];
    const arrival = start + sniffStart(bush);
    // The dog's detour crosses the runner's lane. Reserve it from halfway
    // through braking until halfway through the restart, including the stop.
    const enter = parkWalkerPose(runner, arrival + WALK_RAMP / 2, parkPathDepth).x - bush;
    const exit = parkWalkerPose(runner, arrival + delay + WALK_RAMP / 2, parkPathDepth).x - bush;
    if (enter * exit > 0 && Math.min(Math.abs(enter), Math.abs(exit)) > 0.39) {
      return bush;
    }
  }
  return PATH_SHRUBS[first];
}

function dogStop(seed: number, time: number, previous?: Stop): Stop {
  const turn = Math.floor((time + owner.offset) / lap);
  const clock = time - turn * lap;
  const bush = previous?.turn === turn ? previous.bush : chooseShrub(seed, turn);
  const elapsed = clock - sniffStart(bush);
  const visit = preference(seed, 0, turn, 'meet') > 0.45;
  return { bush, elapsed, visit, clock, turn };
}

type Stop = { bush: number; elapsed: number; visit: boolean; clock: number; turn: number };

// Integrate the same linear braking and acceleration ramps as a normal walk.
// Outside the stop the regular gait, including both end turns, is unchanged.
function pauseWalk({ elapsed, clock }: Stop) {
  if (elapsed < 0) {
    return { time: clock, stride: 1 };
  }
  if (elapsed > SNIFF_SECONDS + 2 * WALK_RAMP) {
    return { time: clock - delay, stride: 1 };
  }
  const brake = Math.max(0, WALK_RAMP - elapsed);
  const restart = Math.max(0, elapsed - WALK_RAMP - SNIFF_SECONDS);
  const arrival = clock - elapsed + WALK_RAMP / 2;
  return {
    time: arrival + (restart ** 2 - brake ** 2) / (2 * WALK_RAMP),
    stride: (brake + restart) / WALK_RAMP,
  };
}

export function parkVisitor(index: number, time: number, stop?: Stop) {
  const walk = PARK_VISITS[index];
  const clock = stop ? pauseWalk(stop) : { time, stride: 1 };
  const path = parkWalkerPose(walk, clock.time, parkPathDepth);
  const pose = { ...path, height: PARK_WALKWAY_Y };
  if (walk.kind === 'run') {
    const turn = path.turnAngle % Math.PI;
    const stretch = MathUtils.smoothstep(Math.sin(turn), 0, 0.74);
    return { kind: walk.kind, pose, stretch };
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
    sniff: 0,
  };

  if (stop && clock.stride < 1) {
    const rest = stop.elapsed - WALK_RAMP;
    const edge = Math.min(rest, SNIFF_SECONDS - rest);
    const reach = MathUtils.smoothstep(edge, -WALK_RAMP, 0.75);
    const glance = MathUtils.smoothstep(1 - Math.abs(rest - 2.25), 0, 1);
    pose.stride = clock.stride;
    pose.heading += 0.78 * (glance - reach);
    dog.hand.x = x + 0.105 * Math.cos(pose.heading) + side * Math.sin(pose.heading);
    dog.hand.z = z - 0.105 * Math.sin(pose.heading) + side * Math.cos(pose.heading);
    const approach = rest < SNIFF_SECONDS / 2;
    // Two paw cycles each way keep the gait continuous on rejoining the walk.
    const steps = approach ? reach : 2 - reach;
    dog.phase += Math.PI * 4 * steps;
    dog.x = MathUtils.lerp(dog.x, stop.bush, reach);
    dog.z = MathUtils.lerp(dog.z, parkPathDepth(stop.bush) - 0.46, reach);
    dog.heading = MathUtils.lerp(dog.heading, Math.PI * 0.32, reach);
    dog.sniff = MathUtils.smoothstep(edge, 0.4, 0.95);
    dog.stride = Math.max(clock.stride, Math.sin(Math.PI * reach));
  }

  return { kind: walk.kind, pose, dog, stop };
}

export type ParkVisitor = ReturnType<typeof parkVisitor>;

export function getParkVisitors(previous: readonly ParkVisitor[], activity: number, time: number, seed = 0) {
  const visitors: ParkVisitor[] = [];
  for (const [index, walk] of PARK_VISITS.entries()) {
    const active = previous.find(({ kind }) => kind === walk.kind);
    const wanted = activity >= walk.minimumActivity;
    if (!active && !wanted) {
      continue;
    }
    const stop = walk.kind === 'dog' ? dogStop(seed, time, active?.stop) : undefined;
    const visitor = parkVisitor(index, time, stop);
    const turning = visitor.pose.stride === 0 && (visitor.pose.x === walk.start || visitor.pose.x === walk.end);
    const visible = time === 0 || turning ? wanted : active;
    if (visible) {
      visitors.push(visitor);
    }
  }
  return visitors;
}
