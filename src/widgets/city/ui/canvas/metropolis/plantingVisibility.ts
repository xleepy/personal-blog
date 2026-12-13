import { Box3, BufferAttribute, Frustum, Matrix4, Vector3, type BufferGeometry, type Mesh } from 'three';
import { MAX_SHADOW_SLOPE } from '../citySunlight';
import type { MeshBuilder } from './meshBuilder';

export type PlantedSurfaces = {
  body: MeshBuilder;
  snow: MeshBuilder;
  plantings: Array<() => void>;
};

type Span = { start: number; end: number };
type Plot = { body: Span; snow: Span };

function includeVertices(bounds: Box3, geometry: BufferGeometry, span: Span) {
  const position = geometry.getAttribute('position');
  const point = new Vector3();
  for (let i = span.start; i < span.end; i++) {
    bounds.expandByPoint(point.fromBufferAttribute(position, i));
  }
}

// Keep the fixed city prefix intact. Only the indices after it change with the view.
function plantingIndex(geometry: BufferGeometry, start: number) {
  const count = geometry.getAttribute('position').count;
  const indices = count < 65535 ? new Uint16Array(count) : new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    indices[i] = i;
  }
  const index = new BufferAttribute(indices, 1);
  geometry.setIndex(index);
  let end = start;
  return {
    reset() {
      end = start;
    },
    append(span: Span) {
      for (let i = span.start; i < span.end; i++) {
        indices[end++] = i;
      }
    },
    get count() {
      return end;
    },
    upload() {
      index.clearUpdateRanges();
      if (end > start) {
        index.addUpdateRange(start, end - start);
        index.needsUpdate = true;
      }
    },
  };
}

// Build the plantings last so they are contiguous in both city layers.
function appendPlantings({ body, snow, plantings }: PlantedSurfaces) {
  const spans: Plot[] = [];
  for (const plant of plantings) {
    const bodyStart = body.vertexCount;
    const snowStart = snow.vertexCount;
    plant();
    spans.push({
      body: { start: bodyStart, end: body.vertexCount },
      snow: { start: snowStart, end: snow.vertexCount },
    });
  }
  return spans;
}

export function buildPlantedSurfaces(layers: PlantedSurfaces) {
  const fixedBody = layers.body.vertexCount;
  const fixedSnow = layers.snow.vertexCount;
  const spans = appendPlantings(layers);
  const surface = layers.body.build();
  const cover = layers.snow.build();
  const plots = spans.map((span) => {
    const bounds = new Box3();
    includeVertices(bounds, surface, span.body);
    includeVertices(bounds, cover, span.snow);
    // At low sun an offscreen shrub can still cast a shadow into the frame.
    const reach = bounds.max.y * MAX_SHADOW_SLOPE;
    const shadow = bounds.clone().expandByVector(new Vector3(reach, 0, reach));
    shadow.min.y = 0;
    return { ...span, bounds, shadow };
  });
  const plants = plantingIndex(surface, fixedBody);
  const drifts = plantingIndex(cover, fixedSnow);
  const lastClip = new Matrix4();
  const viewport = new Matrix4();
  let lastInset: number | undefined;
  const frustum = new Frustum();
  let visibleCount = surface.getAttribute('position').count;
  let casterCount = visibleCount;

  function framePlantings(clip: Matrix4, bottomInset: number) {
    if (bottomInset === lastInset && clip.equals(lastClip)) {
      return;
    }
    lastInset = bottomInset;
    lastClip.copy(clip);
    if (bottomInset >= 1) {
      visibleCount = fixedBody;
      casterCount = fixedBody;
      surface.setDrawRange(0, fixedBody);
      cover.setDrawRange(0, fixedSnow);
      return;
    }

    // Remap the area above the opaque taskbar to the full clip space.
    const scale = 1 / (1 - bottomInset);
    viewport.makeScale(1, scale, 1).setPosition(0, 1 - scale, 0).multiply(clip);
    frustum.setFromProjectionMatrix(viewport);
    plants.reset();
    drifts.reset();
    const shadowOnly: Span[] = [];
    for (const plot of plots) {
      if (frustum.intersectsBox(plot.bounds)) {
        plants.append(plot.body);
        drifts.append(plot.snow);
      } else if (frustum.intersectsBox(plot.shadow)) {
        shadowOnly.push(plot.body);
      }
    }
    visibleCount = plants.count;
    for (const span of shadowOnly) {
      plants.append(span);
    }
    casterCount = plants.count;
    surface.setDrawRange(0, visibleCount);
    cover.setDrawRange(0, drifts.count);
    plants.upload();
    drifts.upload();
  }

  // The solar depth pass overrides the scene material but uses the same camera.
  const selectPlantings: Mesh['onBeforeRender'] = (renderer, scene) => {
    surface.setDrawRange(0, scene.overrideMaterial ? casterCount : visibleCount);
  };

  return { body: surface, snow: cover, framePlantings, selectPlantings };
}
