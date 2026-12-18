import {
  DepthTexture, DoubleSide, Layers, LessEqualCompare, LinearFilter, MathUtils, Matrix4, Quaternion, RedFormat,
  ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type MeshBasicMaterial, type Scene, type Texture, type WebGLRenderer,
} from 'three';

const SHADOW_LAYER = 1;
const SHADOW_PIXEL_BUDGET = 800 * 1120;
const EDGE_FADE = 0.04;
const MIN_SHADOW_ELEVATION = 0.34;
export const MAX_SHADOW_SLOPE = 1 / MIN_SHADOW_ELEVATION;

// Keep a city unit of padding at either end inside the fade. Allocate in
// blocks so small changes to the view can reuse the same depth texture.
function mapExtent(visible: number) {
  const padded = (visible + 2) / (1 - 2 * EDGE_FADE);
  return 8 * Math.ceil(padded / 8);
}

export const shadowCasterLayers = new Layers();
shadowCasterLayers.enable(SHADOW_LAYER);

// Project the city onto the park along the sunlight. Store the highest point
// on each ray so raised paths, asphalt and snow can share the same shadow map.
const projection = /* glsl */ `
  uniform vec2 shadowSlope;
  uniform vec4 groundBounds;

  vec3 cityShadowCoord(vec3 p) {
    vec2 ground = p.xz + p.y * shadowSlope;
    return vec3((ground + groundBounds.xy) * groundBounds.zw, 1.0 - p.y / 16.0);
  }
`;

const shadowVertex = /* glsl */ `
  ${projection}
  void main() {
    // All parts share city coordinates before the view straightens the skyline.
    vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      p = instanceMatrix * p;
    #endif
    gl_Position = vec4(cityShadowCoord(p.xyz) * 2.0 - 1.0, 1.0);
    // Clip the lawn below y = 0.024 before rasterizing it into the depth map.
    gl_Position.z += 0.003;
  }
`;

const shadowFragment = /* glsl */ `
  uniform highp sampler2DShadow cityDepth;
  uniform sampler2D citySky;
  uniform vec2 sunUV;
  uniform float directLight;
  uniform float softness;
  varying vec3 vCityShadow;

  float groundShadow() {
    vec2 uv = vCityShadow.xy;
    float height = (1.0 - vCityShadow.z) * 16.0;
    if (directLight <= 0.0 || height > 0.22) {
      return 0.0;
    }

    vec2 edge = min(uv, 1.0 - uv);
    float fade = smoothstep(0.0, ${EDGE_FADE}, min(edge.x, edge.y));
    float ground = 1.0 - smoothstep(0.09, 0.22, height);
    // The remaining bias keeps raised paths from shadowing themselves.
    // Rotate the four filtered comparisons off the axes to soften stair steps.
    float z = vCityShadow.z - 0.0005;
    vec2 radius = softness / vec2(textureSize(cityDepth, 0));
    vec2 d = radius * vec2(1.0, 0.5);
    vec2 e = radius * vec2(-0.5, 1.0);
    float lit = 0.25 * (
      texture(cityDepth, vec3(uv + d, z)) +
      texture(cityDepth, vec3(uv - d, z)) +
      texture(cityDepth, vec3(uv + e, z)) +
      texture(cityDepth, vec3(uv - e, z))
    );
    float transmission = texture2D(citySky, sunUV).a;
    return (1.0 - lit) * directLight * transmission * ground * fade;
  }
`;

type SunFrame = {
  direction: Vector3;
  visibility: number;
  camera: Camera;
  sky: Texture;
};

export type CitySunlight = ReturnType<typeof createCitySunlight>;

export function createCitySunlight() {
  const depth = new DepthTexture(1, 1);
  depth.compareFunction = LessEqualCompare;
  depth.minFilter = LinearFilter;
  depth.magFilter = LinearFilter;
  const target = new WebGLRenderTarget(1, 1, { depthTexture: depth, format: RedFormat });
  const clip = new Matrix4();
  const groundBounds = { value: new Vector4() };
  const shadowSlope = { value: new Vector2() };
  const softness = { value: 0 };
  const sunUV = { value: new Vector2() };
  const citySky = { value: null as Texture | null };
  const directLight = { value: 0 };
  const screen = new Vector3();
  const inverse = new Quaternion();
  const caster = new ShaderMaterial({
    uniforms: { shadowSlope, groundBounds },
    vertexShader: shadowVertex,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    side: DoubleSide,
    colorWrite: false,
  });

  function frameGround(city: Matrix4, cameraProjection: Matrix4) {
    // The city is camera-relative and tilts only around X. The street is
    // widest at z = 0. The near edge of the lawn meets clip.y = -clip.w.
    // Limit the view to the park's footprint on extreme aspect ratios.
    const m = clip.multiplyMatrices(cameraProjection, city).elements;
    const left = Math.max(-70, (-m[15] - m[12]) / m[0]);
    const right = Math.min(70, (m[15] - m[12]) / m[0]);
    const front = MathUtils.clamp(-(m[13] + m[15]) / (m[9] + m[11]), 0, 87);

    // Snap the origin and use square texels so shadows stay put when panning.
    const width = mapExtent(right - left);
    const length = mapExtent(front);
    const center = Math.round((left + right) / 2);
    const density = Math.min(32, Math.floor(Math.sqrt(SHADOW_PIXEL_BUDGET / (width * length))));
    target.setSize(width * density, length * density);
    groundBounds.value.set(width / 2 - center, 1 + Math.round(length * EDGE_FADE), 1 / width, 1 / length);
    return clip;
  }

  function update({ direction, visibility, camera, sky }: SunFrame) {
    citySky.value = sky;
    softness.value = 0.77 + 0.19 * (1 - direction.y) + 0.16 * (1 - visibility);
    const clearSky = MathUtils.smoothstep(visibility, 0.12, 0.35);
    directLight.value = visibility * clearSky * MathUtils.smoothstep(direction.y, 0, 0.16);
    if (direction.y <= -0.018) {
      return;
    }

    // Only the horizontal rotation changes where light falls in the city.
    // Cap the length of low-sun shadows to keep the foreground readable.
    const yaw = camera.rotation.y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    shadowSlope.value.set(
      cos * direction.x - sin * direction.z,
      sin * direction.x + cos * direction.z,
    ).multiplyScalar(-1 / Math.hypot(direction.y, MIN_SHADOW_ELEVATION));

    // Sample the same moving cloud as the full-resolution solar disc.
    inverse.copy(camera.quaternion).invert();
    screen.copy(direction).applyQuaternion(inverse).applyMatrix4(camera.projectionMatrix);
    sunUV.value.set(screen.x, screen.y).multiplyScalar(0.5).addScalar(0.5);
  }

  const receive: MeshBasicMaterial['onBeforeCompile'] = (shader) => {
    Object.assign(shader.uniforms, {
      shadowSlope, groundBounds, softness, sunUV, citySky, directLight, cityDepth: { value: depth },
    });
    shader.vertexShader = projection + 'varying vec3 vCityShadow;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', /* glsl */ `
        #include <begin_vertex>
        vCityShadow = cityShadowCoord(position);
      `,
    );
    shader.fragmentShader = shadowFragment + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      outgoingLight *= 1.0 - vec3(0.435, 0.364, 0.253) * groundShadow();
      #include <opaque_fragment>
    `);
  };

  function render({ renderer, scene, camera }: { renderer: WebGLRenderer; scene: Scene; camera: Camera }) {
    if (!directLight.value) {
      // Even on a night-time first frame WebGL requires a valid shadow sampler.
      renderer.initRenderTarget(target);
      return;
    }

    const previousTarget = renderer.getRenderTarget();
    const previousMaterial = scene.overrideMaterial;
    const previousLayers = camera.layers.mask;
    try {
      camera.layers.set(SHADOW_LAYER);
      scene.overrideMaterial = caster;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previousTarget);
      scene.overrideMaterial = previousMaterial;
      camera.layers.mask = previousLayers;
    }
  }

  return {
    sunUV,
    frameGround,
    update,
    receive,
    render,
    dispose() {
      caster.dispose();
      target.dispose();
    },
  };
}
