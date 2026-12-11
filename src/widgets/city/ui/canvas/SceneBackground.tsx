import { Color } from 'three';
import type { Atmosphere } from './atmosphere';
import type { TimeVisuals } from './types';

export function SceneBackground({
  timeVisuals,
  visuals,
}: {
  timeVisuals: TimeVisuals;
  visuals: Pick<Atmosphere, 'skyMute' | 'fogNear' | 'fogFar'>;
}) {
  const horizon = new Color(timeVisuals.horizonColor).lerp(new Color(timeVisuals.zenithColor), 0.23);
  const luminance = 0.2126 * horizon.r + 0.7152 * horizon.g + 0.0722 * horizon.b;
  const muted = new Color().setScalar(luminance)
    .lerp(new Color(timeVisuals.cloudTint), 0.18).multiplyScalar(0.67);
  const fogColor = horizon.lerp(muted, visuals.skyMute);

  return (
    <>
      <color attach="background" args={[fogColor]} />
      <fog attach="fog" args={[fogColor, visuals.fogNear, visuals.fogFar]} />
    </>
  );
}
