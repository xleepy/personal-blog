import type { Color } from 'three';
import type { MeshBuilder, Point } from './meshBuilder';
import type { Direction } from './street';

export function buildBench(body: MeshBuilder, { position: [x, ground, z], backDirection, seat, supports }: {
  position: Point;
  backDirection: Direction;
  seat: Color;
  supports: Color;
}) {
  body.box(x, ground + 0.093, z, 0.67, 0.045, 0.205, seat);
  body.box(x, ground + 0.156, z + backDirection * 0.093, 0.67, 0.105, 0.033, seat);
  for (const leg of [-0.245, 0.245]) {
    body.box(x + leg, ground, z, 0.043, 0.112, 0.17, supports);
  }
}
