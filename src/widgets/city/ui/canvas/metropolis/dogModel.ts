import { Color } from 'three';
import { limb, type Actor, type AddPart, type Position } from './actorPainter';
import type { ParkVisitor } from './parkVisitors';
import { DOG_STRIDE_SCALE, limbJoint, walkingFoot } from './walkingGait';

// Body, chest, head, muzzle, nose, collar, tail, two ears, four jointed legs with paws and leash.
export const DOG_PARTS = 22;

type Dog = Extract<ParkVisitor, { kind: 'dog' }>['dog'];

export function drawDog(place: (actor: Actor) => AddPart, dog: Dog, time: number) {
  const { phase, stride, hand } = dog;
  const part = place(dog);
  const fur = '#ce7737';
  const dark = '#542f23';
  const cream = '#fff0d4';
  const bounce = 0.012 * Math.sin(phase) ** 2 * stride;
  const shoulder = 0.115 + bounce;
  const sniff = (1 - stride) * (0.035 + 0.015 * Math.sin(time * 7) + dog.sniff * 0.047);
  const head = shoulder + 0.059 - sniff;
  part([0, shoulder, 0], [0.20, 0.091, 0.098], fur);
  part([0.081, shoulder, 0], [0.06, 0.097, 0.101], cream);
  part([0.11, head, 0], [0.10, 0.095, 0.102], fur, -sniff * 6);
  part([0.163, head - 0.018, 0], [0.058, 0.048, 0.07], cream);
  part([0.193, head - 0.009, 0], [0.02, 0.024, 0.045], dark);
  part([0.086, shoulder + 0.032, 0], [0.026, 0.068, 0.108], '#11788c', 0.38);
  part([-0.127, shoulder + 0.044, 0], [0.035, 0.11, 0.034], fur, 0.72 + Math.sin(time * 10) * 0.39);
  const cos = Math.cos(dog.heading);
  for (const side of [-1, 1]) {
    part([0.083, head + 0.005, side * 0.05], [0.056, 0.074, 0.018], dark, -0.29);
    const across = side * 0.03;
    // Shade the far legs so the two strides remain distinct when they overlap.
    const legFur = new Color(fur).multiplyScalar(0.8 + 0.2 * side * cos);
    for (const end of [-1, 1]) {
      // A trotting dog moves the front paw and opposite hind paw together.
      const diagonal = end === side ? 1 : -1;
      const step = walkingFoot(phase, diagonal);
      const lift = step.lift * stride;
      const paw = end * 0.096 + step.along * DOG_STRIDE_SCALE * stride;
      const root: Position = [end * 0.08, shoulder, across];
      const ankle: Position = [paw, lift + 0.016, across];
      const bend = end === 1 ? 'backward' : 'forward';
      const joint = limbJoint(root, ankle, 0.116, bend);
      limb(part, root, joint, 0.033, legFur);
      limb(part, joint, ankle, 0.026, legFur);
      part([paw + 0.004, lift + 0.01, across], [0.038, 0.02, 0.032], legFur);
    }
  }
  const dx = dog.x + 0.086 * cos - hand.x;
  const dz = dog.z - 0.086 * Math.sin(dog.heading) - hand.z;
  const length = Math.hypot(dx, dz);
  const rise = 0.26 - shoulder - 0.032;
  const leash = place({ ...hand, height: dog.height, heading: Math.atan2(-dz, dx) });
  leash([length / 2, 0.26 - rise / 2, 0], [Math.hypot(length, rise), 0.011, 0.011], dark, -Math.atan2(rise, length));
}
