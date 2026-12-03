import type { Color } from 'three';
import type { AddPart } from './actorPainter';
import type { Bus, Car, Vehicle } from './traffic';
import { BUS_DOOR, BUS_HALF_LENGTH, BUS_WIDTH } from './transit';

const CAR_PAINT = ['#68878d', '#a16b62', '#aab4ba', '#747b9c', '#9d8d72', '#59747b'];
const TURN_SIGNAL_PAINT = '#ffb452';
const DOOR_REAR_X = BUS_DOOR.along - BUS_DOOR.width / 2;
const DOOR_FRONT_X = BUS_DOOR.along + BUS_DOOR.width / 2;

export const CAR_PARTS = 13;
export const BUS_PARTS = 31;

function drawCar(part: AddPart, car: Car, headlamps: number, lampPaint: Color, indicating = false) {
  const van = car.paint === 2;
  const bodyLength = van ? 1.28 : 1.10;
  const top = van ? 0.37 : 0.29;
  const paint = CAR_PAINT[car.paint];
  part([0, 0.154, 0], [bodyLength, 0.145, 0.48], paint);
  part([-0.04, top - 0.05, 0], [van ? 0.73 : 0.51, 0.16, 0.428], paint);
  part([van ? 0.32 : 0.238, top - 0.045, 0], [0.072, 0.103, 0.37], '#3c596c', -0.37);
  for (const side of [-1, 1]) {
    part([-0.01, top - 0.051, side * 0.216], [van ? 0.53 : 0.39, 0.078, 0.008], '#354b59');
    for (const axle of [-1, 1]) {
      part([axle * bodyLength * 0.31, 0.073, side * 0.228], [0.159, 0.146, 0.078], '#252f39');
    }
    const turnLight = indicating && side === 1;
    const frontPaint = turnLight ? TURN_SIGNAL_PAINT : lampPaint;
    const frontLit = turnLight || headlamps > 0.2;
    part([bodyLength / 2 + 0.006, 0.166, side * 0.16], [0.016, 0.041, 0.085], frontPaint, 0, frontLit);
    const brakePaint = car.braking ? '#ff725c' : '#9d5a58';
    const tailPaint = turnLight ? TURN_SIGNAL_PAINT : brakePaint;
    const tailLit = turnLight || car.braking || headlamps > 0.4;
    part([-bodyLength / 2 - 0.006, 0.17, side * 0.17], [0.018, 0.042, 0.08], tailPaint, 0, tailLit);
  }
}

function drawBusLayer(part: AddPart, { length, base, top, color }: {
  length: number;
  base: number;
  top: number;
  color: string;
}) {
  const y = (base + top) / 2;
  const height = top - base;
  const innerWidth = BUS_WIDTH - BUS_DOOR.recess;
  part([0, y, -BUS_DOOR.recess / 2], [length, height, innerWidth], color);

  const across = (BUS_WIDTH - BUS_DOOR.recess) / 2;
  for (const [from, to] of [[-length / 2, DOOR_REAR_X], [DOOR_FRONT_X, length / 2]]) {
    part([(from + to) / 2, y, across], [to - from, height, BUS_DOOR.recess], color);
  }
}

function drawBus(part: AddPart, bus: Bus, headlamps: number, lampPaint: Color) {
  const halfWidth = BUS_WIDTH / 2;
  const length = BUS_HALF_LENGTH * 2 - 0.036;
  const teal = '#428c85';
  const cream = '#e4dac1';
  const glass = '#354e61';
  part([0, BUS_DOOR.sill - 0.05, 0], [length - 0.14, 0.10, BUS_WIDTH - 0.06], '#384752');
  drawBusLayer(part, { length, base: BUS_DOOR.sill, top: 0.47, color: teal });
  drawBusLayer(part, { length, base: 0.47, top: BUS_DOOR.header, color: cream });
  part([0, BUS_DOOR.header + 0.028, 0], [length - 0.064, 0.056, BUS_WIDTH - 0.025], cream);
  part([length / 2 - 0.005, 0.585, 0], [0.023, 0.192, BUS_WIDTH - 0.095], glass);
  part([length / 2 - 0.019, 0.707, 0], [0.031, 0.040, 0.29], '#ffd481', 0, true);
  part([-length / 2 + 0.005, 0.590, 0], [0.021, 0.163, 0.46], glass);

  for (const side of [-1, 1]) {
    const across = side * halfWidth;
    const windowFrom = -1.06;
    const windowTo = side === 1 ? DOOR_REAR_X - 0.039 : 0.83;
    part([(windowFrom + windowTo) / 2, 0.59, across], [windowTo - windowFrom, 0.176, 0.018], glass);
    for (const pillar of [-0.62, -0.12, 0.39]) {
      part([pillar, 0.59, across], [0.032, 0.176, 0.025], cream);
    }
    for (const axle of [-0.81, DOOR_REAR_X - 0.13]) {
      part([axle, 0.101, side * (halfWidth - 0.029)], [0.215, 0.202, 0.081], '#252f39');
    }
    part([length / 2 + 0.008, 0.23, side * 0.23], [0.017, 0.055, 0.122], lampPaint, 0, headlamps > 0.2);
    part([-length / 2 - 0.008, 0.24, side * 0.24], [0.017, 0.060, 0.115],
      bus.braking ? '#ff725c' : '#9d5a58', 0, bus.braking || headlamps > 0.4);
  }

  const doorHeight = BUS_DOOR.header - BUS_DOOR.sill;
  const doorY = (BUS_DOOR.header + BUS_DOOR.sill) / 2;
  const panelWidth = BUS_DOOR.width / 2 - 0.012;
  const openOffset = (BUS_DOOR.width + panelWidth) / 2 + 0.006;
  const panelOffset = bus.visit.phase === 'stopped' ? openOffset : BUS_DOOR.width / 4;
  part([BUS_DOOR.along, doorY, halfWidth - BUS_DOOR.recess + 0.004], [BUS_DOOR.width, doorHeight, 0.012], '#28363f');
  for (const side of [-1, 1]) {
    part([BUS_DOOR.along + side * panelOffset, doorY, halfWidth + 0.019], [panelWidth, doorHeight - 0.018, 0.020], '#5f7c83');
  }
  part([BUS_DOOR.along, BUS_DOOR.sill - 0.013, halfWidth - BUS_DOOR.recess / 2], [BUS_DOOR.width, 0.030, BUS_DOOR.recess], '#b6a36f');
}

export function drawVehicle(part: AddPart, vehicle: Vehicle, headlamps: number, lampPaint: Color, indicating = false) {
  if (vehicle.kind === 'bus') {
    drawBus(part, vehicle, headlamps, lampPaint);
  } else {
    drawCar(part, vehicle, headlamps, lampPaint, indicating);
  }
}
