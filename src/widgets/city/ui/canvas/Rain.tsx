import { useRef, useState } from 'react';
import { Color, MathUtils, Vector2, type InstancedBufferGeometry, type Mesh, type ShaderMaterial } from 'three';
import { useCityFrame } from './cityFrame';
import { getPrecipitationStep, placePrecipitation, projectWind } from './precipitationFrame';
import { rainFragmentShader, rainVertexShader, RAIN_VOLUME } from './rainShader';

const MAX_DROPS = 3_100;
const MAX_VISIBLE_RATE = 12; // mm/h
const STREAK_QUAD = new Float32Array([
  -0.5, 0, 0,
  0.5, 0, 0,
  -0.5, 1, 0,
  0.5, 1, 0,
]);
const QUAD_INDICES = new Uint16Array([0, 1, 2, 2, 1, 3]);

function createDropSeeds() {
  // XYZ are the initial position in the volume. W varies the drop's size and speed.
  return Float32Array.from({ length: MAX_DROPS * 4 }, () => Math.random());
}

export function Rain({
  rate,
  windSpeed = 0,
  windDirection = 0,
  reducedMotion = false,
  zoom = 1,
}: {
  rate: number; // mm/h
  windSpeed?: number; // km/h
  windDirection?: number; // direction the wind comes from
  reducedMotion?: boolean;
  zoom?: number;
}) {
  const meshRef = useRef<Mesh<InstancedBufferGeometry, ShaderMaterial>>(null);
  const [seeds] = useState(createDropSeeds);

  const visibleRate = MathUtils.clamp(rate, 0, MAX_VISIBLE_RATE);
  const targetStrength = Math.log1p(1.75 * visibleRate) / Math.log1p(1.75 * MAX_VISIBLE_RATE);
  const [initialUniforms] = useState(() => ({
    rainStrength: { value: targetStrength },
    density: { value: 0 },
    fallPhase: { value: 0 },
    drawingBufferHeight: { value: 1 },
    windOffset: { value: new Vector2() },
    windVelocity: { value: new Vector2() },
    tint: { value: new Color('#c7d4df') },
  }));

  useCityFrame(({ camera, renderer }, delta) => {
    const mesh = meshRef.current;
    if (!mesh) {
      return;
    }

    // R3F copies uniform entries when applying the material props.
    const uniforms = mesh.material.uniforms as typeof initialUniforms;
    const step = getPrecipitationStep(delta, reducedMotion);
    const currentStrength = reducedMotion
      ? targetStrength
      : MathUtils.damp(uniforms.rainStrength.value, targetStrength, 4, step);

    // At this point the final faded drops would be subpixel. Stop drawing clear frames.
    const dropsHaveFaded = targetStrength === 0 && currentStrength < 0.002;
    const rainStrength = dropsHaveFaded ? 0 : currentStrength;
    const density = MAX_DROPS * rainStrength ** 0.82;

    uniforms.rainStrength.value = rainStrength;
    uniforms.density.value = density;
    mesh.geometry.instanceCount = Math.ceil(density);
    mesh.visible = density > 0;
    if (!mesh.visible) {
      return;
    }

    placePrecipitation(mesh, camera, zoom);
    uniforms.drawingBufferHeight.value = Math.max(1, renderer.domElement.height);

    const wind = projectWind(windSpeed, windDirection, camera.rotation.y, 0.17);
    uniforms.windVelocity.value.set(wind.x, wind.z);
    const offset = uniforms.windOffset.value;
    offset.x = MathUtils.euclideanModulo(offset.x + wind.x * step / RAIN_VOLUME.width, 1);
    offset.y = MathUtils.euclideanModulo(offset.y + wind.z * step / RAIN_VOLUME.depth, 1);

    // Using the height as the period makes the shader's integer traversal rates scene units/s.
    const fallAdvance = step / RAIN_VOLUME.height;
    uniforms.fallPhase.value = MathUtils.euclideanModulo(uniforms.fallPhase.value + fallAdvance, 1);
  });

  return (
    <mesh
      ref={meshRef}
      frustumCulled={false}
      visible={false}
    >
      <instancedBufferGeometry instanceCount={0}>
        <bufferAttribute attach="attributes-position" args={[STREAK_QUAD, 3]} />
        <bufferAttribute attach="index" args={[QUAD_INDICES, 1]} />
        <instancedBufferAttribute attach="attributes-drop" args={[seeds, 4]} />
      </instancedBufferGeometry>
      <shaderMaterial
        uniforms={initialUniforms}
        vertexShader={rainVertexShader}
        fragmentShader={rainFragmentShader}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}
