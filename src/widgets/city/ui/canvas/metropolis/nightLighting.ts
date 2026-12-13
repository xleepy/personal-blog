import { Color, DataTexture, LinearFilter, type MeshBasicMaterial } from 'three';
import type { Lamp } from './cityLights';
import { MeshBuilder, type Point } from './meshBuilder';

// City coordinates span the boulevard and both park paths. Leave an unlit
// border so clamping the texture outside the district returns zero.
const SIZE = 512;
const SCALE = 8;
const LEFT = -36;
const BACK = -16;
const LIGHTS = {
  park: { width: 2.1, depth: 2.12, offset: 0.28, halo: 0.42 },
  street: { width: 2.75, depth: 3.2, offset: 0.82, halo: 0.52 },
  shelter: { width: 1.86, depth: 1.54, offset: 0.12, halo: 0.32 },
  shop: { width: 2.15, depth: 1.75, offset: 0.47, halo: 0.31 },
};

function paintPool(pixels: Uint8Array, { x, z, kind, color }: Lamp) {
  const { width, depth, offset } = LIGHTS[kind];
  const centerX = (x - LEFT) * SCALE;
  const centerZ = (z + offset - BACK) * SCALE;
  const rx = width * SCALE;
  const rz = depth * SCALE;
  const right = Math.min(SIZE - 1, centerX + rx);
  const front = Math.min(SIZE - 1, centerZ + rz);
  for (let row = Math.max(1, Math.floor(centerZ - rz)); row < front; row++) {
    const dz = (row + 0.5 - centerZ) / rz;
    for (let col = Math.max(1, Math.floor(centerX - rx)); col < right; col++) {
      const dx = (col + 0.5 - centerX) / rx;
      // Approximate inverse-square falloff below the raised bulb and taper
      // the outer rim to zero. Channels accumulate in linear light.
      const distance2 = dx * dx + dz * dz;
      const rim = Math.max(0, 1 - distance2 * distance2);
      const energy = 255 * rim * rim / (1 + 4.5 * distance2);
      const index = (row * SIZE + col) * 4;
      pixels[index] = Math.min(255, pixels[index] + color.r * energy);
      pixels[index + 1] = Math.min(255, pixels[index + 1] + color.g * energy);
      pixels[index + 2] = Math.min(255, pixels[index + 2] + color.b * energy);
    }
  }
}

// A single additive mesh gives the exposed bulbs small halos without a
// full-screen bloom pass. Real geometry in front of a bulb still occludes it.
export function buildLampHalos(lamps: readonly Lamp[]) {
  const halos = new MeshBuilder();
  const edge = new Color(0);
  for (const { x, y, z, kind, color } of lamps) {
    const { halo } = LIGHTS[kind];
    const core = color.clone().multiplyScalar(0.32);
    const glow = color.clone().multiplyScalar(0.048);
    const haze = color.clone().multiplyScalar(0.0026);
    const point = (index: number, radius: number): Point => {
      const angle = index * Math.PI / 6;
      return [x + radius * halo * Math.cos(angle), y + radius * halo * Math.sin(angle), z + 0.07];
    };
    for (let i = 0; i < 12; i++) {
      const next = i + 1;
      halos.triangle([x, y, z + 0.07], point(i, 0.18), point(next, 0.18), core, glow, glow);
      halos.quad(point(next, 0.18), point(i, 0.18), point(i, 0.46), point(next, 0.46), glow, haze);
      halos.quad(point(next, 0.46), point(i, 0.46), point(i, 1), point(next, 1), haze, edge);
    }
  }
  return halos.build();
}

// Additive light should vanish into the fog. Mixing in the fog color would
// brighten the black edge of every halo.
export const attenuateHalo: MeshBasicMaterial['onBeforeCompile'] = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', /* glsl */ `
    #ifdef USE_FOG
      gl_FragColor.a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  `);
};

// Bake fixed lights once per layout. Static surfaces and moving instances
// sample the same pool at their actual city position, before weather fog.
export function createNightLighting() {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const map = new DataTexture(pixels, SIZE, SIZE);
  map.magFilter = map.minFilter = LinearFilter;
  const strength = { value: 0 };
  const receive: MeshBasicMaterial['onBeforeCompile'] = (shader) => {
    shader.uniforms.lampMap = { value: map };
    shader.uniforms.lampStrength = strength;
    shader.vertexShader = 'varying vec3 vLampPosition;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          vLampPosition = (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vLampPosition = position;
        #endif
      `,
    );
    shader.fragmentShader = /* glsl */ `
      uniform sampler2D lampMap;
      uniform float lampStrength;
      varying vec3 vLampPosition;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      if (lampStrength > 0.0 && vLampPosition.y < 1.65) {
        vec2 uv = (vLampPosition.xz - vec2(${LEFT}.0, ${BACK}.0)) * ${SCALE / SIZE};
        vec3 light = texture2D(lampMap, uv).rgb * lampStrength;
        light *= 1.0 - smoothstep(0.44, 1.65, vLampPosition.y);
        // The small scattered term keeps light visible on dark asphalt.
        // Brighter surfaces such as snow return more of the lamp color.
        outgoingLight += light * (0.062 + outgoingLight * vec3(3.6, 2.15, 1.15));
      }
      #include <opaque_fragment>
    `);
  };
  return {
    receive,
    setLamps(lamps: readonly Lamp[]) {
      pixels.fill(0);
      for (const lamp of lamps) {
        paintPool(pixels, lamp);
      }
      map.needsUpdate = true;
    },
    setIntensity(intensity: number) {
      strength.value = intensity * intensity;
    },
    dispose() {
      map.dispose();
    },
  };
}
