import { DataTexture, Float32BufferAttribute, LinearFilter, MathUtils, RepeatWrapping, type BufferGeometry } from 'three';
import { seed } from './buildings';

// Project the same patches onto adjoining triangles, including roof edges.
export function setSnowCoordinates(geometry: BufferGeometry) {
  const positions = geometry.getAttribute('position');
  const uv = new Float32Array(positions.count * 2);
  const tileWidth = 24;
  for (let i = 0; i < positions.count; i++) {
    uv[2 * i] = positions.getX(i) / tileWidth;
    uv[2 * i + 1] = positions.getZ(i) / tileWidth;
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
}

// A repeating field of broad patches with smaller irregularities at their edges.
function patchField(cells: number) {
  const grid = Array.from({ length: cells * cells }, (_, i) => seed(i + cells * 997));
  const at = (x: number, y: number) => grid[(y % cells) * cells + x % cells];
  return (u: number, v: number) => {
    const x = Math.floor(u * cells);
    const y = Math.floor(v * cells);
    const dx = MathUtils.smoothstep(u * cells - x, 0, 1);
    const dy = MathUtils.smoothstep(v * cells - y, 0, 1);
    return MathUtils.lerp(
      MathUtils.lerp(at(x, y), at(x + 1, y), dx),
      MathUtils.lerp(at(x, y + 1), at(x + 1, y + 1), dx), dy,
    );
  };
}

export function createSnowMask() {
  const size = 192;
  const broad = patchField(8);
  const medium = patchField(23);
  const fine = patchField(71);
  const field = new Float32Array(size * size);
  for (let i = 0; i < field.length; i++) {
    const u = (i % size) / size;
    const v = Math.floor(i / size) / size;
    field[i] = broad(u, v) + 0.47 * medium(u, v) + 0.22 * fine(u, v);
  }

  // Rank the field so 40% cover reveals approximately 40% of the surface.
  // Three.js reads the green channel of an alpha map.
  const order = Uint32Array.from(field.keys()).sort((a, b) => field[a] - field[b]);
  const pixels = new Uint8Array(field.length * 4);
  order.forEach((index, rank) => {
    pixels[index * 4 + 1] = 1 + Math.floor(254 * rank / order.length);
  });
  const texture = new DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
