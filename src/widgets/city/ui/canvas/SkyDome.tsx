import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber/legacy';
import {
  BackSide,
  Color,
  HalfFloatType,
  MathUtils,
  Matrix3,
  Matrix4,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { Atmosphere } from './atmosphere';
import { CITY_FRAME_PRIORITY, useCityFrame } from './cityFrame';
import { CityFrameSchedule } from './CityFrameSchedule';
import type { CitySunlight } from './citySunlight';
import type { getSolarVisuals } from './solar';
import { getSkyView } from './celestial';
import { createCloudNoise } from './cloudNoise';
import { CLOUD_SHADER } from './cloudShader';
import { DESKTOP_MARCH_STEPS, getSkyMarchSteps, getSkyTargetDimension, getSkyTargetScale } from './skyPass';

const HORIZON_FADE_START = MathUtils.degToRad(1);
const HORIZON_FADE_END = MathUtils.degToRad(13);
// Shader offset per second per km/h of forecast wind, tuned for visible cloud drift.
const CLOUD_DRIFT_PER_KMH = 0.0036;

const vertexShader = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = `
  uniform vec3 topColor, horizonColor, sunDirection, sunColor, cloudColor;
  uniform vec3 moonDirection, moonLightDirection;
  uniform mat3 starFrame;
  uniform vec2 cloudOffset;
  uniform vec2 cloudHorizonBand;
  uniform float cover, haze, daylight, sunVisibility, celestialVisibility, storm;
  uniform float moonSinRadius, moonFraction, cloudHorizonFade;
  varying vec3 vDirection;
  const vec3 moonColor = vec3(0.79, 0.88, 1.0);

  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  ${CLOUD_SHADER}

  void main() {
    vec3 dir = normalize(vDirection);
    // Soften the transition across the horizon when the camera frames a low Sun.
    float elevation = 0.5 * (dir.y + sqrt(dir.y * dir.y + 0.0064));
    float gradient = pow(clamp(elevation, 0.0, 1.0), 0.45);
    vec3 sky = mix(horizonColor, topColor, gradient);
    float horizon = exp(-elevation * 7.0);
    // Desaturate heavy weather without introducing a daylight-grey night sky.
    float luminance = dot(sky, vec3(0.2126, 0.7152, 0.0722));
    vec3 muted = mix(vec3(luminance), cloudColor * 0.7, 0.35);
    sky = mix(sky, muted, haze * (0.8 + horizon * 0.2));

    float sunDot = max(dot(dir, sunDirection), 0.0);
    float aboveHorizon = smoothstep(-0.018, 0.005, sunDirection.y);
    float halo = pow(sunDot, 19.0) * 0.14 + pow(sunDot, 296.0) * 0.27;
    sky += sunColor * vec3(1.0, 0.83, 0.46) * halo * aboveHorizon * sunVisibility;
    float twilight = exp(-abs(sunDirection.y) * 15.0) * (1.0 - haze) * (1.0 - daylight * 0.35);
    sky += sunColor * pow(sunDot, 3.0) * horizon * twilight * 0.12;

    float moonDot = max(dot(dir, moonDirection), 0.0);
    float moonlight = pow(moonFraction, 2.5) * smoothstep(0.0, 0.22, moonDirection.y)
      * (1.0 - daylight) * celestialVisibility;
    float moonHalo = pow(moonDot, 12.0);
    sky += moonColor * moonlight * (0.003 + moonHalo * 0.028 + pow(moonDot, 85.0) * 0.11);
    vec3 moonScatter = moonColor * moonlight * (0.008 + moonHalo * 0.034);

    // Shade a sphere in the tangent plane. The projected Sun sets the bright limb.
    float pixelAngle = 0.45 * max(length(dFdx(dir)), length(dFdy(dir)));
    float moonDisc = 0.0;
    float moonSurfaceLight = 0.0;
    if (moonDot > 0.9995 && dir.y > -pixelAngle) {
      vec3 offset = (dir - moonDirection * moonDot) / moonSinRadius;
      float radius = length(offset);
      float edge = max(pixelAngle / moonSinRadius, 0.001);
      moonDisc = (1.0 - smoothstep(1.0 - edge, 1.0 + edge, radius)) * smoothstep(-pixelAngle, pixelAngle, dir.y);
      vec3 normal = offset / max(1.0, radius) - moonDirection * sqrt(max(0.0, 1.0 - radius * radius));
      float incidence = dot(normal, moonLightDirection);
      float phaseEdge = min(0.18, edge * 0.35);
      moonSurfaceLight = smoothstep(-phaseEdge, phaseEdge, incidence) * (0.72 + 0.28 * max(incidence, 0.0));
    }

    // Each star keeps its brightness. Brighter stars emerge earlier in twilight.
    vec3 equatorial = starFrame * dir;
    vec2 starUV = vec2(
      mod((atan(equatorial.y, equatorial.x) / 6.2831853 + 0.5) * 1536.0, 1536.0),
      asin(clamp(equatorial.z, -1.0, 1.0)) * 240.0
    );
    vec2 cell = floor(starUV), local = fract(starUV) - 0.5;
    float seed = hash(cell);
    float starFootprint = length(dFdx(equatorial)) * 240.0;
    float star = (1.0 - smoothstep(0.015, min(0.45, 0.12 + starFootprint), length(local))) * step(0.996, seed);
    float brightness = clamp((seed - 0.996) / 0.004, 0.0, 1.0);
    float fadeStart = sin(radians(mix(12.0, 4.0, brightness)));
    float fadeEnd = sin(radians(mix(18.0, 10.0, brightness)));
    float visibility = smoothstep(fadeStart, fadeEnd, -sunDirection.y) * celestialVisibility;
    float starLight = star * mix(0.12, 1.0, brightness * brightness) * visibility * smoothstep(0.0, 0.15, dir.y);

    float celestialTransmission = 1.0;
    vec3 cloudySky = upperClouds(sky, dir, twilight, moonScatter, celestialTransmission);
    cloudySky = lowerClouds(cloudySky, dir, moonScatter, celestialTransmission);
    // Soften the visible cloud contrast while preserving direct-light occlusion.
    float aboveCityHorizon = smoothstep(cloudHorizonBand.x, cloudHorizonBand.y, gl_FragCoord.y);
    sky = mix(cloudySky, sky, cloudHorizonFade * (1.0 - aboveCityHorizon));
    sky = mix(sky, muted, haze * horizon * 0.48);
    sky += vec3(0.55, 0.65, 0.85) * starLight * (1.0 - moonDisc) * celestialTransmission;
    float moonContrast = mix(1.05, 0.40, daylight) * mix(0.4, 1.0, smoothstep(0.0, 0.22, moonDirection.y));
    sky += moonColor * moonDisc * moonSurfaceLight * moonContrast * smoothstep(0.002, 0.02, moonFraction)
      * celestialTransmission * celestialVisibility;
    // Store direct-light transmission separately from the linear sky color.
    float sunTransmission = celestialTransmission * celestialVisibility * (1.0 - haze * horizon * 0.48);
    gl_FragColor = vec4(max(sky, vec3(0.0)), sunTransmission);
  }
`;

const compositeShader = `
  uniform sampler2D skyTexture;
  uniform vec2 outputResolution;
  uniform vec3 sunDirection, sunColor;
  uniform float sunVisibility;
  uniform vec2 sunUV;

  void main() {
    vec4 sky = texture2D(skyTexture, gl_FragCoord.xy / outputResolution);
    // Keep the disc round even near the edge of a wide view.
    float sunRadius = 0.0105 * outputResolution.y;
    float radius = distance(gl_FragCoord.xy, sunUV * outputResolution);
    float disc = 1.0 - smoothstep(sunRadius - 0.5, sunRadius + 0.5, radius);
    float innerGlow = 0.39 * (1.0 - smoothstep(0.0, 5.2 * sunRadius, radius));
    float aboveHorizon = smoothstep(-0.018, 0.005, sunDirection.y);
    float transmission = aboveHorizon * sunVisibility * sky.a;
    vec3 discColor = mix(sunColor, vec3(1.0, 1.0, 0.87), 0.68);
    vec3 color = mix(sky.rgb, discColor, max(disc, innerGlow) * transmission);
    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
    #include <colorspace_fragment>
  }
`;

type SkyDomeProps = {
  covered: boolean;
  sky: ReturnType<typeof getSolarVisuals>;
  skyPixelBudget: number;
  sunlight: CitySunlight;
  visuals: Atmosphere;
  reducedMotion: boolean;
  cityTiltRef: RefObject<number>;
  windSpeed?: number;
  windDirection?: number;
};

function shaderDaylight(sunHeight: number) {
  return Math.max(0, Math.min(1, (sunHeight + 0.22) / 0.16));
}

export function SkyDome({
  covered,
  sky,
  skyPixelBudget,
  sunlight,
  visuals,
  reducedMotion,
  cityTiltRef,
  windSpeed = 0,
  windDirection = 270,
}: SkyDomeProps) {
  const { timeVisuals, moon, stars } = sky;
  const gl = useThree((state) => state.renderer);
  const invalidate = useThree((state) => state.invalidate);

  const materialRef = useRef<ShaderMaterial>(null);
  const compositeRef = useRef<ShaderMaterial>(null);
  const lastProjection = useRef(new Matrix4());
  const cachedSky = useRef<{ cameraWorld: Matrix4; tilt: number; marchSteps: number } | null>(null);
  const transitionRemaining = useRef(1);

  // Apply every new forecast, clock tick or preview before reusing the sky texture.
  useLayoutEffect(() => {
    transitionRemaining.current = 1;
    cachedSky.current = null;
  }, [sky, visuals, reducedMotion]);

  useEffect(() => {
    const canvas = gl.domElement;
    const restoreSky = () => {
      cachedSky.current = null;
      invalidate();
    };
    canvas.addEventListener('webglcontextrestored', restoreSky);
    return () => canvas.removeEventListener('webglcontextrestored', restoreSky);
  }, [gl, invalidate]);

  const [noiseTexture] = useState(createCloudNoise);
  const [skyScene] = useState(() => new Scene());
  const [skyTarget] = useState(() => {
    const supportsFloat = gl.extensions.has('EXT_color_buffer_float')
      || gl.extensions.has('EXT_color_buffer_half_float');
    return new WebGLRenderTarget(1, 1, {
      type: supportsFloat ? HalfFloatType : UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
  });

  useEffect(() => () => {
    noiseTexture.dispose();
    skyTarget.dispose();
  }, [noiseTexture, skyTarget]);

  const targets = useMemo(() => ({
    top: new Color(timeVisuals.zenithColor),
    horizon: new Color(timeVisuals.horizonColor),
    sun: new Color(timeVisuals.sunGlowColor),
    cloud: new Color(timeVisuals.cloudTint),
    direction: new Vector3(...timeVisuals.sunPosition).normalize(),
    moonDirection: new Vector3(...moon.direction),
    moonLightDirection: new Vector3(...moon.lightDirection).normalize(),
    starFrame: new Matrix3().set(...stars),
  }), [timeVisuals, moon, stars]);

  const [uniforms] = useState(() => ({
    topColor: { value: targets.top.clone() },
    horizonColor: { value: targets.horizon.clone() },
    sunColor: { value: targets.sun.clone() },
    cloudColor: { value: targets.cloud.clone() },

    sunDirection: { value: targets.direction.clone() },
    moonDirection: { value: targets.moonDirection.clone() },
    moonLightDirection: { value: targets.moonLightDirection.clone() },
    moonSinRadius: { value: moon.sinRadius },
    moonFraction: { value: moon.fraction },
    starFrame: { value: targets.starFrame.clone() },

    cloudOffset: { value: new Vector2(3.2, 1.7) },
    cloudHorizonBand: { value: new Vector2() },
    cloudHorizonFade: { value: visuals.cloudHorizonFade },
    cover: { value: visuals.cloudCover },

    haze: { value: visuals.skyMute },
    daylight: { value: shaderDaylight(targets.direction.y) },
    sunVisibility: { value: visuals.sunVisibility },
    celestialVisibility: { value: visuals.celestialVisibility },
    storm: { value: visuals.rainIntensity / 1.55 },

    cloudNoise: { value: noiseTexture },
    lowCover: { value: visuals.lowCloudCover },
    highCover: { value: visuals.highCloudCover },
    cloudDepth: { value: visuals.cloudDepth },
    flatness: { value: visuals.cloudFlatness },
    raggedness: { value: visuals.cloudRaggedness },
    waves: { value: visuals.cloudWaves },
    opticalDepth: { value: visuals.cloudOpticalDepth },
    marchSteps: { value: DESKTOP_MARCH_STEPS },
  }));
  const [compositeUniforms] = useState(() => ({
    skyTexture: { value: skyTarget.texture },
    sunUV: sunlight.sunUV,
    outputResolution: { value: new Vector2() },
    sunDirection: uniforms.sunDirection,
    sunColor: uniforms.sunColor,
    sunVisibility: { value: visuals.sunVisibility },
  }));

  useCityFrame((state, delta) => {
    const uniforms = materialRef.current?.uniforms;
    const composite = compositeRef.current?.uniforms;
    if (!uniforms || !composite) {
      return;
    }

    // Finish exponential easing at the exact targets before retaining the texture.
    const decay = reducedMotion ? 0 : Math.exp(-Math.max(delta, 0) * 3);
    const remaining = transitionRemaining.current * decay;
    transitionRemaining.current = remaining < 1e-5 ? 0 : remaining;
    const alpha = transitionRemaining.current === 0 ? 1 : 1 - decay;

    // Keep the Sun and camera together on a resize or large clock/location jump.
    const projection = state.camera.projectionMatrix;
    const projectionChanged = !projection.equals(lastProjection.current);
    if (projectionChanged) {
      lastProjection.current.copy(projection);
      cachedSky.current = null;
    }
    const sunJumped = uniforms.sunDirection.value.dot(targets.direction) < 0.96;
    const sunAlpha = projectionChanged || sunJumped ? 1 : alpha;
    const view = getSkyView(sky.direction, sky.latitude, projection.elements[0]);
    const rotation = state.camera.rotation;
    // End a wrapped turn at the exact target so the cached camera matrix stays stable.
    if (sunAlpha === 1) {
      rotation.set(view.pitch, view.yaw, 0, 'YXZ');
    } else {
      const turn = view.yaw - rotation.y;
      const yaw = rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) * sunAlpha;
      const pitch = rotation.x + (view.pitch - rotation.x) * sunAlpha;
      rotation.set(pitch, yaw, 0, 'YXZ');
    }
    // Fiber parents the camera to the city scene. The separate sky scene renders first.
    state.camera.updateMatrixWorld();

    uniforms.topColor.value.lerp(targets.top, alpha);
    uniforms.horizonColor.value.lerp(targets.horizon, alpha);
    uniforms.sunColor.value.lerp(targets.sun, alpha);
    uniforms.cloudColor.value.lerp(targets.cloud, alpha);
    uniforms.sunDirection.value.lerp(targets.direction, sunAlpha).normalize();

    // Smooth clock ticks, and place the Moon immediately after a location or preview jump.
    const moonMovedSlightly = uniforms.moonDirection.value.dot(targets.moonDirection) > 0.999;
    const moonAlpha = moonMovedSlightly ? alpha : 1;
    uniforms.moonDirection.value.lerp(targets.moonDirection, moonAlpha).normalize();
    uniforms.moonLightDirection.value.lerp(targets.moonLightDirection, moonAlpha).normalize();
    uniforms.moonSinRadius.value += (moon.sinRadius - uniforms.moonSinRadius.value) * moonAlpha;
    uniforms.moonFraction.value += (moon.fraction - uniforms.moonFraction.value) * moonAlpha;
    uniforms.starFrame.value.copy(targets.starFrame);

    const approach = (current: number, target: number) => current + (target - current) * alpha;
    uniforms.cover.value = approach(uniforms.cover.value, visuals.cloudCover);
    uniforms.lowCover.value = approach(uniforms.lowCover.value, visuals.lowCloudCover);
    uniforms.highCover.value = approach(uniforms.highCover.value, visuals.highCloudCover);
    uniforms.cloudDepth.value = approach(uniforms.cloudDepth.value, visuals.cloudDepth);
    uniforms.flatness.value = approach(uniforms.flatness.value, visuals.cloudFlatness);
    uniforms.raggedness.value = approach(uniforms.raggedness.value, visuals.cloudRaggedness);
    uniforms.waves.value = approach(uniforms.waves.value, visuals.cloudWaves);
    uniforms.opticalDepth.value = approach(uniforms.opticalDepth.value, visuals.cloudOpticalDepth);
    uniforms.cloudHorizonFade.value = approach(uniforms.cloudHorizonFade.value, visuals.cloudHorizonFade);
    uniforms.marchSteps.value = getSkyMarchSteps(state.size.width);

    uniforms.haze.value = approach(uniforms.haze.value, visuals.skyMute);
    uniforms.sunVisibility.value = approach(uniforms.sunVisibility.value, visuals.sunVisibility);
    // R3F copies scalar uniforms for each material.
    composite.sunVisibility.value = uniforms.sunVisibility.value;
    uniforms.celestialVisibility.value = approach(uniforms.celestialVisibility.value, visuals.celestialVisibility);
    uniforms.storm.value = approach(uniforms.storm.value, visuals.rainIntensity / 1.55);
    uniforms.daylight.value = approach(uniforms.daylight.value, shaderDaylight(targets.direction.y));

    // Preserve real-time drift down to 10 fps while capping jumps on tab resume.
    const step = reducedMotion ? 0 : Math.min(delta, 0.1);
    const speed = Math.max(0, Math.min(windSpeed, 100)) * CLOUD_DRIFT_PER_KMH;
    const angle = windDirection * Math.PI / 180;
    uniforms.cloudOffset.value.x -= Math.sin(angle) * speed * step;
    uniforms.cloudOffset.value.y += Math.cos(angle) * speed * step;

    sunlight.update({
      direction: uniforms.sunDirection.value,
      visibility: uniforms.sunVisibility.value,
      camera: state.camera,
      sky: skyTarget.texture,
    });
  }, { priority: CITY_FRAME_PRIORITY.camera });

  // Metropolis has now framed the city using the updated camera.
  useFrame((state) => {
    const uniforms = materialRef.current?.uniforms;
    const composite = compositeRef.current?.uniforms;
    if (!uniforms || !composite) {
      return;
    }

    const scale = getSkyTargetScale(state.size.width, state.size.height, skyPixelBudget);
    const width = getSkyTargetDimension(state.size.width, scale);
    const height = getSkyTargetDimension(state.size.height, scale);
    if (skyTarget.width !== width || skyTarget.height !== height) {
      skyTarget.setSize(width, height);
      cachedSky.current = null;
    }

    gl.getDrawingBufferSize(composite.outputResolution.value);
    const tilt = cityTiltRef.current;
    const marchSteps = uniforms.marchSteps.value;
    const cloudless = visuals.lowCloudCover === 0 && visuals.highCloudCover === 0;
    const canCache = !reducedMotion && transitionRemaining.current === 0 && (cloudless || windSpeed === 0);
    const cached = cachedSky.current;
    if (canCache && cached && cached.tilt === tilt && cached.marchSteps === marchSteps
      && cached.cameraWorld.equals(state.camera.matrixWorld)) {
      return;
    }

    cachedSky.current = null;
    const projectionY = state.camera.projectionMatrix.elements[5];
    // Project rays along the city's ground plane into offscreen pixel coordinates.
    uniforms.cloudHorizonBand.value.set(
      height * 0.5 * (1 + projectionY * Math.tan(tilt + HORIZON_FADE_START)),
      height * 0.5 * (1 + projectionY * Math.tan(tilt + HORIZON_FADE_END)),
    );

    const previousTarget = gl.getRenderTarget();
    try {
      gl.setRenderTarget(skyTarget);
      gl.render(skyScene, state.camera);
      if (canCache) {
        cachedSky.current = { cameraWorld: state.camera.matrixWorld.clone(), tilt, marchSteps };
      }
    } finally {
      gl.setRenderTarget(previousTarget);
    }
  }, { priority: CITY_FRAME_PRIORITY.skyPass });

  return (
    <>
      {createPortal(
        <mesh>
          <sphereGeometry args={[500, 48, 24]} />
          <shaderMaterial
            key={fragmentShader}
            ref={materialRef}
            vertexShader={vertexShader}
            fragmentShader={fragmentShader}
            uniforms={uniforms}
            side={BackSide}
            depthWrite={false}
            fog={false}
            toneMapped={false}
          />
        </mesh>,
        skyScene,
      )}
      <CityFrameSchedule
        skyScene={skyScene}
        skyTarget={skyTarget}
        covered={covered}
        reducedMotion={reducedMotion}
      />
      {/* Draw after opaque scenery so its depth can reject hidden sky pixels. */}
      <mesh renderOrder={100}>
        <sphereGeometry args={[500, 48, 24]} />
        <shaderMaterial
          key={compositeShader}
          ref={compositeRef}
          vertexShader={vertexShader}
          fragmentShader={compositeShader}
          uniforms={compositeUniforms}
          side={BackSide}
          depthWrite={false}
          fog={false}
          toneMapped={false}
        />
      </mesh>
    </>
  );
}
