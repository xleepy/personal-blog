const SKY_PIXEL_BUDGET = 640 * 360;
export const DESKTOP_MARCH_STEPS = 24;
const MOBILE_MARCH_STEPS = 22;

export function getSkyMarchSteps(viewportWidth: number) {
  return viewportWidth < 600 ? MOBILE_MARCH_STEPS : DESKTOP_MARCH_STEPS;
}

export function getSkyTargetScale(viewportWidth: number, viewportHeight: number) {
  return Math.min(1, Math.sqrt(SKY_PIXEL_BUDGET / (viewportWidth * viewportHeight)));
}

export function getSkyTargetDimension(viewportDimension: number, scale: number) {
  return Math.max(1, Math.floor(viewportDimension * scale));
}
