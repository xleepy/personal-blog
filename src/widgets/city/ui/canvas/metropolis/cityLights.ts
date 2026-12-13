import type { Color } from 'three';
import { MeshBuilder, type Point } from './meshBuilder';

export type Lamp = { kind: 'park' | 'street' | 'shop' | 'shelter'; x: number; y: number; z: number; color: Color };

// Keep the light source at the centre of its glowing box. Decorative details
// such as skyline beacons share this mesh without lighting the street.
export class CityLights extends MeshBuilder {
  readonly lamps: Lamp[] = [];

  lamp(kind: Lamp['kind'], [x, y, z]: Point, size: [width: number, height: number, depth: number], color: Color) {
    const [width, height, depth] = size;
    this.box(x, y, z, width, height, depth, color);
    this.lamps.push({ kind, x, y: y + height / 2, z, color });
  }
}
