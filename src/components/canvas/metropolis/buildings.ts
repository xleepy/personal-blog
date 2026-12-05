export type Tower = [x: number, z: number, width: number, height: number, crown: 'flat' | 'step' | 'spire'];

export const STREET_BLOCKS: readonly Tower[] = [
  [-12.0, 0.62, 2.08, 1.88, 'step'],
  [-8.7, 0.6, 2.28, 2.45, 'flat'],
  [-5.6, 0.52, 1.88, 2.06, 'flat'],
  [-2.0, 0.58, 2.2, 2.77, 'step'],
  [1.95, 0.37, 2.10, 2.95, 'step'],
  [5.2, 0.83, 2.36, 2.27, 'flat'],
  [8.9, 1.15, 2.03, 1.94, 'step'],
  [12.2, 0.58, 2.2, 1.76, 'flat'],
];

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
  [-17.2, -5.5, 1.44, 2.8, 'flat'],
  [-18.55, -3.85, 1.9, 3.5, 'step'],
  [-12.65, -5.8, 1.4, 4.3, 'step'],
  [-12.5, -1.2, 1.45, 2.4, 'flat'],
  [-10.8, -1.9, 1.24, 4.2, 'step'],
  [-9.1, -2.4, 1.32, 3.2, 'flat'],
  [-7.8, -5.1, 1.85, 6.35, 'step'],
  [-5.9, -1.2, 1.28, 4.28, 'flat'],
  [-4.45, -4.48, 1.34, 7.1, 'spire'],
  [-2.9, -2.9, 1.53, 5.1, 'step'],
  [-0.88, -3.6, 1.94, 9.6, 'step'],
  [1.35, -4.5, 1.60, 8.18, 'spire'],
  [2.78, -2.15, 1.30, 4.55, 'flat'],
  [4.57, -5.3, 1.55, 6.85, 'step'],
  [6.45, -1.9, 1.71, 3.8, 'flat'],
  [8.40, -2.65, 1.42, 4.95, 'step'],
  [10.25, -2.3, 1.46, 3.78, 'spire'],
  [12.13, -1.55, 1.47, 2.76, 'flat'],
  [13.5, -1.2, 1.18, 1.8, 'flat'],
  [15.3, -4.1, 1.43, 3.45, 'step'],
  [17.12, -5.6, 1.60, 3.0, 'flat'],
];

export function doorway(home: (typeof HOMES)[number]) {
  const [, z, width] = STREET_BLOCKS[home.block];
  return { x: home.doorX, z: z + buildingDepth(width, TOWERS.length + home.block) * 0.57 };
}
