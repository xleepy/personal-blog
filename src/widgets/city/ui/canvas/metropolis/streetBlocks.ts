import { Color } from 'three';
import { COURTYARD_BLOCKS, HOMES, STREET_BLOCKS, TOWERS, streetFootprint } from './buildings';
import type { MeshBuilder } from './meshBuilder';
import { buildTree, foliage } from './planting';
import { SIDEWALK_Y, streetDepth } from './street';
import type { WindowLayer } from './windows';

type Layers = { body: MeshBuilder; snow: MeshBuilder; lights: MeshBuilder; windows: WindowLayer };
type ShopSite = ReturnType<typeof streetFootprint>;
type Site = {
  x: number; z: number; width: number; depth: number; front: number; floors: number; style: keyof typeof WALL;
};

const FRAME = new Color('#303e49');
const IVORY = new Color('#f1dfbd');
const WOOD = new Color('#bd804d');
const GLASS = [new Color('#557582'), new Color('#7795a1'), new Color('#476173')];
const SHADE = new Color('#847e79');
const CURTAIN = [new Color('#e2bc88'), new Color('#becac2'), new Color('#b28777')];
const RAIL = new Color('#64828a');
const GLOW = new Color('#ffcd83');
const SNOW = new Color('#e1eaf0');
const LEAVES = [new Color('#658347'), new Color('#91ac53'), new Color('#436953')];
const WALL = { terrace: IVORY, clay: new Color('#c76a50'), timber: new Color('#93a181'), glass: FRAME };
const DISTANCE = new Color('#8497aa');
const SHOP_HEIGHT = 0.8;
const STOREY = 0.71;

function planter({ body, snow }: Layers, x: number, y: number, z: number, width: number) {
  body.box(x, y, z, width, 0.08, 0.12, FRAME);
  for (const [i, height] of [0.12, 0.19, 0.09].entries()) {
    const center = x + (i - 1) * width * 0.29;
    foliage(body, snow, [center, y + 0.07 + height * 0.35, z],
      [width * 0.25, height * 0.76, 0.095], LEAVES[i], x + i);
  }
}

function balcony(layers: Layers, x: number, y: number, front: number, width: number, slab: Color) {
  const { body, snow } = layers;
  body.box(x, y, front + 0.12, width, 0.065, 0.32, slab);
  snow.box(x, y + 0.065, front + 0.14, width, 0.025, 0.27, SNOW);
  body.box(x, y + 0.065, front + 0.26, width, 0.12, 0.024, RAIL);
  body.box(x, y + 0.185, front + 0.26, width, 0.016, 0.026, FRAME);
}

function apartmentWindows({ body, windows }: Layers, { building, floor, side, center, y, face, bay }: {
  building: number; floor: number; side: number; center: number; y: number; face: number; bay: number;
}) {
  body.box(center, y + 0.09, face, bay - 0.06, 0.55, 0.032, FRAME);
  // Two rooms per apartment keep independent lights as residents move around.
  for (const pane of [0, 1]) {
    const column = side < 0 ? pane : pane + 2;
    const position = center + (pane - 0.5) * (bay - 0.09) / 2;
    const halfWindow = (bay - 0.14) / 4;
    const room = building * 7 + floor * 3 + column;
    windows.add({
      building, floor, column, columns: 4, x: position, y: y + 0.115, z: face + 0.019,
      halfWindow, height: 0.50, glass: GLASS[room % GLASS.length], light: GLOW,
    });
    if (room % 4 === 0) {
      body.box(position, y + 0.49, face + 0.024, halfWindow * 2, 0.125, 0.006, CURTAIN[floor % 3]);
    } else if (room % 3 === 0) {
      body.box(position + side * (halfWindow - 0.04), y + 0.12, face + 0.024, 0.08, 0.49, 0.006, IVORY);
    }
    if (room % 5 === 0) {
      body.box(position, y + 0.115, face + 0.025, halfWindow * 1.6, 0.13, 0.009, WOOD);
      body.box(position, y + 0.245, face + 0.025, 0.035, 0.09, 0.009, FRAME);
      body.box(position, y + 0.335, face + 0.025, 0.13, 0.075, 0.009, IVORY);
    }
  }
}

function sideWindows(body: MeshBuilder, edge: number, side: number, y: number, face: number, depth: number) {
  const span = (depth - 0.24) / 3;
  for (let pane = 0; pane < 3; pane++) {
    const center = face - 0.12 - (pane + 0.5) * span;
    const start = center + side * (span / 2 - 0.025);
    const end = center - side * (span / 2 - 0.025);
    body.quad([edge, y + 0.15, start], [edge, y + 0.15, end],
      [edge, y + 0.6, end], [edge, y + 0.6, start], FRAME, GLASS[0]);
  }
}

function apartments(layers: Layers, site: Site, building: number, row: 'street' | 'courtyard') {
  const { body, snow } = layers;
  const { x, z, width, depth, front, floors, style } = site;
  const courtyard = row === 'courtyard';
  const haze = courtyard ? 0.38 : 0;
  const wall = WALL[style].clone().lerp(DISTANCE, haze);
  const slab = style === 'glass' ? IVORY.clone().lerp(DISTANCE, haze) : wall;
  const top = SHOP_HEIGHT + floors * STOREY;
  let roofFront = front;

  for (let floor = 0; floor < floors; floor++) {
    const y = SHOP_HEIGHT + floor * STOREY;
    const setback = style === 'terrace' ? Math.max(0, floor - floors + 3) * 0.29 : 0;
    const face = front - setback;
    if (face < roofFront) {
      snow.box(x, y, (face + roofFront) / 2, width, 0.035, roofFront - face, SNOW);
      planter(layers, x - width * 0.26, y, roofFront - 0.08, 0.48);
    }
    roofFront = face;
    body.box(x, y, z - setback / 2, width, STOREY, depth - setback, wall);
    body.box(x, y, face, width, 0.075, 0.10, slab);
    const bay = (width - 0.18) / 2;
    for (const side of [-1, 1]) {
      const center = x + side * bay / 2;
      apartmentWindows(layers, { building, floor, side, center, y, face, bay });
      const balconySide = (floor + building) % 2 === 0 ? -1 : 1;
      const hasBalcony = side === balconySide || (style === 'glass' && !courtyard);
      if (setback === 0 && hasBalcony) {
        balcony(layers, center, y, face, bay, slab);
        const planted = courtyard ? floor % 3 === 1 : side === balconySide;
        if (planted) {
          planter(layers, center + balconySide * bay * 0.24, y + 0.10, face + 0.23, bay * 0.32);
        }
      }
      const edge = x + side * (width / 2 + 0.003);
      sideWindows(body, edge, side, y, face, depth - setback);
    }
    if (style === 'timber') {
      for (const offset of [-0.09, 0, 0.09]) {
        body.box(x + offset, y, face + 0.05, 0.045, STOREY, 0.09, WOOD);
      }
    }
  }

  roof(layers, site, roofFront, top, slab);
}

function roof(layers: Layers, site: Site, roofFront: number, top: number, slab: Color) {
  const { body, snow } = layers;
  const { x, width, depth, front, style } = site;
  const roofDepth = depth - (front - roofFront);
  const roofZ = roofFront - roofDepth / 2;
  body.box(x, top, roofZ, width + 0.06, 0.08, roofDepth + 0.06, slab);
  snow.box(x, top + 0.08, roofZ, width + 0.05, 0.04, roofDepth + 0.05, SNOW);
  planter(layers, x + width * 0.22, top + 0.08, roofFront - 0.18, width * 0.38);
  buildTree(body, snow, [x + width * 0.28, top + 0.08, roofZ], 0.62, site.floors);
  if (style === 'glass' || style === 'terrace') {
    for (const offset of [-0.35, 0.35]) {
      body.box(x - 0.4 + offset, top + 0.08, roofZ, 0.045, 0.39, 0.045, FRAME);
    }
    body.box(x - 0.4, top + 0.47, roofZ, 0.86, 0.045, 0.46, WOOD);
    snow.box(x - 0.4, top + 0.515, roofZ, 0.86, 0.035, 0.46, SNOW);
  }
}

function cafeTable(body: MeshBuilder, x: number, z: number) {
  body.box(x, SIDEWALK_Y, z, 0.045, 0.22, 0.045, FRAME);
  body.box(x, SIDEWALK_Y + 0.22, z, 0.34, 0.03, 0.30, WOOD);
  for (const side of [-1, 1]) {
    const seat = x + side * 0.27;
    body.box(seat, SIDEWALK_Y, z, 0.06, 0.14, 0.12, FRAME);
    body.box(seat, SIDEWALK_Y + 0.14, z, 0.16, 0.025, 0.16, WOOD);
    body.box(seat + side * 0.08, SIDEWALK_Y + 0.14, z, 0.025, 0.18, 0.16, WOOD);
  }
}

function storefront(layers: Layers, site: ShopSite, door: number) {
  const { body, lights, snow } = layers;
  const { x, z, width, depth, front, shop } = site;
  body.box(x, 0, z, width, SHOP_HEIGHT, depth, FRAME);
  const left = x - width / 2;
  const right = x + width / 2;
  const ground = SIDEWALK_Y + 0.001;
  body.quad([left - 0.18, ground, front + 0.32], [right - 0.18, ground, front + 0.32],
    [right, ground, front], [left, ground, front], SHADE);
  const shopLeft = door < x ? door + 0.30 : left;
  const shopRight = door < x ? right : door - 0.30;
  const center = (shopLeft + shopRight) / 2;
  const span = shopRight - shopLeft;
  for (const side of [-1, 1]) {
    body.box(door + side * 0.125, SIDEWALK_Y, front, 0.23, 0.58, 0.022, GLASS[0]);
  }
  lights.box(door, 0.66, front + 0.025, 0.49, 0.025, 0.04, GLOW);
  const pane = span / 3;
  for (let i = 0; i < 3; i++) {
    const px = center + (i - 1) * pane;
    body.box(px, 0.10, front, pane - 0.04, 0.55, 0.026, GLASS[2]);
    body.box(px, 0.23, front + 0.015, pane - 0.06, 0.31, 0.008, WOOD);
    lights.quad([px - pane * 0.4, 0.23, front + 0.021], [px + pane * 0.4, 0.23, front + 0.021],
      [px + pane * 0.4, 0.54, front + 0.021], [px - pane * 0.4, 0.54, front + 0.021], new Color('#b76b36'), GLOW);
    body.box(px, 0.20, front + 0.034, pane - 0.07, 0.065, 0.018, FRAME);
    body.box(px - 0.06, 0.265, front + 0.035, 0.085, 0.10, 0.02, LEAVES[i]);
    body.box(px, 0.56, front + 0.025, 0.11, 0.045, 0.05, IVORY);
  }
  if (shop === 'lobby') {
    planter(layers, center, SIDEWALK_Y, front + 0.12, span * 0.7);
    return;
  }
  const canopy = shop === 'market' ? new Color('#478776') : new Color('#e5a446');
  body.box(center, 0.67, front + 0.19, span, 0.07, 0.40, canopy);
  snow.box(center, 0.74, front + 0.19, span, 0.035, 0.40, SNOW);
  if (shop === 'market') {
    body.box(center, SIDEWALK_Y, front + 0.14, span * 0.84, 0.17, 0.21, WOOD);
    for (const [i, fruit] of ['#de6144', '#f6ba43', '#91b84b'].entries()) {
      body.box(center + (i - 1) * span * 0.26, SIDEWALK_Y + 0.17, front + 0.14, span * 0.22, 0.07, 0.16, new Color(fruit));
    }
    return;
  }
  for (const offset of [-0.36, -0.12, 0.12, 0.36]) {
    body.box(center + span * offset, 0.671, front + 0.192, span * 0.09, 0.071, 0.401, IVORY);
  }
  if (streetDepth(center) - front > 2.8) {
    // Leave space for the return route along the shop fronts.
    cafeTable(body, center, front + 0.23);
  }
}

function buildCourtyards(layers: Layers) {
  const depth = 1.76;
  for (const [index, block] of COURTYARD_BLOCKS.entries()) {
    const { x, z, width } = block;
    const front = z + depth / 2;
    const building = TOWERS.length + STREET_BLOCKS.length + index;
    layers.body.box(x, 0, z, width, SHOP_HEIGHT, depth, FRAME);
    layers.body.box(x, 0.04, front, width * 0.68, 0.63, 0.025, GLASS[0]);
    layers.lights.box(x, 0.68, front + 0.02, 0.62, 0.025, 0.03, GLOW);
    planter(layers, x - width * 0.29, 0, front + 0.14, 0.56);
    apartments(layers, { ...block, depth, front }, building, 'courtyard');
  }
}

export function buildStreetBlocks(layers: Layers) {
  buildCourtyards(layers);
  for (const block of STREET_BLOCKS.keys()) {
    const site = streetFootprint(block);
    const home = HOMES.find((candidate) => candidate.block === block);
    const door = home?.doorX ?? site.x - site.width / 2 + 0.32;
    storefront(layers, site, door);
    apartments(layers, site, TOWERS.length + block, 'street');
    const next = STREET_BLOCKS[block + 1];
    if (next) {
      const gap = (site.x + site.width / 2 + next.x - next.width / 2) / 2;
      const z = site.front - 0.16;
      const height = 1.44 + (block % 3) * 0.24;
      layers.body.box(gap, SIDEWALK_Y, z, 0.67, 0.085, 0.55, SHADE);
      layers.body.box(gap, SIDEWALK_Y + 0.085, z, 0.58, 0.012, 0.46, LEAVES[2]);
      layers.snow.box(gap, SIDEWALK_Y + 0.097, z, 0.65, 0.035, 0.53, SNOW);
      buildTree(layers.body, layers.snow, [gap, SIDEWALK_Y + 0.097, z], height, block);
    }
  }
}
