type TowerFinish = 'sandstone' | 'sage' | 'clay' | 'blueGlass' | 'tealGlass';
export type Tower = [
  x: number, z: number, width: number, height: number, crown: 'flat' | 'step' | 'spire', finish: TowerFinish,
];

export const STREET_BLOCKS = [
  { x: -12, z: 0.62, width: 2.08, floors: 2, style: 'timber', shop: 'lobby' },
  { x: -8.7, z: 0.60, width: 2.28, floors: 4, style: 'terrace', shop: 'cafe' },
  { x: -5.6, z: 0.52, width: 1.88, floors: 3, style: 'clay', shop: 'market' },
  { x: -2, z: 0.58, width: 2.20, floors: 4, style: 'timber', shop: 'cafe' },
  { x: 1.95, z: 0.37, width: 2.10, floors: 5, style: 'glass', shop: 'market' },
  { x: 5.2, z: 0.83, width: 2.36, floors: 3, style: 'terrace', shop: 'cafe' },
  { x: 8.9, z: 1.15, width: 2.03, floors: 4, style: 'clay', shop: 'lobby' },
  { x: 12.2, z: 0.58, width: 2.20, floors: 2, style: 'glass', shop: 'cafe' },
] as const;

// Stagger the courtyards so their entrances and balconies show between the shops.
export const COURTYARD_BLOCKS = [
  { x: -11.0, z: -2.55, width: 2.48, floors: 5, style: 'glass' },
  { x: -7.25, z: -2.35, width: 2.66, floors: 6, style: 'timber' },
  { x: -3.95, z: -2.70, width: 2.36, floors: 5, style: 'terrace' },
  { x: -0.05, z: -2.45, width: 2.72, floors: 7, style: 'clay' },
  { x: 3.64, z: -2.75, width: 2.45, floors: 6, style: 'terrace' },
  { x: 7.06, z: -2.40, width: 2.64, floors: 5, style: 'glass' },
  { x: 10.60, z: -2.60, width: 2.46, floors: 6, style: 'timber' },
  { x: 13.65, z: -2.45, width: 2.26, floors: 4, style: 'terrace' },
] as const;

export function seed(index: number) {
  const value = Math.sin(index * 92.681 + 33.71) * 43758.545;
  return value - Math.floor(value);
}

export function buildingDepth(width: number, index: number) {
  return width * (0.75 + seed(index + 11) * 0.48);
}

export const HOMES = [
  { block: 2, doorX: -6.28 },
  { block: 3, doorX: -2.48 },
  { block: 4, doorX: 2.58 },
] as const;

export const APARTMENTS_PER_HOME = 4;
export const RESIDENT_COUNT = HOMES.length * APARTMENTS_PER_HOME;
export const TOWERS: readonly Tower[] = [
  [-17.85, -9.9, 1.44, 2.8, 'flat', 'sage'],
  [-18.55, -7.65, 1.9, 3.5, 'step', 'sandstone'],
  [-11.6, -9.6, 1.4, 4.3, 'step', 'tealGlass'],
  [-12.5, -5.0, 1.45, 2.4, 'flat', 'sandstone'],
  [-10.8, -5.7, 1.24, 4.2, 'step', 'sage'],
  [-9.1, -6.2, 1.32, 3.2, 'flat', 'blueGlass'],
  [-7.8, -8.9, 1.85, 6.35, 'step', 'sandstone'],
  [-5.9, -5.0, 1.28, 4.28, 'flat', 'sage'],
  [-4.45, -8.28, 1.34, 7.1, 'spire', 'blueGlass'],
  [-2.9, -6.7, 1.53, 5.1, 'step', 'clay'],
  [-0.88, -7.4, 1.94, 9.6, 'step', 'blueGlass'],
  [1.35, -8.3, 1.60, 8.18, 'spire', 'tealGlass'],
  [2.78, -5.95, 1.30, 4.55, 'flat', 'sage'],
  [4.57, -9.1, 1.55, 6.85, 'step', 'blueGlass'],
  [6.45, -5.7, 1.71, 3.8, 'flat', 'clay'],
  [8.40, -6.45, 1.42, 4.95, 'step', 'sandstone'],
  [10.25, -6.1, 1.46, 3.78, 'spire', 'tealGlass'],
  [12.13, -5.35, 1.47, 2.76, 'flat', 'sage'],
  [13.5, -5.0, 1.18, 1.8, 'flat', 'clay'],
  [15.3, -7.9, 1.43, 3.45, 'step', 'blueGlass'],
  [17.12, -9.4, 1.60, 3.0, 'flat', 'tealGlass'],
];

export function streetFootprint(block: number) {
  const site = STREET_BLOCKS[block];
  const depth = buildingDepth(site.width, TOWERS.length + block) * 1.14;
  return { ...site, depth, front: site.z + depth / 2 };
}

export function doorway(home: (typeof HOMES)[number]) {
  return { x: home.doorX, z: streetFootprint(home.block).front };
}

export function storefrontSite(block: number) {
  const site = streetFootprint(block);
  const home = HOMES.find((candidate) => candidate.block === block);
  const left = site.x - site.width / 2;
  const right = site.x + site.width / 2;
  const door = home?.doorX ?? left + 0.32;
  const shopLeft = door < site.x ? door + 0.30 : left;
  const shopRight = door < site.x ? right : door - 0.30;
  return { ...site, left, right, door, shopCenter: (shopLeft + shopRight) / 2, shopSpan: shopRight - shopLeft };
}
