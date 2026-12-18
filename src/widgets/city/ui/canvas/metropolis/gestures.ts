import { MathUtils } from 'three';
import { partnerOf, type Interaction } from './interactions';
import type { WalkingResident } from './pedestrianSpacing';

export function speaker(event: Interaction, time: number) {
  const turn = Math.floor((time - event.start) / event.turnSeconds);
  if (event.third === undefined) {
    return turn % 2 === 0 ? event.first : event.second;
  }
  return [event.first, event.second, event.third][turn % 3];
}

export function gestureFor(walker: WalkingResident, walkers: readonly WalkingResident[],
  events: readonly Interaction[], time: number) {
  const event = events.find((item) => partnerOf(item, walker.id) !== undefined);
  if (!event) {
    return;
  }
  const talking = speaker(event, time);
  const speaking = talking === walker.id;
  const partnerId = speaking ? partnerOf(event, walker.id) : talking;
  const partner = walkers.find(({ id }) => id === partnerId);
  if (!partner) {
    return;
  }

  const { pose } = walker;
  const facing = Math.atan2(pose.z - partner.pose.z, partner.pose.x - pose.x);
  const angle = facing - pose.heading;
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
  const effort = event.expressiveness[walker.id];
  const waving = event.kind === 'wave';
  const replying = waving && walker.id !== event.first;
  const delay = replying ? 0.18 + (1 - effort) * 0.22 : 0;
  const elapsed = time - event.start - delay;
  const edge = Math.min(elapsed, event.end - time);
  const blend = MathUtils.smoothstep(edge, 0, 0.32);
  const rhythm = 0.5 + 0.5 * Math.sin(elapsed * (6 + effort * 4));
  const glance = waving || event.place === 'bench' || event.kind === 'walk';
  const limitedTurn = glance ? MathUtils.clamp(turn, -0.47, 0.47) : turn;
  const heading = pose.heading + limitedTurn * blend;
  if (replying && effort < 0.38) {
    return { heading, lift: 0, nod: blend * rhythm };
  }
  if (waving) {
    return { heading, lift: blend * (0.56 + 0.24 * effort + 0.2 * rhythm), nod: 0 };
  }
  if (speaking) {
    return { heading, lift: blend * (0.28 + 0.14 * effort + 0.25 * rhythm), nod: 0 };
  }
  return { heading, lift: 0, nod: blend * rhythm };
}
