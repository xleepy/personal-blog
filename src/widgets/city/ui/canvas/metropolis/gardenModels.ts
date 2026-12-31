import { MathUtils, type Matrix4 } from 'three';
import { MAX_SHADOW_SLOPE } from '../citySunlight';
import type { Actor, AddPart, Position } from './actorPainter';
import { walkerShadow } from './contactShadows';
import { ballPass, CHESS_BENCH, gardenSeats, lawnVisitors, type Garden } from './garden';
import type { ParkPaint } from './parkModels';
import { GARDEN_ENTRY, gardenBenchDepth, gardenPathDepth, PARK_WALKWAY_Y } from './parkRoutes';
import { drawWalker } from './walkerModel';

type Walker = Actor & { phase: number; stride: number; sit?: number };
type Action = Pick<Parameters<typeof drawWalker>[1], 'hands' | 'gesture'>;

// A reader, two chess players, and up to three participants on the lawn.
// The board has 32 dark squares over one light surface, two kings and two rooks.
export const GARDEN_PEOPLE = 6;
export const GARDEN_PARTS = 4 + 33 + 6 + 6;

// frameCity expresses street coordinates in camera space with a single pitch.
// On wide screens even the far edge and its longest shadow can be behind us.
const farEdge = gardenPathDepth(-GARDEN_ENTRY) - 0.8 - 0.8 * MAX_SHADOW_SLOPE;
export function gardenBehindCamera(street: Matrix4) {
  const matrix = street.elements;
  return matrix[10] * farEdge + matrix[14] >= 0;
}

function drawVisitor(paint: ParkPaint, visitor: Walker, index: number, action?: Action, scale = 1) {
  const part = paint.place(visitor);
  const model: AddPart = scale === 1 ? part : ([x, y, z], [w, h, d], color, lean) =>
    part([x * scale, y * scale, z * scale], [w * scale, h * scale, d * scale], color, lean);
  walkerShadow(paint.shadow(visitor), visitor.sit);
  drawWalker(model, {
    index, outfit: paint.outfit, phase: visitor.phase / scale, sit: visitor.sit,
    stride: paint.reducedMotion ? 0 : visitor.stride, ...action,
  });
  return part;
}

function readBook(paint: ParkPaint, reader: Walker, time: number) {
  const open = reader.sit ?? 0;
  const page = MathUtils.smoothstep(time % 4.7, 3.8, 4.68);
  const flip = Math.sin(page * Math.PI) * open;
  const y = 0.201 + 0.024 * open;
  const width = 0.089 * (1 + open);
  const edge = width / 2 - 0.005;
  const part = drawVisitor(paint, reader, 37, {
    hands: { left: [0.105, y, -edge], right: [0.108, y + 0.054 * flip, edge - 0.055 * flip] },
    gesture: { nod: open * (0.65 + 0.18 * Math.sin(time * 2)), lift: 0, leftHand: false },
  });
  part([0.112, y, 0], [0.125, 0.014, width], '#973c30', 0.45);
  part([0.107, y + 0.01, 0], [0.116, 0.015, width - 0.008], '#fff0c8', 0.45);
  if (flip > 0) {
    part([0.107, y + 0.019 + 0.035 * flip, 0.041 - 0.082 * page], [0.11, 0.006, 0.077], '#fffbe6', 0.45);
  }
  part([0.097, y + 0.019, 0], [0.104, 0.003, 0.007], '#b28768', 0.45);
}

function playChess(
  paint: ParkPaint, chess: NonNullable<Garden['chess']>, time: number, white: Walker, black?: Walker,
) {
  // White carries the folded board. Open it across both laps after Black sits.
  const elapsed = time - chess.start;
  const open = MathUtils.smoothstep(Math.min(elapsed, chess.end - time), 0, 0.9);
  const height = MathUtils.lerp(0.242, 0.2, open);
  const cos = Math.cos(white.heading);
  const sin = Math.sin(white.heading);
  const board = paint.place({
    x: MathUtils.lerp(white.x + 0.11 * cos, CHESS_BENCH, open),
    height: PARK_WALKWAY_Y + height,
    z: MathUtils.lerp(white.z - 0.11 * sin, gardenBenchDepth(CHESS_BENCH) + 0.118, open),
    heading: white.heading * (1 - open),
  });
  const width = MathUtils.lerp(0.122, 0.227, open);
  board([0, 0, 0], [width, 0.035 - open * 0.016, width], '#ffd991');
  if (open < 1 || !black) {
    drawVisitor(paint, white, 44, {
      hands: { left: [0.09, height, -0.062], right: [0.09, height, 0.062] },
    });
    if (black) {
      drawVisitor(paint, black, 45);
    }
    return;
  }
  const square = 0.027;
  for (let rank = 0; rank < 8; rank++) {
    for (let file = rank % 2; file < 8; file += 2) {
      board([(file - 3.5) * square, 0.01, (rank - 3.5) * square], [square, 0.003, square], '#995536');
    }
  }

  // The players take alternating turns sliding a rook one file along its rank.
  const turn = (elapsed - 0.9) / 2.65;
  for (const [index, player] of [white, black].entries()) {
    const side = index ? 1 : -1;
    const piece = index ? '#25384a' : '#fffceb';
    const cycle = Math.max(0, turn - index) % 4;
    const progress = cycle % 2;
    const reaching = MathUtils.smoothstep(progress, 0.18, 0.37) - MathUtils.smoothstep(progress, 0.65, 0.86);
    const move = MathUtils.smoothstep(progress, 0.37, 0.65);
    const slide = cycle < 2 ? move : 1 - move;
    const x = side * (2.5 - slide) * square;
    const lift = Math.sin(Math.PI * move) * 0.026;
    board([side * 3.5 * square, 0.031, -2.5 * square], [0.021, 0.04, 0.021], piece);
    board([side * 3.5 * square, 0.053, -2.5 * square], [0.032, 0.01, 0.016], piece);
    board([x, 0.023 + lift, 0.5 * square], [0.021, 0.026, 0.021], piece);
    const grip: Position = [0.075 + 0.082 * reaching, 0.2 + reaching * (0.048 + lift), side * 0.062];
    const hands = index ? { right: grip } : { left: grip };
    drawVisitor(paint, player, index ? 45 : 44, {
      hands, gesture: { nod: 0.4 + reaching * 0.5, lift: 0, leftHand: false },
    });
  }
}

function listen(paint: ParkPaint, person: Walker & { settled: number }, index: number, beat: number) {
  const swing = 0.5 + 0.5 * Math.sin(beat);
  const nod = person.settled * swing * 0.72;
  const lift = person.settled * Math.max(0, Math.sin(beat / 4)) * 0.46;
  drawVisitor(paint, person, index, { gesture: { lift, nod, leftHand: false } });
}

function playMusic(paint: ParkPaint, show: NonNullable<Garden['show']>, time: number) {
  const [player, first, second] = lawnVisitors(show, time);
  if (!player) {
    return;
  }
  const beat = (time - show.start) * 7.6;
  const stroke = player.settled * Math.sin(beat * 2);
  const fret = 0.136 + Math.sin(beat / 3) * 0.029;
  drawVisitor(paint, player, 40, {
    hands: { left: [0.11, 0.355, -fret], right: [0.146, 0.295 + 0.048 * stroke, 0.061] },
    gesture: { lift: 0, nod: 0.27 * (1 + Math.cos(beat)), leftHand: false },
  });
  // The guitar hangs across the chest even on the way off the lawn.
  const guitar = paint.place({
    x: player.x + 0.095 * Math.cos(player.heading), z: player.z - 0.095 * Math.sin(player.heading),
    heading: player.heading + Math.PI / 2, height: player.height,
  });
  guitar([-0.085, 0.28, 0], [0.145, 0.176, 0.065], '#b14d29', 0.24);
  guitar([-0.006, 0.306, 0], [0.112, 0.133, 0.065], '#de8233', 0.24);
  guitar([-0.033, 0.298, 0.035], [0.054, 0.052, 0.009], '#402a2d', 0.24);
  guitar([0.111, 0.34, 0], [0.221, 0.031, 0.029], '#663a28', 0.24);
  guitar([0.235, 0.371, 0], [0.063, 0.052, 0.031], '#dda052', 0.24);
  guitar([0.069, 0.328, 0.041], [0.34, 0.006, 0.005], '#ffe6ad', 0.24);
  if (first) {
    listen(paint, first, 41, beat);
  }
  if (second) {
    listen(paint, second, 42, beat + 1.2);
  }
}

function playCatch(paint: ParkPaint, show: NonNullable<Garden['show']>, time: number) {
  const [parent, left, right] = lawnVisitors(show, time);
  if (!parent) {
    return;
  }
  const { along, flight } = ballPass(show, time);
  const watching = (right?.settled ?? 0) * (along - 0.5);
  drawVisitor(paint, { ...parent, heading: parent.heading + watching }, 39);

  const scale = 0.76;
  const hold = 0.115;
  let x = 0;
  let z = 0;
  let ground = 0;
  let height = 0;
  for (const [index, child] of [left, right].entries()) {
    if (!child) {
      continue;
    }
    const distance = Math.abs(index - along);
    const release = 0.238 + child.settled * 0.084;
    const grip = MathUtils.lerp(release, 0.238, MathUtils.smoothstep(distance, 0.25, 0.87));
    drawVisitor(paint, child, index ? 46 : 43, {
      hands: { left: [hold, grip, -0.064], right: [hold, grip, 0.064] },
    }, scale);
    // Interpolate the actual hand positions, including on the walks to and
    // from the lawn. Flight has constant horizontal speed and a parabolic arc.
    const weight = 1 - distance;
    x += weight * (child.x + Math.cos(child.heading) * hold * scale);
    z += weight * (child.z - Math.sin(child.heading) * hold * scale);
    ground += weight * child.height;
    height += weight * release * scale;
  }
  if ((!left && along < 1) || (!right && along > 0)) {
    return;
  }
  const arc = 4 * flight * (1 - flight);
  const radius = 0.135 - arc * 0.058;
  const spin = along * Math.PI * 2;
  paint.shadow({ x, z, heading: 0, height: ground })([0, 0.009, 0], [radius, 1, radius], '#000000');
  const ball = paint.place({ x, z, heading: 0, height: ground + height + 0.48 * arc });
  ball([0, 0, 0], [0.101, 0.087, 0.084], '#ec5932', spin);
  ball([0, 0, 0], [0.063, 0.112, 0.061], '#ff8b38', spin);
  ball([0, 0, 0], [0.102, 0.021, 0.085], '#fff6b8', spin);
}

function drawBenches(garden: Garden, time: number, paint: ParkPaint) {
  const { reader, white, black } = gardenSeats(garden, time);
  if (reader) {
    readBook(paint, reader, time);
  }
  if (white && garden.chess) {
    playChess(paint, garden.chess, time, white, black);
  }
}

export function drawGarden(garden: Garden, time: number, paint: ParkPaint) {
  if (!paint.hideGardenPath) {
    drawBenches(garden, time, paint);
  }
  const { show } = garden;
  if (show?.kind === 'music') {
    playMusic(paint, show, time);
  } else if (show) {
    playCatch(paint, show, time);
  }
}
