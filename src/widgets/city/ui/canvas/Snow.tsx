import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useRef } from 'react';
import { InstancedMesh, Object3D } from 'three';
import { getPrecipitationStep, placePrecipitation, projectWind } from './precipitationFrame';

export function Snow({
  intensity,
  windSpeed = 0,
  windDirection = 0,
  reducedMotion = false,
  zoom = 1,
}: {
  intensity: number;
  windSpeed?: number; // km/h
  windDirection?: number; // meteorological degrees (direction the wind comes from)
  reducedMotion?: boolean;
  zoom?: number;
}) {
  const count = Math.floor(900 * intensity);
  const meshRef = useRef<InstancedMesh>(null);
  const dummy = useRef(new Object3D());
  const positions = useRef<Float32Array | null>(null);
  const velocities = useRef<Float32Array | null>(null);
  const elapsed = useRef(0);

  useLayoutEffect(() => {
    positions.current = new Float32Array(count * 3);
    velocities.current = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions.current[i * 3] = (Math.random() - 0.5) * 50;
      positions.current[i * 3 + 1] = Math.random() * 30 - 5;
      positions.current[i * 3 + 2] = -(Math.random() * 20 + 2);
      velocities.current[i] = 0.025 + Math.random() * 0.04;
    }
  }, [count]);

  useFrame((state, delta) => {
    if (!meshRef.current || !positions.current || !velocities.current) {
      return;
    }
    // Preserve the original 60 fps speed, and avoid a large jump after a paused tab.
    const step = getPrecipitationStep(delta, reducedMotion);
    const swayStart = elapsed.current;
    elapsed.current += step;
    const pos = positions.current;
    const vel = velocities.current;
    placePrecipitation(meshRef.current, state.camera, zoom);
    const { x: drift, z: driftZ } = projectWind(windSpeed, windDirection, state.camera.rotation.y, 0.05);
    for (let i = 0; i < count; i++) {
      const fallSpeed = vel[i] * 60 * 1.3;
      pos[i * 3 + 1] -= fallSpeed * step;
      pos[i * 3] += drift * step;
      pos[i * 3 + 2] += driftZ * step;
      if (pos[i * 3 + 1] < -10) {
        // Keep travel beyond the boundary, including any complete volume crossings.
        const overshoot = (-10 - pos[i * 3 + 1]) % 35;
        pos[i * 3 + 1] = 25 - overshoot;
      }
      // Integrate sway exactly across frames and volume crossings.
      pos[i * 3] += 0.36 / 0.8 * (
        Math.cos(swayStart * 0.8 + i) - Math.cos(elapsed.current * 0.8 + i)
      );
      // Wrap horizontal movement without losing distance at the edge.
      pos[i * 3] = ((pos[i * 3] + 25) % 50 + 50) % 50 - 25;
      pos[i * 3 + 2] = ((pos[i * 3 + 2] + 22) % 20 + 20) % 20 - 22;
      dummy.current.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      dummy.current.rotation.z = elapsed.current * 0.2 + i;
      dummy.current.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.current.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  if (count === 0) {
    return null;
  }

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, count]}
      frustumCulled={false}
    >
      <circleGeometry args={[0.045, 8]} />
      <meshBasicMaterial
        color="#d9e7f7"
        transparent
        depthWrite={false}
        opacity={0.62}
        side={2}
      />
    </instancedMesh>
  );
}
