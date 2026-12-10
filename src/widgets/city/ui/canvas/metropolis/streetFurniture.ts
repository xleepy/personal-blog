import { Color } from 'three';
import type { MeshBuilder, Point } from './meshBuilder';
import { SIDEWALK_Y, type Direction } from './street';

export function cafeFurniture({ shopCenter, front }: { shopCenter: number; front: number }) {
  const z = front + 0.23;
  return {
    table: { x: shopCenter, z },
    left: { x: shopCenter - 0.49, z },
    right: { x: shopCenter + 0.49, z },
  };
}

export function buildCafeFurniture(body: MeshBuilder, { table, left, right }: ReturnType<typeof cafeFurniture>, timber: Color, metal: Color) {
  body.box(table.x, SIDEWALK_Y, table.z, 0.045, 0.22, 0.045, metal);
  body.box(table.x, SIDEWALK_Y + 0.22, table.z, 0.34, 0.03, 0.30, timber);
  for (const chair of [left, right]) {
    const side = Math.sign(chair.x - table.x);
    // Keep the front of the chair clear for a visitor stepping backwards into it.
    for (const legX of [-0.014, 0.06]) {
      for (const legZ of [-0.066, 0.066]) {
        body.box(chair.x + side * legX, SIDEWALK_Y, chair.z + legZ, 0.024, 0.112, 0.024, metal);
      }
    }
    body.box(chair.x, SIDEWALK_Y + 0.112, chair.z, 0.16, 0.026, 0.16, timber);
    body.box(chair.x + side * 0.08, SIDEWALK_Y + 0.112, chair.z, 0.025, 0.20, 0.16, timber);
  }
}

export function buildBench(body: MeshBuilder, { position: [x, ground, z], backDirection, seat, supports, snow }: {
  position: Point;
  backDirection: Direction;
  seat: Color;
  supports: Color;
  snow?: MeshBuilder;
}) {
  const back = z + backDirection * 0.093;
  for (const offset of [-0.07, 0, 0.07]) {
    body.box(x, ground + 0.112, z + offset, 0.67, 0.026, 0.061, seat);
  }
  for (const rise of [0.156, 0.217]) {
    body.box(x, ground + rise, back, 0.67, 0.05, 0.033, seat);
  }
  snow?.box(x, ground + 0.267, back, 0.676, 0.017, 0.043, new Color('#dce7ed'));
  for (const leg of [-0.245, 0.245]) {
    body.box(x + leg, ground, z, 0.043, 0.112, 0.17, supports);
    body.box(x + leg, ground + 0.09, back + backDirection * 0.022, 0.026, 0.167, 0.019, supports);
  }
}

export function buildLitterBin(body: MeshBuilder, [x, ground, z]: Point, timber: Color, metal: Color) {
  body.box(x, ground, z, 0.145, 0.27, 0.145, metal);
  for (const offset of [-0.05, 0, 0.05]) {
    body.box(x + offset, ground + 0.027, z + 0.074, 0.038, 0.185, 0.009, timber);
  }
  body.box(x, ground + 0.27, z, 0.165, 0.022, 0.165, metal);
}
