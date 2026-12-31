import { MathUtils } from 'three';
import { limb, type AddPart, type Position } from './actorPainter';
import type { Outfit } from './appearance';
import type { VisibleResident } from './residentMotion';
import { limbJoint, walkingFoot } from './walkingGait';

// The same person keeps their silhouette and colours as the weather changes.
const LOOKS = [
  { hair: '#ae512d', cut: 'bob', skin: '#edb58b', bag: 'tote', height: 1, width: 0.134 },
  { hair: '#33252a', cut: 'cap', skin: '#915636', bag: 'pack', height: 1.08, width: 0.15 },
  { hair: '#c6c1b9', cut: 'bun', skin: '#dfac87', bag: 'none', height: 0.94, width: 0.145 },
  { hair: '#302930', cut: 'crop', skin: '#c6865c', bag: 'none', height: 1.12, width: 0.141 },
  { hair: '#503535', cut: 'bob', skin: '#784932', bag: 'pack', height: 1.03, width: 0.128 },
  { hair: '#d79a56', cut: 'crop', skin: '#f2c39d', bag: 'none', height: 0.98, width: 0.156 },
  { hair: '#33272d', cut: 'bun', skin: '#d39767', bag: 'tote', height: 1.06, width: 0.13 },
] as const;
const WARDROBES = [
  { shirt: '#48a59c', coat: '#226e76', raincoat: '#268b92', accent: '#f6b536', trousers: '#374457' },
  { shirt: '#cf6440', coat: '#344d6a', raincoat: '#d56639', accent: '#94af70', trousers: '#364256' },
  { shirt: '#b199c6', coat: '#85649a', raincoat: '#9176b3', accent: '#f2dfbf', trousers: '#504956' },
  { shirt: '#e4aa4d', coat: '#ab5539', raincoat: '#e6a937', accent: '#4c7795', trousers: '#384752' },
  { shirt: '#94ad73', coat: '#53765a', raincoat: '#748e52', accent: '#dc775a', trousers: '#55484a' },
];
type Look = (typeof LOOKS)[number];
export type WalkerAction = {
  bend?: number;
  stretch?: number;
  shoppingBag?: boolean;
  browsing?: number;
  sip?: number;
  waiting?: number;
  wind?: number;
  windAlong?: number;
  running?: boolean;
};

type Pose = WalkerAction & {
  gesture?: VisibleResident['gesture'];
  sit?: number;
  phase: number;
  stride: number;
  index: number;
  outfit: Outfit;
  umbrella?: { paint: AddPart; opening: number };
  carrying?: boolean;
  walkingDog?: boolean;
  hands?: { left?: Position; right?: Position };
};

// Upper bound for torso, head and winter layers, bag, two articulated
// arms and legs, umbrella, watch and handheld accessories.
export const WALKER_PARTS = 36;

function drawHead(part: AddPart, look: Look, { shoulder, nod, hood, winter, clothing, accent }: {
  shoulder: number; nod: number; hood: boolean; winter: boolean; clothing: string; accent: string;
}) {
  const x = 0.014 + nod * 0.022;
  const y = shoulder + 0.077 - nod * 0.012;
  const tilt = -nod * 0.24;
  part([0.012, shoulder + 0.024, 0], [0.046, 0.034, 0.048], look.skin);
  part([x, y, 0], [0.086, 0.094, 0.091], look.skin, tilt);
  if (hood) {
    part([x - 0.041, y + 0.004, 0], [0.081, 0.118, 0.123], clothing, tilt);
    part([x, y + 0.051, 0], [0.108, 0.035, 0.123], clothing, tilt);
    return;
  }

  const long = look.cut === 'bob';
  const length = long ? 0.099 : 0.054;
  part([x - 0.038, y + 0.049 - length / 2, 0], [0.044, length, 0.105], look.hair, tilt - 0.17);
  if (long) {
    for (const side of [-1, 1]) {
      part([x - 0.013, y - 0.005, side * 0.05], [0.049, 0.095, 0.024], look.hair, tilt - 0.24);
    }
  }
  if (winter) {
    part([x, y + 0.041, 0], [0.12, 0.029, 0.128], accent, tilt);
    part([x - 0.004, y + 0.066, 0], [0.099, 0.035, 0.105], accent, tilt);
    if (long) {
      part([x - 0.011, y + 0.094, 0], [0.034, 0.034, 0.034], accent, 0.45);
    }
    return;
  }
  if (look.cut === 'cap') {
    part([x, y + 0.046, 0], [0.108, 0.05, 0.111], '#344563', tilt);
    part([x + 0.06, y + 0.028, 0], [0.063, 0.011, 0.106], '#344563', tilt);
    return;
  }
  part([x, y + 0.044, 0], [0.106, 0.041, 0.11], look.hair, tilt + 0.1);
  if (look.cut === 'bun') {
    part([x - 0.062, y + 0.061, 0], [0.054, 0.052, 0.054], look.hair, 0.52);
  }
}

function drawBag(part: AddPart, bag: Look['bag'], shoulder: number, sit: number, swing: number) {
  if (bag === 'pack') {
    // Slide the pack alongside the seat to leave room for the backrest.
    const x = MathUtils.lerp(-0.076, 0, sit);
    const z = -0.15 * sit;
    const y = shoulder - 0.048 - sit * 0.045;
    if (sit < 1) {
      const thickness = 0.014 * (1 - sit);
      for (const side of [-1, 1]) {
        part([0, shoulder + 0.018, side * 0.047], [0.124, thickness, thickness], '#53663e');
      }
    }
    part([x, y, z], [0.065, 0.13, 0.115], '#718950');
    part([x - 0.026, y + 0.025, z], [0.026, 0.052, 0.12], '#9bab68');
  } else if (bag === 'tote') {
    const z = -0.122;
    const x = -0.017 - swing * 0.023;
    part([0, shoulder, -0.095], [0.019, 0.017, 0.069], '#bc9165');
    limb(part, [0, shoulder, z], [x, shoulder - 0.111, z], 0.015, '#bc9165');
    part([x, shoulder - 0.145, z], [0.106, 0.097, 0.042], '#f1d8a9', -swing * 0.12);
  }
}

function drawArm(part: AddPart, start: Position, { swing, sit, lift, grip, reach = 1, sleeve, short, clothing, skin }: {
  swing: number; sit: number; lift: number; grip?: Position; reach?: number;
  sleeve: number; short: boolean; clothing: string; skin: string;
}) {
  const [, y, z] = start;
  const rest = MathUtils.lerp(-0.19 - swing * 0.58, -0.24, sit);
  const angle = rest + lift * 2.55;
  const forearm = angle + MathUtils.lerp(0.36, 1.27, sit) + lift * 0.6;
  const elbow: Position = [0.084 * Math.sin(angle), y - 0.084 * Math.cos(angle), z];
  const palm: Position = [elbow[0] + 0.082 * Math.sin(forearm), elbow[1] - 0.082 * Math.cos(forearm), z];
  if (grip) {
    const joint = limbJoint(start, grip, 0.166, 'backward');
    elbow[0] = MathUtils.lerp(elbow[0], joint[0], reach);
    elbow[1] = MathUtils.lerp(elbow[1], joint[1], reach);
    elbow[2] = MathUtils.lerp(z, grip[2], reach * 0.5);
    palm[0] = MathUtils.lerp(palm[0], grip[0], reach);
    palm[1] = MathUtils.lerp(palm[1], grip[1], reach);
    palm[2] = MathUtils.lerp(z, grip[2], reach);
  }
  limb(part, start, elbow, sleeve, clothing);
  limb(part, elbow, palm, sleeve * 0.86, short ? skin : clothing);
  part(palm, [0.034, 0.038, 0.034], skin);
  return palm;
}

const ANKLE_HEIGHT = 0.028;

function bentTorso(part: AddPart, hips: number, bend: number): AddPart {
  if (!bend) {
    return part;
  }
  const pitch = bend * 0.96;
  const cos = Math.cos(pitch);
  const sin = Math.sin(pitch);
  return ([x, y, z], size, paint, lean = 0) => {
    const along = x * cos + (y - hips) * sin;
    const height = hips + (y - hips) * cos - x * sin;
    part([along, height, z], size, paint, lean - pitch);
  };
}

function drawGroceries(part: AddPart, [x, y, z]: Position) {
  for (const side of [-1, 1]) {
    limb(part, [x, y, z], [x + side * 0.04, y - 0.04, z], 0.009, '#ae7741');
  }
  part([x, y - 0.093, z], [0.128, 0.112, 0.075], '#e3b46e');
  part([x - 0.029, y - 0.033, z], [0.042, 0.032, 0.04], '#b53c23');
  part([x + 0.027, y - 0.027, z], [0.021, 0.054, 0.03], '#528350', -0.3);
}

function drawCup(part: AddPart, [x, y, z]: Position, sip: number) {
  const centre: Position = [x, y + 0.012, z + 0.024];
  const tilt = 0.37 * sip;
  part(centre, [0.042, 0.047, 0.043], '#fff0d9', tilt);
  part([x - 0.009 * sip, y + 0.036, centre[2]], [0.037, 0.004, 0.039], '#663825', tilt);
}

function drawShoe(part: AddPart, [x, y, z]: Position, pitch: number) {
  const sin = Math.sin(pitch);
  const cos = Math.cos(pitch);
  // Rotate the upper and sole about the same ankle.
  const centre = (below: number): Position => [x + 0.02 * cos + below * sin, y + 0.02 * sin - below * cos, z];
  part(centre(0.006), [0.073, 0.028, 0.045], '#303945', pitch);
  part(centre(0.023), [0.074, 0.009, 0.046], '#e4d8ba', pitch);
}

export function drawWalker(part: AddPart, {
  phase, stride, index, outfit, umbrella, sit = 0, gesture, carrying, running, walkingDog, hands,
  browsing = 0, bend = browsing * 0.35, stretch = 0, shoppingBag, sip, wind = 0, windAlong = wind, waiting = 0,
}: Pose) {
  const look = LOOKS[index % LOOKS.length];
  const wardrobe = WARDROBES[index % WARDROBES.length];
  const clothing = wardrobe[outfit];
  const short = outfit === 'shirt';
  const winter = outfit === 'coat';
  const padding = short ? 0 : 0.016;
  const width = look.width + padding;
  const effort = running ? 1.24 : 0.72;
  const swing = Math.cos(phase) * effort * stride;
  const rise = running ? 0.018 : 0.011;
  const bounce = (1 - Math.cos(phase * 2)) * rise;
  const standingHips = 0.25 * look.height;
  const checking = !gesture && waiting > 4;
  const watch = checking ? MathUtils.smoothstep(Math.sin((waiting - 4) * 0.94), 0, 0.89) : 0;
  const shift = Math.sin(waiting * 2.4) * MathUtils.smoothstep(waiting, 2, 4);
  const hips = MathUtils.lerp(standingHips + (bounce - 0.02) * stride, 0.156, sit)
    - 0.04 * bend - 0.009 * Math.abs(shift);
  const torso = bentTorso(part, hips, bend);
  const shoulder = hips + 0.12 * look.height;
  const coatLength = short ? 0 : 0.044 * (1 - sit);
  const hem = hips - coatLength;
  const depth = short ? 0.085 : 0.106;
  const lean = running ? 0.19 : 0.015;
  torso([0, (shoulder + hem) / 2, 0], [depth, shoulder - hem + 0.035, width], clothing, -stride * lean);
  if (!short) {
    torso([0, hem + 0.014, 0], [depth + 0.012, 0.063, width + 0.012], clothing);
  }
  if (winter) {
    torso([0.012, shoulder + 0.023, 0], [0.125, 0.036, 0.133], wardrobe.accent);
    torso([0.062, shoulder - 0.028, -0.026], [0.022, 0.105, 0.039], wardrobe.accent, swing * 0.11);
  }
  drawHead(torso, look, {
    shoulder, nod: gesture?.nod ?? watch, hood: outfit === 'raincoat' && !umbrella,
    winter, clothing, accent: wardrobe.accent,
  });
  if (!running && !carrying && !shoppingBag && !hands) {
    drawBag(torso, look.bag, shoulder, sit, swing);
  }

  const across = width / 2 + 0.01;
  // Leave a slight bend in the knee at rest.
  const legLength = standingHips - ANKLE_HEIGHT + 0.003;
  const step = stride * (1 - sit);
  const footLift = running ? 2.3 : 1;
  const gesturingSide = gesture?.leftHand ? -1 : 1;
  const gestureLift = gesture?.lift ?? 0;
  const wearsHat = winter || (look.cut === 'cap' && outfit !== 'raincoat');
  const brace = wearsHat && !gesture && !umbrella && !carrying && !walkingDog ? wind : 0;
  const handBusy = sip !== undefined || shoppingBag;
  for (const side of [-1, 1] as const) {
    const placement = walkingFoot(phase, side);
    const ankle: Position = [
      MathUtils.lerp(placement.along * stride, 0.17, sit),
      ANKLE_HEIGHT + placement.lift * step * footLift,
      side * 0.035 + shift * 0.012,
    ];
    const hip: Position = [0, hips, ankle[2]];
    const knee = limbJoint(hip, ankle, legLength);
    knee[0] = MathUtils.lerp(knee[0], 0.13, sit);
    knee[1] = MathUtils.lerp(knee[1], hips, sit);
    limb(part, hip, knee, 0.048, wardrobe.trousers);
    limb(part, knee, ankle, 0.04, wardrobe.trousers);
    drawShoe(part, ankle, placement.pitch * step);

    const canopy = side === 1 ? umbrella : undefined;
    let grip: Position | undefined;
    let reach = canopy?.opening;
    if (hands) {
      grip = side === -1 ? hands.left : hands.right;
    } else if (side === -1 && sip !== undefined) {
      grip = [0.123 - 0.048 * sip, shoulder - 0.058 + 0.074 * sip, -across + 0.055 * sip];
    } else if (side === -1 && shoppingBag) {
      grip = [0.037 - swing * 0.035, shoulder - 0.147, -across - 0.028];
    } else if (side === -1 && browsing) {
      grip = [0.151, shoulder - 0.045, -across];
      reach = browsing;
    } else if (side === -1 && watch) {
      grip = [0.112, shoulder - 0.011, -across];
      reach = watch;
    } else if (side === 1 && brace) {
      grip = [0.044, shoulder + 0.115, across];
      reach = brace;
    } else if (carrying) {
      grip = [0.12, shoulder - 0.095, side * across];
    } else if (walkingDog && side === 1) {
      grip = [0.105, 0.26, 0.08];
    } else if (canopy) {
      grip = [0.105, shoulder - 0.034, across];
    }
    const gestureSide = handBusy ? 1 : gesturingSide;
    const lift = side === gestureSide ? gestureLift : 0;
    const palm = drawArm(torso, [0, shoulder, side * across], {
      swing: swing * side, sit, lift: Math.max(lift, stretch, bend * 0.5),
      grip, reach, sleeve: short ? 0.042 : 0.049,
      short, clothing, skin: look.skin,
    });
    if (side === -1 && shoppingBag) {
      drawGroceries(part, palm);
    }
    if (side === -1 && sip !== undefined) {
      drawCup(part, palm, sip);
    }
    if (side === -1 && waiting > 0) {
      part([palm[0] - 0.018, palm[1] + 0.009, palm[2]], [0.025, 0.018, 0.036], '#d7e3ed');
    }
    if (canopy) {
      const top: Position = [0.049 + swing * 0.024 + windAlong * 0.122, shoulder + 0.221 - Math.abs(windAlong) * 0.019, across];
      limb(part, palm, top, 0.014, '#3c4752');
      const diameter = 0.44 * canopy.opening;
      canopy.paint(top, [diameter, 0.24, diameter], wardrobe.accent, 0.12 - 0.48 * windAlong);
    }
  }
}
