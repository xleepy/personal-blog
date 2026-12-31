import { useCallback, useLayoutEffect, useRef } from 'react';
import { DoubleSide, InstancedMesh, Object3D } from 'three';
import { useCityFrame } from './cityFrame';
import { getPrecipitationStep, placePrecipitation, projectWind } from './precipitationFrame';

const snowDrawAttribute = 'data-snow-drawn';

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

  const positionsRef = useRef<Float32Array | null>(null);
  const velocitiesRef = useRef<Float32Array | null>(null);
  const elapsed = useRef(0);
  const snowDrawCanvas = useRef<HTMLCanvasElement | null>(null);

  const reportSnowDraw = useCallback<Object3D['onAfterRender']>((renderer, _scene, _camera, _geometry, material) => {
    const canvas = renderer.domElement;
    const canShowSnow = !material.transparent || material.opacity > 0;
    snowDrawCanvas.current = canvas;
    canvas.toggleAttribute(snowDrawAttribute, canShowSnow);
  }, []);
  const onAfterRender = process.env.NODE_ENV === 'development' ? reportSnowDraw : undefined;

  useLayoutEffect(() => {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const offset = i * 3;
      positions[offset] = (Math.random() - 0.5) * 50;
      positions[offset + 1] = Math.random() * 30 - 5;
      positions[offset + 2] = -(Math.random() * 20 + 2);
      velocities[i] = 0.025 + Math.random() * 0.04;
    }

    positionsRef.current = positions;
    velocitiesRef.current = velocities;

    if (onAfterRender) {
      return () => {
        snowDrawCanvas.current?.removeAttribute(snowDrawAttribute);
        snowDrawCanvas.current = null;
      };
    }
  }, [count, onAfterRender]);

  useCityFrame((state, delta) => {
    const mesh = meshRef.current;
    const positions = positionsRef.current;
    const velocities = velocitiesRef.current;
    if (!mesh || !positions || !velocities) {
      return;
    }

    // Preserve the original 60 fps speed, and avoid a large jump after a paused tab.
    const step = getPrecipitationStep(delta, reducedMotion);
    const swayStart = elapsed.current;
    elapsed.current += step;
    placePrecipitation(mesh, state.camera, zoom);
    const wind = projectWind(windSpeed, windDirection, state.camera.rotation.y, 0.05);

    for (let i = 0; i < count; i++) {
      const x = i * 3;
      const y = x + 1;
      const z = x + 2;
      const fallSpeed = velocities[i] * 60 * 1.3;

      positions[y] -= fallSpeed * step;
      positions[x] += wind.x * step;
      positions[z] += wind.z * step;
      if (positions[y] < -10) {
        // Keep travel beyond the boundary, including any complete volume crossings.
        const overshoot = (-10 - positions[y]) % 35;
        positions[y] = 25 - overshoot;
      }

      // Integrate sway exactly across frames and volume crossings.
      positions[x] += 0.36 / 0.8 * (
        Math.cos(swayStart * 0.8 + i) - Math.cos(elapsed.current * 0.8 + i)
      );

      // Wrap horizontal movement without losing distance at the edge.
      positions[x] = ((positions[x] + 25) % 50 + 50) % 50 - 25;
      positions[z] = ((positions[z] + 22) % 20 + 20) % 20 - 22;

      dummy.current.position.set(positions[x], positions[y], positions[z]);
      dummy.current.rotation.z = elapsed.current * 0.2 + i;
      dummy.current.updateMatrix();
      mesh.setMatrixAt(i, dummy.current.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
  });

  if (count === 0) {
    return null;
  }

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, count]}
      frustumCulled={false}
      onAfterRender={onAfterRender}
    >
      <circleGeometry args={[0.045, 8]} />
      <meshBasicMaterial
        color="#d9e7f7"
        transparent
        depthWrite={false}
        opacity={0.62}
        side={DoubleSide}
        forceSinglePass
      />
    </instancedMesh>
  );
}
