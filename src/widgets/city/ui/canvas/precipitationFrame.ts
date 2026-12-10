import type { Camera, Object3D } from 'three';
import { NIGHT_PITCH } from './celestial';

export function getPrecipitationStep(delta: number, reducedMotion: boolean) {
  return reducedMotion ? 0 : Math.min(Math.max(delta, 0), 0.05);
}

export function placePrecipitation(volume: Object3D, camera: Camera, zoom: number) {
  // Follow the camera's framing while keeping the night view's fall direction.
  volume.quaternion.copy(camera.quaternion);
  volume.rotateX(-NIGHT_PITCH);
  // At street zoom, bring the volume closer without enlarging the drops on screen.
  const scale = 1 / (zoom * (1 + 0.25 * (zoom - 1)));
  volume.scale.setScalar(scale);
  volume.position.set(0, 0, -5 * scale).applyQuaternion(volume.quaternion).add(camera.position);
}

export function projectWind(speed: number, direction: number, yaw: number, speedFactor: number) {
  const boundedSpeed = Number.isFinite(speed) ? Math.min(Math.max(speed, 0), 50) : 0;
  const bearing = Number.isFinite(direction) ? direction : 0;
  const angle = bearing * Math.PI / 180 + yaw;
  const drift = boundedSpeed * speedFactor;
  return { x: Math.sin(angle) * drift, z: -Math.cos(angle) * drift };
}
