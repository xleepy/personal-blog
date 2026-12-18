import { Color, Object3D, type InstancedMesh } from 'three';

export type Position = [along: number, height: number, across: number];
export type Paint = string | Color;
export type Actor = { x: number; z: number; heading: number; height: number };
export type AddPart = (position: Position, size: Position, paint: Paint, lean?: number, lamp?: boolean) => void;

// Join two points in the actor's side view, overlapping slightly at the joint.
export function limb(part: AddPart, start: Position, end: Position, width: number, paint: Paint) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  part([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, (start[2] + end[2]) / 2],
    [width, Math.hypot(dx, dy) + 0.009, width], paint, Math.atan2(-dx, dy));
}

export function createPartPainter() {
  const transform = new Object3D();
  const color = new Color();

  return (mesh: InstancedMesh, tint: Color) => {
    let count = 0;
    const place = ({ x, z, heading, height }: Actor): AddPart => {
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      return ([along, y, across], [width, h, depth], paint, lean = 0, lamp = false) => {
        transform.position.set(x + along * cos + across * sin, height + y, z - along * sin + across * cos);
        transform.rotation.set(0, heading, lean, 'YXZ');
        transform.scale.set(width, h, depth);
        transform.updateMatrix();
        mesh.setMatrixAt(count, transform.matrix);
        color.set(paint);
        mesh.setColorAt(count, lamp ? color : color.multiply(tint));
        count += 1;
      };
    };

    return {
      place,
      commit() {
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
          mesh.instanceColor.needsUpdate = true;
        }
      },
    };
  };
}
