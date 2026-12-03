import { SIDEWALK_Y, STREET_END, streetDepth } from './street';

export const BUS_HALF_LENGTH = 1.25;
export const BUS_WIDTH = 0.66;
export const BUS_STOP = {
  direction: 1,
  x: 4.05,
  doorOffset: 0.72,
  signOffset: 2.64,
  dwellSeconds: 5,
} as const;

export const BUS_STOP_DISTANCE = STREET_END + BUS_STOP.direction * (BUS_STOP.x - BUS_STOP.doorOffset);

export const BUS_STOP_PASSENGERS = [
  { along: -0.37, outward: 2.25, heading: 1.4 },
  { along: -0.95, outward: 2.39, heading: 1.8 },
  { along: -1.52, outward: 2.24, heading: 1.15 },
].map(({ along, outward, heading }) => {
  const x = BUS_STOP.x + along;
  return { x, z: streetDepth(x) + outward, height: SIDEWALK_Y, heading, stride: 0, phase: 0 };
});
