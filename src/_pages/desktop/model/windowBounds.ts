type Size = { width: number; height: number };
export type WindowRect = Size & { left: number; top: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function fitWindow(rect: WindowRect, desktop: Size): WindowRect {
  const width = Math.min(rect.width, desktop.width);
  const height = Math.min(rect.height, desktop.height);

  return {
    width,
    height,
    left: clamp(rect.left, 0, desktop.width - width),
    top: clamp(rect.top, 0, desktop.height - height),
  };
}

export function resizeWindow(
  rect: WindowRect,
  delta: { x: number; y: number },
  desktop: Size,
  minimum: Size,
) {
  return {
    left: rect.left,
    top: rect.top,
    width: clamp(rect.width + delta.x, minimum.width, desktop.width - rect.left),
    height: clamp(rect.height + delta.y, minimum.height, desktop.height - rect.top),
  };
}
