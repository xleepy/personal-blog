import { PUDDLE_CLOCK_PERIOD, PUDDLE_RIPPLE_LIFETIME } from './roadPuddles';

export const puddleFragment = /* glsl */ `
  uniform float puddleClock;
  uniform float puddleRain;
  uniform float puddleDaylight;
  uniform vec2 puddleImpactAge;
  varying vec2 vAsphaltPosition;
  flat varying vec4 vPuddlePatch;

  float puddleRandom(vec2 key) {
    return fract(sin(dot(key, vec2(127.1, 311.7))) * 43758.5453);
  }

  float puddleRipple(vec2 point, vec2 radii, vec2 pixelSpan, float seed) {
    // Each stream has one candidate impact per second, with jitter in place
    // and an independent phase. Forecast intensity chooses which impacts occur.
    float time = puddleClock + fract(seed * 1.37);
    float age = fract(time);
    float youngestImpactAge = puddleImpactAge.x;
    float oldestImpactAge = puddleImpactAge.y;
    if (age < youngestImpactAge || age > oldestImpactAge) {
      return 0.0;
    }
    vec2 key = vec2(seed, mod(floor(time), ${PUDDLE_CLOCK_PERIOD}.0));
    if (puddleRandom(key) > puddleRain) {
      return 0.0;
    }
    vec2 center = (vec2(puddleRandom(key + 4.1), puddleRandom(key + 9.2)) - 0.5) * radii * 0.85;
    vec2 offset = point - center;
    float distanceToImpact = length(offset);
    float life = age / ${PUDDLE_RIPPLE_LIFETIME};
    float radius = min(radii.x, radii.y) * mix(0.10, 1.40, life);
    float pixelWidth = dot(abs(offset) / max(distanceToImpact, 0.001), pixelSpan);
    float feather = max(0.007, pixelWidth * 0.56);
    float halfBand = 0.022;
    float distanceToRing = distanceToImpact - radius;
    float ring = smoothstep(-halfBand - feather, -halfBand + feather, distanceToRing)
      - smoothstep(halfBand - feather, halfBand + feather, distanceToRing);
    float envelope = smoothstep(0.0, 0.14, life) * (1.0 - smoothstep(0.18, 1.0, life));
    return ring * envelope;
  }

  float shadePuddle(inout vec3 pavement, float wetness) {
    float pooled = smoothstep(0.42, 0.90, wetness);
    if (pooled <= 0.0) {
      return 0.0;
    }

    // A lower waterline contracts the irregular outline as the road dries.
    vec2 radii = vPuddlePatch.zw * mix(0.36, 1.0, sqrt(pooled));
    vec2 point = vAsphaltPosition - vPuddlePatch.xy;
    vec2 normalized = point / radii;
    float edge = length(normalized) + 0.058 * sin(5.0 * normalized.x - 3.0 * normalized.y)
      + 0.038 * sin(7.0 * normalized.y + 2.0 * normalized.x);
    // Evaluate pixel derivatives before the per-fragment puddle boundary check.
    vec2 pixelSpan = fwidth(vAsphaltPosition);
    float edgeFeather = clamp(length(pixelSpan / radii) * 0.45, 0.045, 0.22);
    float mask = (1.0 - smoothstep(0.98 - edgeFeather, 0.98 + edgeFeather, edge))
      * smoothstep(0.0, 0.23, pooled);
    if (mask <= 0.0) {
      return 0.0;
    }

    float ripples = 0.0;
    if (puddleRain > 0.0) {
      float seed = puddleRandom(vPuddlePatch.xy);
      ripples = puddleRipple(point, radii, pixelSpan, seed) + puddleRipple(point, radii, pixelSpan, seed + 0.57);
    }
    vec3 sky = mix(vec3(0.026, 0.047, 0.077), vec3(0.17, 0.23, 0.29), puddleDaylight);
    vec3 water = pavement * 0.62 + sky * 0.34;
    water *= 1.0 - 0.22 * smoothstep(0.70, 1.0, edge);
    water += mix(vec3(0.085, 0.136, 0.192), vec3(0.155, 0.225, 0.270), puddleDaylight) * min(1.0, ripples);
    pavement = mix(pavement, water, mask);
    return mask;
  }
`;
