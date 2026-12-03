import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Color, MathUtils, type Group } from 'three';
import type { WeatherData } from '@/hooks/useWeather';
import type { Atmosphere } from './atmosphere';
import { getCityAppearance } from './metropolis/appearance';
import { createMetropolisGeometry } from './metropolis/geometry';
import { StreetActivity } from './metropolis/StreetActivity';
import { createWinterPark } from './metropolis/winterPark';
import type { getSolarVisuals } from './solar';

const CITY_DISTANCE = 16;
const DOWNTOWN_WIDTH = 29;
const MAX_HORIZON_PITCH = MathUtils.degToRad(18);

function cityLighting(elevation: number, haze: number) {
  const daylight = MathUtils.smoothstep(elevation, -12, 10);
  const dusk = (1 - MathUtils.smoothstep(Math.abs(elevation + 1), 1, 13)) * (1 - haze);
  const tint = new Color('#7188ac').lerp(new Color('#faf7f0'), daylight);
  tint.lerp(new Color('#f7bb9c'), dusk * 0.40);
  tint.multiplyScalar(1 - haze * 0.15);
  return { tint, lamps: 1 - MathUtils.smoothstep(elevation, -9, 6) };
}

export function Metropolis({ sky, visuals, weather, reducedMotion }: {
  sky: Pick<ReturnType<typeof getSolarVisuals>, 'elevation' | 'calendarMonth' | 'latitude'>;
  visuals: Atmosphere;
  weather: WeatherData | null;
  reducedMotion: boolean;
}) {
  const composition = useRef<Group>(null);
  const district = useRef<Group>(null);
  const [geometry] = useState(createMetropolisGeometry);
  const [winterPark] = useState(createWinterPark);
  const { elevation, calendarMonth, latitude } = sky;
  const { tint, lamps } = useMemo(() => cityLighting(elevation, visuals.skyMute), [elevation, visuals.skyMute]);
  const lights = useMemo(() => new Color().setScalar(lamps * 0.88), [lamps]);
  const { grip, outfit, minimumHeadlamps, snowCover, holidaySeason, parkActivity } = getCityAppearance({
    month: calendarMonth,
    latitude: weather?.latitude ?? latitude,
    temperature: weather?.temperature,
    condition: weather?.condition,
    precipitation: visuals.precipitation,
  });
  const headlamps = Math.max(lamps, minimumHeadlamps);
  const showLights = lamps > 0.04;
  const showHolidayLights = holidaySeason && showLights;
  const showSnowman = holidaySeason && snowCover;

  useEffect(() => () => {
    geometry.body.dispose();
    geometry.lights.dispose();
    geometry.snow.dispose();
    winterPark.tree.dispose();
    winterPark.lights.dispose();
    winterPark.snowman.dispose();
  }, [geometry, winterPark]);

  useFrame(({ camera, size }) => {
    if (!composition.current || !district.current) return;
    const landscape = MathUtils.smoothstep(size.width / size.height, 0.62, 1.45);
    const citySpan = MathUtils.lerp(0.86, 0.60, landscape);
    const cityOffset = MathUtils.lerp(0.08, 0.21, landscape);
    const halfWidth = CITY_DISTANCE / camera.projectionMatrix.elements[0];
    const scale = Math.min(0.69, 2 * halfWidth * citySpan / DOWNTOWN_WIDTH);

    // The solar camera can tilt above the horizon entirely. Cap the city's
    // framing pitch so the streets remain in view.
    composition.current.position.copy(camera.position);
    composition.current.quaternion.copy(camera.quaternion);
    composition.current.rotateX(-Math.min(camera.rotation.x, MAX_HORIZON_PITCH));
    district.current.position.set(halfWidth * cityOffset, -1.03 - scale * 0.35, -CITY_DISTANCE);
    district.current.scale.setScalar(scale);
  });

  return (
    <group ref={composition} name="metropolis">
      <group ref={district}>
        <mesh geometry={geometry.body}>
          <meshBasicMaterial vertexColors color={tint} toneMapped={false} />
        </mesh>
        <mesh geometry={geometry.snow} name="city-snow-cover" visible={snowCover}>
          <meshBasicMaterial vertexColors color={tint} toneMapped={false} />
        </mesh>
        <mesh geometry={geometry.lights} visible={showLights}>
          <meshBasicMaterial vertexColors color={lights} toneMapped={false} />
        </mesh>
        <mesh geometry={winterPark.tree} name="holiday-tree" visible={holidaySeason}>
          <meshBasicMaterial vertexColors color={tint} toneMapped={false} />
        </mesh>
        <mesh geometry={winterPark.lights} visible={showHolidayLights}>
          <meshBasicMaterial vertexColors color={lights} toneMapped={false} />
        </mesh>
        <mesh geometry={winterPark.snowman} name="snowman" visible={showSnowman}>
          <meshBasicMaterial vertexColors color={tint} toneMapped={false} />
        </mesh>
        <StreetActivity tint={tint} headlamps={headlamps} grip={grip} outfit={outfit} daylight={1 - lamps}
          parkActivity={parkActivity} reducedMotion={reducedMotion} />
      </group>
    </group>
  );
}
