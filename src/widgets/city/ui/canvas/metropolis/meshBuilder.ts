import { BufferGeometry, Float32BufferAttribute, type Color } from 'three';

export type Point = [x: number, y: number, z: number];

export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly colors: number[] = [];

  get vertexCount() {
    return this.positions.length / 3;
  }

  triangle(a: Point, b: Point, c: Point, first: Color, second = first, third = first) {
    this.positions.push(...a, ...b, ...c);
    this.colors.push(first.r, first.g, first.b, second.r, second.g, second.b, third.r, third.g, third.b);
  }

  quad(a: Point, b: Point, c: Point, d: Point, near: Color, far = near) {
    this.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.colors.push(near.r, near.g, near.b, near.r, near.g, near.b, far.r, far.g, far.b,
      near.r, near.g, near.b, far.r, far.g, far.b, far.r, far.g, far.b);
  }

  box(x: number, y: number, z: number, width: number, height: number, depth: number, color: Color) {
    const left = x - width / 2;
    const right = x + width / 2;
    const front = z + depth / 2;
    const back = z - depth / 2;
    const top = y + height;
    this.quad([left, y, front], [right, y, front], [right, top, front], [left, top, front], color);
    const side = color.clone().multiplyScalar(0.81);
    this.quad([left, y, back], [left, y, front], [left, top, front], [left, top, back], side);
    this.quad([right, y, front], [right, y, back], [right, top, back], [right, top, front], side);
    this.quad([right, y, back], [left, y, back], [left, top, back], [right, top, back], side);
    this.quad([left, top, front], [right, top, front], [right, top, back], [left, top, back],
      color.clone().multiplyScalar(1.18));
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingSphere();
    return geometry;
  }
}
