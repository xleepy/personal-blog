export const RAIN_VOLUME = { width: 50, height: 35, depth: 20 };

export const rainVertexShader = /* glsl */ `
  attribute vec4 drop;
  uniform float rainStrength;
  uniform float density;
  uniform float fallPhase;
  uniform float drawingBufferHeight;
  uniform vec2 windOffset;
  uniform vec2 windVelocity;
  varying vec2 vStreak;
  varying float vOpacity;

  void main() {
    // Whole traversals per cycle let the CPU wrap time without jumping any drop.
    float fallSpeed = floor(mix(12.0, 28.0, drop.w) + 0.5);
    vec3 inVolume = fract(drop.xyz + vec3(windOffset.x, -fallPhase * fallSpeed, windOffset.y));
    const vec3 volumeSize = vec3(${RAIN_VOLUME.width}.0, ${RAIN_VOLUME.height}.0, ${RAIN_VOLUME.depth}.0);
    vec3 center = vec3(-0.5 * volumeSize.x, -10.0, -22.0) + inVolume * volumeSize;
    vec3 velocity = vec3(windVelocity.x, -fallSpeed, windVelocity.y);
    float trailSeconds = mix(0.026, 0.050, rainStrength);
    float streakWidth = mix(0.040, 0.072, rainStrength) * mix(0.70, 1.20, drop.w);
    vec3 across = normalize(vec3(fallSpeed, windVelocity.x, 0.0));
    vec4 viewCenter = modelViewMatrix * vec4(center - velocity * position.y * trailSeconds, 1.0);
    vec4 viewAcross = modelViewMatrix * vec4(across, 0.0);
    float pixelsPerUnit = drawingBufferHeight * projectionMatrix[1][1] * length(viewAcross.xy) / (-2.0 * viewCenter.z);
    // Cover a pixel even at a distance, and compensate opacity to keep thin drops faint.
    float drawWidth = max(streakWidth, 1.8 / pixelsPerUnit);

    // Fade drops before wrapping so none visibly jump between the edges of the volume.
    vec3 edge = min(inVolume, 1.0 - inVolume);
    vec3 edgeFade = smoothstep(vec3(0.0), vec3(0.045, 0.06, 0.13), edge);
    float depthFade = mix(0.50, 1.0, inVolume.z);
    float densityFade = smoothstep(0.0, max(12.0, density * 0.12), density - float(gl_InstanceID));
    vOpacity = edgeFade.x * edgeFade.y * edgeFade.z * depthFade * densityFade
      * mix(0.52, 0.75, rainStrength) * mix(0.70, 1.0, drop.w) * (streakWidth / drawWidth);
    vStreak = position.xy;
    gl_Position = projectionMatrix * (viewCenter + viewAcross * position.x * drawWidth);
  }
`;

export const rainFragmentShader = /* glsl */ `
  uniform vec3 tint;
  varying vec2 vStreak;
  varying float vOpacity;

  void main() {
    float halfWidth = mix(0.48, 0.09, vStreak.y);
    float sides = 1.0 - smoothstep(0.0, halfWidth, abs(vStreak.x));
    float tip = smoothstep(0.0, 0.15, vStreak.y);
    float tail = 1.0 - smoothstep(0.24, 1.0, vStreak.y);
    gl_FragColor = vec4(tint, vOpacity * sides * tip * tail);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
