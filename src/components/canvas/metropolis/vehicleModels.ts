import type { Color } from 'three';
import type { AddPart } from './actorPainter';
import type { Bus, Car, Vehicle } from './traffic';
import { BUS_HALF_LENGTH, BUS_STOP, BUS_WIDTH } from './transit';

const CAR_PAINT = ['#68878d', '#a16b62', '#aab4ba', '#747b9c', '#9d8d72', '#59747b'];
const TURN_SIGNAL_PAINT = '#ffb452';

export const CAR_PARTS = 13;
export const BUS_PARTS = 27;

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

function drawBus(part: AddPart, bus: Bus, headlamps: number, lampPaint: Color) {
  const halfWidth = BUS_WIDTH / 2;
  const length = BUS_HALF_LENGTH * 2 - 0.036;
  const teal = '#428c85';
  const cream = '#e4dac1';
  const glass = '#354e61';
  part([0, 0.11, 0], [length - 0.14, 0.12, BUS_WIDTH - 0.06], '#384752');
  part([0, 0.30, 0], [length, 0.34, BUS_WIDTH], teal);
  part([0, 0.47, 0], [length - 0.04, 0.17, BUS_WIDTH - 0.016], cream);
  part([-0.07, 0.565, 0], [length - 0.22, 0.055, BUS_WIDTH - 0.063], cream);
  part([length / 2 - 0.005, 0.442, 0], [0.023, 0.134, BUS_WIDTH - 0.095], glass);
  part([length / 2 - 0.025, 0.532, 0], [0.017, 0.040, 0.29], '#ffd481', 0, true);
  part([-length / 2 + 0.005, 0.445, 0], [0.021, 0.104, 0.46], glass);

  for (const side of [-1, 1]) {
    const across = side * halfWidth;
    part([-0.13, 0.447, across], [1.86, 0.126, 0.018], glass);
    for (const pillar of [-0.62, -0.12, 0.39]) {
      part([pillar, 0.447, across], [0.032, 0.128, 0.025], cream);
    }
    for (const axle of [-0.81, 0.75]) {
      part([axle, 0.101, side * (halfWidth - 0.029)], [0.215, 0.202, 0.081], '#252f39');
    }
    part([length / 2 + 0.008, 0.23, side * 0.23], [0.017, 0.055, 0.122], lampPaint, 0, headlamps > 0.2);
    part([-length / 2 - 0.008, 0.24, side * 0.24], [0.017, 0.060, 0.115],
      bus.braking ? '#ff725c' : '#9d5a58', 0, bus.braking || headlamps > 0.4);
  }

  const door = BUS_STOP.doorOffset;
  const panelOffset = bus.visit.phase === 'stopped' ? 0.15 : 0.079;
  part([door, 0.328, halfWidth + 0.009], [0.37, 0.384, 0.022], '#26343d');
  for (const side of [-1, 1]) {
    part([door + side * panelOffset, 0.345, halfWidth + 0.022], [0.126, 0.334, 0.017], '#5f7c83');
  }
  part([door, 0.146, halfWidth - 0.003], [0.32, 0.037, 0.11], '#b6a36f');
}

export function drawVehicle(part: AddPart, vehicle: Vehicle, headlamps: number, lampPaint: Color, indicating = false) {
  if (vehicle.kind === 'bus') {
    drawBus(part, vehicle, headlamps, lampPaint);
  } else {
    drawCar(part, vehicle, headlamps, lampPaint, indicating);
  }
}
