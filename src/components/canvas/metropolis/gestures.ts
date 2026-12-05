import { MathUtils } from 'three';
import { partnerOf, type Interaction } from './interactions';
import type { WalkingResident } from './pedestrianSpacing';

export function speaker(event: Interaction, time: number) {
  const turn = Math.floor((time - event.start) / 1.15);
  return turn % 2 === 0 ? event.first : event.second;
}

export function gestureFor(walker: WalkingResident, walkers: readonly WalkingResident[],
  events: readonly Interaction[], time: number, reducedMotion: boolean) {
  const event = events.find((item) => partnerOf(item, walker.id) !== undefined);
  if (!event) {
    return;
  }
  const partner = walkers.find(({ id }) => id === partnerOf(event, walker.id));
  if (!partner) {
    return;
  }

  const { pose } = walker;
  const facing = Math.atan2(pose.z - partner.pose.z, partner.pose.x - pose.x);
  const angle = facing - pose.heading;
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
  const elapsed = time - event.start;
  const edge = Math.min(elapsed, event.end - time);
  const blend = reducedMotion ? 1 : MathUtils.smoothstep(edge, 0, 0.32);
  const rhythm = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(elapsed * 8);
  const waving = event.kind === 'wave';
  const speaking = speaker(event, time) === walker.id;
  const seated = event.place === 'bench';
  const limitedTurn = waving || seated ? MathUtils.clamp(turn, -0.47, 0.47) : turn;
  const heading = pose.heading + limitedTurn * blend;
  if (waving) {
    return { heading, lift: blend * (0.8 + 0.2 * rhythm), nod: 0 };
  }
  if (speaking) {
    return { heading, lift: blend * (0.34 + 0.25 * rhythm), nod: 0 };
  }
  return { heading, lift: 0, nod: blend * rhythm };
}
