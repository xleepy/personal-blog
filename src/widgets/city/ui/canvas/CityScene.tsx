import { createRoot, extend } from '@react-three/fiber/legacy';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  BufferAttribute, CircleGeometry, Color, Fog, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, WebGLRenderer,
} from 'three';
import { Lightning, Rain, SceneBackground, Sky, Snow } from './index';
import { createCitySunlight } from './citySunlight';
import { Metropolis } from './Metropolis';
import { getSkyPixelBudget } from './skyPass';
import { WeatherPerformanceProbe } from './WeatherPerformanceProbe';
import { CityFrames } from './cityFrame';

extend({
  BufferAttribute, CircleGeometry, Color, Fog, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry,
});

type MetropolisInputs = Omit<ComponentProps<typeof Metropolis>, 'sunlight' | 'cityTiltRef' | 'sky'>;

export type CitySceneProps = MetropolisInputs & {
  covered: boolean;
  sky: ComponentProps<typeof Sky>['sky'];
  performanceProbe: Omit<ComponentProps<typeof WeatherPerformanceProbe>, 'skyPixelBudget'> | null;
};

function CityScene({
  covered, reducedMotion, sky, visuals, weather, view, surfaceSource, snowOverride,
  sunlightAt, onSeconds, onSnowPercent, performanceProbe,
}: CitySceneProps) {
  const cityTiltRef = useRef(0);
  const [sunlight] = useState(createCitySunlight);
  useEffect(() => () => sunlight.dispose(), [sunlight]);

  const skyPixelBudget = getSkyPixelBudget(weather?.condition, visuals, sky.elevation);
  const isSnowing = visuals.precipitation === 'snow';
  const lightningActive = !reducedMotion && weather?.condition === 'thunderstorm';

  return (
    <CityFrames>
      {performanceProbe && (
        <WeatherPerformanceProbe
          profiler={performanceProbe.profiler}
          skyPixelBudget={skyPixelBudget}
          sceneInputs={performanceProbe.sceneInputs}
          readSceneState={performanceProbe.readSceneState}
        />
      )}
      <SceneBackground timeVisuals={sky.timeVisuals} visuals={visuals} />
      <Sky
        covered={covered}
        sunlight={sunlight}
        skyPixelBudget={skyPixelBudget}
        windSpeed={weather?.windSpeed}
        windDirection={weather?.windDirection}
        visuals={visuals}
        sky={sky}
        reducedMotion={reducedMotion}
        cityTiltRef={cityTiltRef}
      />
      <Metropolis
        sunlight={sunlight}
        sky={sky}
        visuals={visuals}
        weather={weather}
        reducedMotion={reducedMotion}
        view={view}
        cityTiltRef={cityTiltRef}
        surfaceSource={surfaceSource}
        snowOverride={snowOverride}
        sunlightAt={sunlightAt}
        onSeconds={onSeconds}
        onSnowPercent={onSnowPercent}
      />
      {isSnowing && (
        <Snow
          intensity={visuals.rainIntensity}
          windSpeed={weather?.windSpeed}
          windDirection={weather?.windDirection}
          reducedMotion={reducedMotion}
          zoom={view.zoom}
        />
      )}
      {!isSnowing && (
        <Rain
          rate={visuals.rainRate}
          windSpeed={weather?.windSpeed}
          windDirection={weather?.windDirection}
          reducedMotion={reducedMotion}
          zoom={view.zoom}
        />
      )}
      <Lightning active={lightningActive} />
    </CityFrames>
  );
}

export function createCityRoot(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas, context });
  const surface = createRoot(canvas);
  return {
    renderer,
    surface,
    render(props: CitySceneProps) {
      surface.render(<CityScene {...props} />);
    },
    dispose() {
      surface.unmount();
      renderer.dispose();
    },
  };
}

export type CityRoot = ReturnType<typeof createCityRoot>;
