import { Color } from 'three';
import type { Season } from './appearance';
import { CityLights } from './cityLights';
import { WindowLayer } from './windows';
import { buildHills, buildPark } from './landscape';
import { MeshBuilder } from './meshBuilder';
import { buildLampHalos } from './nightLighting';
import { buildPlantedSurfaces } from './plantingVisibility';
import { buildRoadNetwork } from './roadGeometry';
import { buildSkyline } from './skyline';
import { setSnowCoordinates } from './snowSurface';
import { buildStreetBlocks } from './streetBlocks';
import { buildSnowdrifts } from './winterPark';

export function createMetropolisGeometry(season: Season = 'summer') {
  const layers = {
    body: new MeshBuilder(), lights: new CityLights(), snow: new MeshBuilder(), windows: new WindowLayer(), season,
    plantings: [] as Array<() => void>,
  };
  const { body, lights, snow } = layers;
  const terrain = [
    { depth: 125, color: new Color('#3c4c59'), snow: new Color('#96aabb') },
    { depth: 20, color: new Color('#384856'), snow: new Color('#a3bac7') },
    { depth: 7, color: new Color('#546773'), snow: new Color('#b6c8d3') },
    { depth: -8, color: new Color('#6e8596'), snow: new Color('#c7d7e2') },
    { depth: -105, color: new Color('#95afc0'), snow: new Color('#b0c6d3') },
  ];
  for (let index = 1; index < terrain.length; index++) {
    const near = terrain[index - 1];
    const far = terrain[index];
    body.quad([-215, 0, near.depth], [215, 0, near.depth], [215, 0, far.depth], [-215, 0, far.depth],
      near.color, far.color);
    snow.quad([-215, 0.006, near.depth], [215, 0.006, near.depth], [215, 0.006, far.depth], [-215, 0.006, far.depth],
      near.snow, far.snow);
  }

  buildHills(body, season);
  buildSkyline(layers);
  buildStreetBlocks(layers);

  buildPark(layers);
  const asphalt = buildRoadNetwork(body, lights, snow);
  buildSnowdrifts(snow);
  const surfaces = buildPlantedSurfaces(layers);
  setSnowCoordinates(surfaces.snow);
  const city = {
    ...surfaces,
    asphalt,
    lights: lights.build(),
    lamps: lights.lamps,
    halos: buildLampHalos(lights.lamps),
    windows: layers.windows.build(),
  };
  return {
    ...city,
    dispose() {
      city.body.dispose();
      city.asphalt.dispose();
      city.lights.dispose();
      city.halos.dispose();
      city.snow.dispose();
      city.windows.geometry.dispose();
    },
  };
}
