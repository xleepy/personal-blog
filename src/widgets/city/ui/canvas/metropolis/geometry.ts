import { Color } from 'three';
import { WindowLayer } from './windows';
import { buildHills, buildPark } from './landscape';
import { MeshBuilder } from './meshBuilder';
import { buildRoadNetwork } from './roadGeometry';
import { buildSkyline } from './skyline';
import { setSnowCoordinates } from './snowSurface';
import { buildStreetBlocks } from './streetBlocks';
import { buildSnowdrifts } from './winterPark';

export function createMetropolisGeometry() {
  const layers = { body: new MeshBuilder(), lights: new MeshBuilder(), snow: new MeshBuilder(), windows: new WindowLayer() };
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

  buildHills(body);
  buildSkyline(layers);
  buildStreetBlocks(layers);

  buildPark(body, lights, snow);
  const asphalt = buildRoadNetwork(body, lights, snow);
  buildSnowdrifts(snow);
  const snowSurface = snow.build();
  setSnowCoordinates(snowSurface);
  return { body: body.build(), asphalt, lights: lights.build(), snow: snowSurface, windows: layers.windows.build() };
}
