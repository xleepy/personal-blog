import type { Color, MeshBasicMaterial } from 'three';

const asphaltFragment = /* glsl */ `
  uniform float asphaltWetness;
  uniform float asphaltLamps;
  uniform vec3 asphaltLampColor;
  varying vec2 vAsphaltPosition;
  varying vec4 vLampReflection;

  vec3 shadeAsphalt(vec3 base) {
    if (asphaltWetness <= 0.0) {
      return base;
    }

    // Break up the moisture without a texture or flickering noise.
    vec2 p = vAsphaltPosition;
    float grain = 0.5 + 0.5 * sin(p.x * 17.0 + p.y * 22.0) * sin(p.x * 9.0 - p.y * 16.0);
    float wet = asphaltWetness * mix(0.82, 1.0, grain);
    vec3 pavement = base * (1.0 - 0.37 * wet);
    if (asphaltLamps <= 0.0) {
      return pavement;
    }

    vec2 offset = p - vLampReflection.xy;
    vec2 axis = vLampReflection.zw;
    float along = dot(offset, axis);
    float across = dot(offset, vec2(axis.y, -axis.x));
    float streakDistance = abs(along - 0.16);
    float width = abs(across + 0.015 * sin(along * 29.0));
    float glow = (1.0 - smoothstep(0.05, 0.29, width)) * (1.0 - smoothstep(0.20, 0.90, streakDistance));
    float streak = (1.0 - smoothstep(0.018, 0.105, width)) * (1.0 - smoothstep(0.10, 0.60, streakDistance));
    float gloss = (0.085 * glow + 0.18 * streak * mix(0.52, 1.0, grain)) * wet * wet;
    return pavement + asphaltLampColor * asphaltLamps * gloss;
  }
`;

export function createAsphaltShader(lampColor: Color) {
  const wetness = { value: 0 };
  const lamps = { value: 0 };
  const compile: MeshBasicMaterial['onBeforeCompile'] = (shader) => {
    shader.uniforms.asphaltWetness = wetness;
    shader.uniforms.asphaltLamps = lamps;
    shader.uniforms.asphaltLampColor = { value: lampColor };
    shader.vertexShader = /* glsl */ `
      attribute vec4 lampReflection;
      varying vec2 vAsphaltPosition;
      varying vec4 vLampReflection;
      ${shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vAsphaltPosition = position.xz;
        vLampReflection = lampReflection;
      `)}
    `;
    // Shade the opaque road before the standard output conversion and city fog.
    shader.fragmentShader = asphaltFragment + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      outgoingLight = shadeAsphalt(outgoingLight);
      #include <opaque_fragment>
    `);
  };
  return {
    compile,
    update({ amount, lampIntensity }: { amount: number; lampIntensity: number }) {
      wetness.value = amount;
      lamps.value = lampIntensity;
    },
  };
}
