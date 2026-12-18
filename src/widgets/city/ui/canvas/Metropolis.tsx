import { useFrame } from '@react-three/fiber/legacy';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  AdditiveBlending, Color, MathUtils, type BufferGeometry, type Group, type InstancedMesh, type Mesh, type MeshBasicMaterial,
} from 'three';
import type { WeatherData } from '@/entities/weather';
import type { Atmosphere } from './atmosphere';
import { CITY_FRAME_PRIORITY } from './cityFrame';
import { shadowCasterLayers, type CitySunlight } from './citySunlight';
import { getCityAppearance } from './metropolis/appearance';
import { createAsphaltShader } from './metropolis/asphaltMaterial';
import { frameCity, type CityFocus } from './metropolis/framing';
import { createMetropolisGeometry } from './metropolis/geometry';
import { attenuateHalo, createNightLighting } from './metropolis/nightLighting';
import { STREET_LAMP_LIGHT } from './metropolis/roadGeometry';
import { getSnowConditions } from './metropolis/snow';
import { createSnowMask } from './metropolis/snowSurface';
import type { SunlightAt } from './metropolis/streetSimulation';
import { StreetActivity, type StreetObserver, type StreetSurfaces } from './metropolis/StreetActivity';
import { createWinterPark, updateSnowman } from './metropolis/winterPark';
import type { getSolarVisuals } from './solar';

export type CityView = {
  target?: { x: number; y: number; z: number };
  zoom: number;
  focus: CityFocus;
  speed: number;
  seed: number;
  restart: number;
  steps: number;
};

type MetropolisProps = {
  sunlight: CitySunlight;
  sky: Pick<
    ReturnType<typeof getSolarVisuals>,
    'elevation' | 'solarHour' | 'calendarMonth' | 'daylight' | 'weekend' | 'latitude' | 'localDay' | 'localHour'
  >;
  visuals: Atmosphere;
  weather: WeatherData | null;
  reducedMotion: boolean;
  view: CityView;
  cityTiltRef: RefObject<number>;
  surfaceSource: string;
  snowOverride: number | null;
  onSeconds?: StreetObserver;
  sunlightAt?: SunlightAt;
  onSnowPercent?: (percent: number) => void;
};

function cityTint(elevation: number, haze: number, winter: boolean) {
  const daylight = MathUtils.smoothstep(elevation, -12, 10);
  const dusk = (1 - MathUtils.smoothstep(Math.abs(elevation + 1), 1, 13)) * (1 - haze);
  const tint = new Color('#627ea9').lerp(new Color('#faf7f0'), daylight);
  tint.lerp(new Color('#f7bb9c'), dusk * 0.40);
  const lowSun = daylight * (1 - MathUtils.smoothstep(elevation, 6, 32)) * (1 - haze);
  tint.r *= 1 + lowSun * 0.114;
  tint.g *= 1 + lowSun * 0.033;
  tint.b *= 1 - lowSun * 0.047;
  const winterLight = winter ? daylight * 0.10 : 0;
  tint.multiplyScalar(1 - haze * (0.15 - winterLight));
  return tint;
}

export function Metropolis({
  sunlight,
  sky,
  visuals,
  weather,
  reducedMotion,
  view,
  cityTiltRef,
  surfaceSource,
  snowOverride,
  onSnowPercent,
  onSeconds,
  sunlightAt,
}: MetropolisProps) {
  const composition = useRef<Group>(null);
  const scenery = useRef<Group>(null);
  const street = useRef<Group>(null);
  const vehicleBodies = useRef<InstancedMesh>(null);
  const taskbarHeight = useRef(0);

  const snowLayer = useRef<Mesh<BufferGeometry, MeshBasicMaterial>>(null);
  const snowman = useRef<Mesh>(null);
  const lastSnowPercent = useRef<number | null>(null);

  const [asphalt] = useState(() => createAsphaltShader(STREET_LAMP_LIGHT));
  const [night] = useState(createNightLighting);
  const [snowMask] = useState(createSnowMask);
  const [winterPark] = useState(createWinterPark);

  const shadeGround: MeshBasicMaterial['onBeforeCompile'] = (shader, renderer) => {
    sunlight.receive(shader, renderer);
    night.receive(shader, renderer);
  };
  const shadeAsphalt: MeshBasicMaterial['onBeforeCompile'] = (shader, renderer) => {
    shadeGround(shader, renderer);
    asphalt.compile(shader, renderer);
  };

  const { elevation, calendarMonth, latitude } = sky;
  const darkness = 1 - sky.daylight;
  const lights = useMemo(() => new Color().setScalar(darkness * 0.88), [darkness]);

  const { minimumHeadlamps, winter, ...appearance } = getCityAppearance({
    month: calendarMonth,
    latitude: weather?.latitude ?? latitude,
    temperature: weather?.temperature,
    condition: weather?.condition,
    precipitation: visuals.precipitation,
    rainRate: visuals.rainRate,
    windSpeed: weather?.windSpeed,
  });
  const { season, holidaySeason } = appearance;
  const geometry = useMemo(() => createMetropolisGeometry(season), [season]);
  const tint = useMemo(() => cityTint(elevation, visuals.skyMute, winter), [elevation, visuals.skyMute, winter]);
  const headlamps = Math.max(darkness, minimumHeadlamps);
  const showLights = darkness > 0.04;
  const lampIntensity = showLights ? lights.r : 0;
  const showHolidayLights = holidaySeason && showLights;

  const snow = getSnowConditions({
    source: surfaceSource,
    winter,
    temperature: weather?.temperature,
    precipitation: visuals.precipitation,
    intensity: visuals.rainIntensity,
    override: snowOverride,
  });
  const simulationSeed = onSeconds ? view.seed : undefined;

  function drawSurfaces({ snowCover, roadWetness, puddleRain, trafficSeconds, parkLife }: StreetSurfaces) {
    asphalt.update({
      amount: roadWetness?.amount ?? 0,
      lampIntensity,
      daylight: sky.daylight,
      rain: puddleRain,
      seconds: trafficSeconds,
    });

    if (!snowLayer.current || !snowman.current) {
      return;
    }

    const cover = snowCover ?? 0;
    snowLayer.current.visible = cover > 0;
    snowLayer.current.material.alphaTest = Math.max(0.001, 1 - cover);
    updateSnowman(snowman.current, parkLife.snowman);

    const percent = Math.round(cover * 100);
    if (onSnowPercent && percent !== lastSnowPercent.current) {
      lastSnowPercent.current = percent;
      onSnowPercent(percent);
    }
  }

  useLayoutEffect(() => {
    const styles = getComputedStyle(document.documentElement);
    taskbarHeight.current = parseFloat(styles.getPropertyValue('--taskbar-height'));
  }, []);

  useLayoutEffect(() => night.setLamps(geometry.lamps), [night, geometry]);
  useLayoutEffect(() => night.setIntensity(lampIntensity), [night, lampIntensity]);

  useEffect(() => geometry.dispose, [geometry]);

  useEffect(() => () => {
    night.dispose();
    snowMask.dispose();
    winterPark.tree.dispose();
    winterPark.lights.dispose();
    winterPark.snowman.dispose();
  }, [night, snowMask, winterPark]);

  // Frame the city after the sky camera and before projecting resident labels.
  useFrame(({ camera, size }) => {
    if (!composition.current || !scenery.current || !street.current || !vehicleBodies.current) {
      return;
    }

    composition.current.position.copy(camera.position);
    composition.current.quaternion.copy(camera.quaternion);
    frameCity({ scenery: scenery.current, street: street.current, vehicleBodies: vehicleBodies.current }, {
      aspect: size.width / size.height,
      projectionX: camera.projectionMatrix.elements[0],
      height: size.height,
      taskbarHeight: taskbarHeight.current,
      zoom: view.zoom,
      focus: view.focus,
      target: view.target,
    });
    const clip = sunlight.frameGround(scenery.current.matrix, camera.projectionMatrix);
    geometry.framePlantings(clip, taskbarHeight.current / size.height);
    cityTiltRef.current = street.current.rotation.x;
  }, { priority: CITY_FRAME_PRIORITY.cityFraming });

  // Capture this frame's actors after StreetActivity has positioned them.
  useFrame(sunlight.render);

  return (
    <group ref={composition} name="metropolis">
      <group ref={scenery}>
        <mesh
          geometry={geometry.body}
          layers={shadowCasterLayers}
          onBeforeRender={geometry.selectPlantings}
        >
          <meshBasicMaterial
            vertexColors
            color={tint}
            toneMapped={false}
            onBeforeCompile={shadeGround}
          />
        </mesh>
        <mesh geometry={geometry.asphalt} name="city-asphalt">
          <meshBasicMaterial
            vertexColors
            color={tint}
            toneMapped={false}
            onBeforeCompile={shadeAsphalt}
          />
        </mesh>
        <mesh name="city-windows" geometry={geometry.windows.geometry}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
        <mesh ref={snowLayer} geometry={geometry.snow} name="city-snow-cover">
          <meshBasicMaterial
            vertexColors
            color={tint}
            alphaMap={snowMask}
            onBeforeCompile={shadeGround}
            alphaTest={0.5}
            toneMapped={false}
          />
        </mesh>
        <mesh geometry={geometry.lights} visible={showLights}>
          <meshBasicMaterial vertexColors color={lights} toneMapped={false} />
        </mesh>
        <mesh geometry={geometry.halos} visible={showLights}>
          <meshBasicMaterial
            vertexColors
            color={lights}
            blending={AdditiveBlending}
            opacity={lampIntensity}
            transparent
            onBeforeCompile={attenuateHalo}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh
          geometry={winterPark.tree}
          name="holiday-tree"
          visible={holidaySeason}
          layers={shadowCasterLayers}
        >
          <meshBasicMaterial
            vertexColors
            color={tint}
            onBeforeCompile={night.receive}
            toneMapped={false}
          />
        </mesh>
        <mesh geometry={winterPark.lights} visible={showHolidayLights}>
          <meshBasicMaterial vertexColors color={lights} toneMapped={false} />
        </mesh>
        <mesh
          ref={snowman}
          geometry={winterPark.snowman}
          name="snowman"
          layers={shadowCasterLayers}
        >
          <meshBasicMaterial
            vertexColors
            color={tint}
            onBeforeCompile={night.receive}
            toneMapped={false}
          />
        </mesh>
      </group>
      <group ref={street}>
        <StreetActivity
          key={view.restart}
          vehicleBodiesRef={vehicleBodies}
          receiveLight={night.receive}
          seed={simulationSeed}
          steps={view.steps}
          onSeconds={onSeconds}
          sunlightAt={sunlightAt}
          weekend={sky.weekend}
          windows={geometry.windows}
          solarHour={sky.solarHour}
          localDay={sky.localDay}
          localHour={sky.localHour}
          tint={tint}
          headlamps={headlamps}
          daylight={sky.daylight}
          {...appearance}
          windDirection={weather?.windDirection}
          reducedMotion={reducedMotion}
          speed={view.speed}
          snow={snow}
          roadWeather={{ source: surfaceSource, rainRate: weather && visuals.rainRate }}
          drawSurfaces={drawSurfaces}
        />
      </group>
    </group>
  );
}
